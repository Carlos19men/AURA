import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { MaterialStatus, OperationStatus } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { ChatApiConfirmationVerifierAdapter } from '../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import { AppModule } from '../app.module.js';
import {
  SYNCNOTES_DOMAIN_EVENT_TRANSPORT,
  SYNCNOTES_EVENT_PRODUCER,
  SYNCNOTES_EVENT_SCHEMA_VERSION,
  SYNCNOTES_MATERIAL_EVENT_TYPES,
  type SyncnotesDomainEventEnvelope,
  type SyncnotesDomainEventTransport,
  type SyncnotesEventTransportDispatchContext,
} from './domain/domain-events.types.js';
import {
  computeDeterministicSyncnotesEventId,
  containsProhibitedEventContent,
  validateSyncnotesDomainEventEnvelope,
} from './domain/domain-events.utils.js';
import { SyncnotesDomainEventPublisherService } from './infrastructure/domain-event-publisher.service.js';
import {
  SYNCNOTES_IMPORT_JOB_EXECUTOR,
  SyncnotesImportWorker,
  defaultExecuteImportJob,
} from './infrastructure/import-worker.service.js';
import { PrismaService } from './infrastructure/prisma.service.js';
import { SYNCNOTES_CLOCK, type SyncnotesClock } from './infrastructure/syncnotes.config.js';

class MutableE2eClock implements SyncnotesClock {
  constructor(private current: Date) {}

  now(): Date {
    return new Date(this.current.getTime());
  }
}

class E2eRecordingTransport implements SyncnotesDomainEventTransport {
  readonly transportName = 'e2e-recording-transport';
  readonly deliveries: Array<{
    envelope: SyncnotesDomainEventEnvelope;
    context: SyncnotesEventTransportDispatchContext;
  }> = [];

  dispatch(
    envelope: SyncnotesDomainEventEnvelope,
    context: SyncnotesEventTransportDispatchContext,
  ): void {
    this.deliveries.push({ envelope, context });
  }
}

describe('SyncNotes SN-17 Domain Events Swagger & Default Unconfigured Transport E2E (AppModule)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('should document SyncnotesDomainEventEnvelopeDto, SyncnotesMaterialEventDataDto, and x-correlation-id headers in Swagger when building OpenAPI spec', () => {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Grupo 1 API')
      .setVersion(process.env.API_VERSION ?? '0.0.1')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);

    const envelopeSchema = document.components?.schemas
      ?.SyncnotesDomainEventEnvelopeDto as
      | {
          required?: string[];
          properties?: Record<string, { enum?: string[] }>;
        }
      | undefined;
    const dataSchema = document.components?.schemas
      ?.SyncnotesMaterialEventDataDto as
      | {
          required?: string[];
          properties?: Record<string, unknown>;
        }
      | undefined;

    expect(envelopeSchema).toBeDefined();
    expect(envelopeSchema?.required).toEqual(
      expect.arrayContaining([
        'eventId',
        'type',
        'producer',
        'occurredAt',
        'schemaVersion',
        'resourceId',
        'resourceVersion',
        'correlationId',
        'data',
      ]),
    );
    expect(envelopeSchema?.properties?.type?.enum).toEqual([
      ...SYNCNOTES_MATERIAL_EVENT_TYPES,
    ]);

    expect(dataSchema).toBeDefined();
    expect(dataSchema?.required).toEqual(
      expect.arrayContaining(['ownerId', 'operationId']),
    );
    expect(Object.keys(dataSchema?.properties ?? {}).sort()).toEqual([
      'operationId',
      'ownerId',
    ]);

    const importOp =
      document.paths['/api/v1/syncnotes/materials/import']?.post;
    const retireOp =
      document.paths['/api/v1/syncnotes/materials/{materialId}']?.delete;

    const getHeaderNames = (op: typeof importOp): string[] =>
      (op?.parameters ?? [])
        .filter(
          (param): param is { name: string; in: string } =>
            typeof param === 'object' &&
            param !== null &&
            'in' in param &&
            param.in === 'header' &&
            'name' in param,
        )
        .map((param) => param.name.toLowerCase());

    expect(getHeaderNames(importOp)).toContain('x-correlation-id');
    expect(getHeaderNames(retireOp)).toContain('x-correlation-id');
    expect(importOp?.description).toContain('syncnotes.material.indexado.v1');
    expect(retireOp?.description).toContain('syncnotes.material.retirado.v1');
  });

  it('should start AppModule broker-free with no configured transport when no event transport is provided', () => {
    const publisher = app.get(SyncnotesDomainEventPublisherService);
    expect(publisher.isTransportConfigured()).toBe(false);
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite(
  'SyncNotes SN-17 HTTP + PostgreSQL Domain Events E2E (AppModule)',
  () => {
    it('should propagate X-Correlation-Id, enforce privacy and deduplication, and skip events on rejected requests when running import and retirement', async () => {
      const clock = new MutableE2eClock(new Date('2026-12-14T21:00:00.000Z'));
      const transport = new E2eRecordingTransport();

      const moduleFixture = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(SYNCNOTES_CLOCK)
        .useValue(clock)
        .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
        .useValue({ execute: defaultExecuteImportJob })
        .overrideProvider(SYNCNOTES_DOMAIN_EVENT_TRANSPORT)
        .useValue(transport)
        .overrideProvider(ChatApiConfirmationVerifierAdapter)
        .useValue({
          verifyConfirmation: vi.fn(async () => ({
            verified: true,
            mode: 'platform_auth' as const,
          })),
        })
        .compile();

      const app = moduleFixture.createNestApplication();
      await app.init();

      const prisma = moduleFixture.get(PrismaService);
      const worker = moduleFixture.get(SyncnotesImportWorker);
      const server = app.getHttpServer() as App;

      const createdMaterialIds: string[] = [];
      const createdOwnerIds: string[] = [];

      try {
        const owner = await prisma.owner.create({
          data: { externalId: `e2e-sn17-owner-${randomUUID()}` },
        });
        const otherUser = await prisma.owner.create({
          data: { externalId: `e2e-sn17-other-${randomUUID()}` },
        });
        createdOwnerIds.push(owner.id, otherUser.id);

        // 1. Invalid import (422) must NOT emit any event
        await request(server)
          .post('/api/v1/syncnotes/materials/import')
          .set('x-correlation-id', 'corr-e2e-invalid-01')
          .send({
            documentId: 'https://evil.example/file.pdf',
            ownerId: owner.id,
            subjectId: 'subject-e2e-sn17',
            periodId: 'period-2026-2',
            purpose: 'study',
            fileName: 'invalid.pdf',
            fileSize: 2048,
            mediaType: 'application/pdf',
            extension: '.pdf',
          })
          .expect(422);
        expect(transport.deliveries).toHaveLength(0);

        // 2. Valid HTTP import with X-Correlation-Id -> 202 -> worker completes -> syncnotes.material.indexado.v1
        const importRes = await request(server)
          .post('/api/v1/syncnotes/materials/import')
          .set('x-correlation-id', 'corr-e2e-import-101')
          .set('idempotency-key', `idem-e2e-sn17-${randomUUID()}`)
          .send({
            documentId: `doc-e2e-sn17-${randomUUID()}`,
            ownerId: owner.id,
            subjectId: 'subject-e2e-sn17',
            periodId: 'period-2026-2',
            purpose: 'study',
            fileName: 'material-privado-e2e.pdf',
            fileSize: 4096,
            mediaType: 'application/pdf',
            extension: '.pdf',
            metadata: { title: 'Apunte Secreto E2E SN-17', pageCount: 3 },
          })
          .expect(202);

        const materialId = importRes.body.data.materialId as string;
        const operationId = importRes.body.data.operationId as string;
        createdMaterialIds.push(materialId);

        await worker.waitForOperation(operationId);

        const persistedOp = await prisma.processingOperation.findUnique({
          where: { id: operationId },
        });
        expect(persistedOp?.status).toBe(OperationStatus.SUCCEEDED);

        expect(transport.deliveries).toHaveLength(1);
        const indexedEvent = validateSyncnotesDomainEventEnvelope(
          transport.deliveries[0]!.envelope,
        );
        expect(indexedEvent).toEqual({
          eventId: computeDeterministicSyncnotesEventId({
            type: 'syncnotes.material.indexado.v1',
            resourceId: materialId,
            resourceVersion: 1,
            operationId,
          }),
          type: 'syncnotes.material.indexado.v1',
          producer: SYNCNOTES_EVENT_PRODUCER,
          occurredAt: '2026-12-14T21:00:00.000Z',
          schemaVersion: SYNCNOTES_EVENT_SCHEMA_VERSION,
          resourceId: materialId,
          resourceVersion: 1,
          correlationId: 'corr-e2e-import-101',
          data: {
            ownerId: owner.id,
            operationId,
          },
        });
        expect(containsProhibitedEventContent(indexedEvent)).toBe(false);
        expect(JSON.stringify(indexedEvent)).not.toContain(
          'Apunte Secreto E2E SN-17',
        );
        expect(JSON.stringify(indexedEvent)).not.toContain(
          'material-privado-e2e.pdf',
        );

        // 3. Unauthorized retirement attempt (403) must NOT publish an event
        await request(server)
          .delete(`/api/v1/syncnotes/materials/${materialId}?expectedVersion=1`)
          .set('x-owner-id', otherUser.id)
          .set('x-confirmation-id', 'confirm-other-user')
          .set('x-correlation-id', 'corr-e2e-forbid-01')
          .expect(403);
        expect(transport.deliveries).toHaveLength(1);

        // 4. Version conflict retirement (409) must NOT publish an event
        await request(server)
          .delete(`/api/v1/syncnotes/materials/${materialId}?expectedVersion=9`)
          .set('x-owner-id', owner.id)
          .set('x-confirmation-id', 'confirm-wrong-version')
          .set('x-correlation-id', 'corr-e2e-conflict-01')
          .expect(409);
        expect(transport.deliveries).toHaveLength(1);

        // 5. Authorized retirement with X-Request-Id fallback -> 200 -> syncnotes.material.retirado.v1
        const retireRes = await request(server)
          .delete(`/api/v1/syncnotes/materials/${materialId}?expectedVersion=1`)
          .set('x-owner-id', owner.id)
          .set('x-confirmation-id', 'confirm-e2e-retire-01')
          .set('x-request-id', 'req-e2e-retire-202')
          .expect(200);
        expect(retireRes.body.data.status).toBe('REVOKED');
        expect(retireRes.body.data.alreadyRevoked).toBe(false);

        const persistedMaterial = await prisma.studyMaterial.findUnique({
          where: { id: materialId },
        });
        expect(persistedMaterial?.status).toBe(MaterialStatus.REVOKED);

        expect(transport.deliveries).toHaveLength(2);
        const retiredEvent = validateSyncnotesDomainEventEnvelope(
          transport.deliveries[1]!.envelope,
        );
        expect(retiredEvent).toMatchObject({
          eventId: computeDeterministicSyncnotesEventId({
            type: 'syncnotes.material.retirado.v1',
            resourceId: materialId,
            resourceVersion: 1,
            operationId: null,
          }),
          type: 'syncnotes.material.retirado.v1',
          producer: SYNCNOTES_EVENT_PRODUCER,
          schemaVersion: SYNCNOTES_EVENT_SCHEMA_VERSION,
          resourceId: materialId,
          resourceVersion: 1,
          correlationId: 'req-e2e-retire-202',
          data: {
            ownerId: owner.id,
            operationId: null,
          },
        });
        expect(transport.deliveries[1]!.context).toEqual({
          channel: 'syncnotes.material.retirado.v1',
          contentType: 'application/json',
          asyncApiVersion: '3.0.0',
        });

        // 6. Idempotent replay of DELETE must NOT emit a duplicate event
        const replayRes = await request(server)
          .delete(`/api/v1/syncnotes/materials/${materialId}?expectedVersion=1`)
          .set('x-owner-id', owner.id)
          .set('x-confirmation-id', 'confirm-e2e-retire-02')
          .set('x-correlation-id', 'corr-e2e-retire-replay')
          .expect(200);
        expect(replayRes.body.data.alreadyRevoked).toBe(true);
        expect(transport.deliveries).toHaveLength(2);
      } finally {
        await worker.waitForIdle();
        if (createdMaterialIds.length > 0) {
          await prisma.studyMaterial.deleteMany({
            where: { id: { in: createdMaterialIds } },
          });
        }
        if (createdOwnerIds.length > 0) {
          await prisma.owner.deleteMany({
            where: { id: { in: createdOwnerIds } },
          });
        }
        await app.close();
      }
    }, 20_000);
  },
);
