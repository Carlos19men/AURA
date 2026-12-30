import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Test } from '@nestjs/testing';
import {
  MaterialStatus,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
  Prisma,
} from '@prisma/client';
import { vi } from 'vitest';
import { SyncnotesDomainEventPublisherService } from './infrastructure/domain-event-publisher.service.js';
import {
  SYNCNOTES_ASYNCAPI_VERSION,
  SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
  SYNCNOTES_DOMAIN_EVENT_TRANSPORT,
  SYNCNOTES_EVENT_CONTENT_TYPE,
  SYNCNOTES_EVENT_PRODUCER,
  SYNCNOTES_EVENT_SCHEMA_VERSION,
  SYNCNOTES_MATERIAL_EVENT_CHANNELS,
  SYNCNOTES_MATERIAL_EVENT_TYPES,
  SyncnotesDomainEventValidationError,
  type SyncnotesDomainEventEnvelope,
  type SyncnotesDomainEventPublisher,
  type SyncnotesDomainEventTransport,
  type SyncnotesEventTransportDispatchContext,
} from './domain/domain-events.types.js';
import {
  SyncnotesEventDeduplicator,
  buildMaterialAudienceUpdatedEvent,
  buildMaterialIndexedEvent,
  buildMaterialRetiredEvent,
  computeDeterministicSyncnotesEventId,
  containsProhibitedEventContent,
  extractCorrelationIdFromHeaders,
  resolveSyncnotesCorrelationId,
  validateSyncnotesDomainEventEnvelope,
} from './domain/domain-events.utils.js';
import {
  SYNCNOTES_IMPORT_JOB_EXECUTOR,
  SyncnotesImportWorker,
  SyncnotesProcessingError,
  defaultExecuteImportJob,
  type SyncnotesImportJobExecutor,
} from './infrastructure/import-worker.service.js';
import { PdfExtractionService } from './application/pdf-extraction.service.js';
import { XlsxExtractionService } from './application/xlsx-extraction.service.js';
import { ContentNormalizationService } from './application/content-normalization.service.js';
import { PrismaService } from './infrastructure/prisma.service.js';
import { ExtractionRepository } from './infrastructure/persistence/extraction.repository.js';
import {
  MILLISECONDS_PER_HOUR,
  SYNCNOTES_CLOCK,
  type SyncnotesClock,
} from './infrastructure/syncnotes.config.js';
import { ChatApiConfirmationVerifierAdapter } from '../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import { SyncnotesModule } from './syncnotes.module.js';
import { SyncnotesService } from './application/syncnotes.service.js';

const OWNER_UUID = '00000000-0000-4000-8000-000000000101';
const MATERIAL_UUID = '00000000-0000-4000-8000-000000000201';
const OPERATION_UUID = '00000000-0000-4000-8000-000000000301';
const VERSION_UUID = '00000000-0000-4000-8000-000000000401';
const SOURCE_UUID = '00000000-0000-4000-8000-000000000501';

class MutableTestClock implements SyncnotesClock {
  constructor(private current: Date) {}

  now(): Date {
    return new Date(this.current.getTime());
  }

  advanceMs(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

class RecordingEventTransport implements SyncnotesDomainEventTransport {
  readonly transportName = 'test-recording-transport';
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

function buildMinimalDigitalPdf(textLines: string[], title = 'Notas'): Buffer {
  const objects: Array<{ id: number; body: string }> = [];
  const escaped = textLines.map((line) =>
    line
      .replaceAll('\\', '\\\\')
      .replaceAll('(', '\\(')
      .replaceAll(')', '\\)'),
  );
  const streamBody = [
    'BT',
    '/F1 12 Tf',
    '72 720 Td',
    ...escaped.map((line, index) => `${index > 0 ? '0 -18 Td ' : ''}(${line}) Tj`),
    'ET',
  ].join('\n');

  objects.push({
    id: 1,
    body: '<< /Type /Catalog /Pages 2 0 R >>',
  });
  objects.push({
    id: 2,
    body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  });
  objects.push({
    id: 3,
    body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  });
  objects.push({
    id: 4,
    body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  });
  objects.push({
    id: 5,
    body: `<< /Length ${Buffer.byteLength(streamBody, 'latin1')} >>\nstream\n${streamBody}\nendstream`,
  });
  objects.push({
    id: 6,
    body: `<< /Title (${title}) >>`,
  });

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets: number[] = [0];
  let offset = chunks[0]!.length;

  for (const obj of objects) {
    offsets.push(offset);
    const serialized = Buffer.from(
      `${obj.id} 0 obj\n${obj.body}\nendobj\n`,
      'latin1',
    );
    chunks.push(serialized);
    offset += serialized.length;
  }

  const xrefOffset = offset;
  const xrefLines = [`xref`, `0 ${objects.length + 1}`, `0000000000 65535 f `];
  for (let i = 1; i <= objects.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n `);
  }
  const trailer = [
    ...xrefLines,
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R >>`,
    'startxref',
    String(xrefOffset),
    '%%EOF\n',
  ].join('\n');
  chunks.push(Buffer.from(trailer, 'latin1'));
  return Buffer.concat(chunks);
}

function buildMinimalXlsx(sheetName: string, rows: string[][]): Buffer {
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let crc = 0xffffffff;
    for (const byte of buf) {
      crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };

  const sheetRowsXml = rows
    .map((cells, rowIdx) => {
      const r = rowIdx + 1;
      const cellsXml = cells
        .map((value, colIdx) => {
          const col = String.fromCharCode(65 + colIdx);
          return `<c r="${col}${r}" t="inlineStr"><is><t>${value}</t></is></c>`;
        })
        .join('');
      return `<row r="${r}">${cellsXml}</row>`;
    })
    .join('');

  const files: Array<{ name: string; content: Buffer }> = [
    {
      name: '[Content_Types].xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '</Types>',
        'utf8',
      ),
    },
    {
      name: '_rels/.rels',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>',
        'utf8',
      ),
    },
    {
      name: 'xl/workbook.xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          `<sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets>` +
          '</workbook>',
        'utf8',
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '</Relationships>',
        'utf8',
      ),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          `<sheetData>${sheetRowsXml}</sheetData>` +
          '</worksheet>',
        'utf8',
      ),
    },
  ];

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const crc = crc32(file.content);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(file.content.length, 18);
    localHeader.writeUInt32LE(file.content.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, file.content);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(file.content.length, 20);
    centralHeader.writeUInt32LE(file.content.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + file.content.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, eocd]);
}

function assertValidAsyncApiMaterialEnvelope(
  envelope: SyncnotesDomainEventEnvelope,
  expectedType: SyncnotesDomainEventEnvelope['type'],
): void {
  expect(Object.keys(envelope).sort()).toEqual([
    'correlationId',
    'data',
    'eventId',
    'occurredAt',
    'producer',
    'resourceId',
    'resourceVersion',
    'schemaVersion',
    'type',
  ]);
  expect(Object.keys(envelope.data).sort()).toEqual(['operationId', 'ownerId']);
  expect(envelope.type).toBe(expectedType);
  expect(envelope.producer).toBe(SYNCNOTES_EVENT_PRODUCER);
  expect(envelope.schemaVersion).toBe(SYNCNOTES_EVENT_SCHEMA_VERSION);
  expect(envelope.eventId.length).toBeGreaterThan(0);
  expect(envelope.resourceId.length).toBeGreaterThan(0);
  expect(Number.isSafeInteger(envelope.resourceVersion)).toBe(true);
  expect(envelope.resourceVersion).toBeGreaterThanOrEqual(1);
  expect(envelope.correlationId.length).toBeGreaterThan(0);
  expect(Number.isFinite(Date.parse(envelope.occurredAt))).toBe(true);
  expect(containsProhibitedEventContent(envelope)).toBe(false);
}

describe('SyncNotes SN-17 Domain Event Contract, Privacy, Deduplication & Publisher', () => {
  it('should align channel names and envelope schema with grupo1.asyncapi.json when building events', () => {
    const asyncApiPath = resolve(
      process.cwd(),
      '../../contracts/grupo1/grupo1.asyncapi.json',
    );
    const asyncApiDoc = JSON.parse(readFileSync(asyncApiPath, 'utf8')) as {
      asyncapi: string;
      defaultContentType: string;
      channels: Record<string, { address: string }>;
      components: {
        schemas: Record<
          string,
          {
            required: string[];
            additionalProperties: boolean;
            properties: {
              type: { const: string };
              producer: { const: string };
              schemaVersion: { const: number };
              data: {
                required: string[];
                additionalProperties: boolean;
              };
            };
          }
        >;
      };
    };

    expect(asyncApiDoc.asyncapi).toBe(SYNCNOTES_ASYNCAPI_VERSION);
    expect(asyncApiDoc.defaultContentType).toBe(SYNCNOTES_EVENT_CONTENT_TYPE);

    const declaredAddresses = Object.values(asyncApiDoc.channels).map(
      (channel) => channel.address,
    );
    for (const eventType of SYNCNOTES_MATERIAL_EVENT_TYPES) {
      expect(declaredAddresses).toContain(eventType);
      expect(SYNCNOTES_MATERIAL_EVENT_CHANNELS[eventType].address).toBe(
        eventType,
      );
      expect(SYNCNOTES_MATERIAL_EVENT_CHANNELS[eventType].transportState).toBe(
        'pending',
      );
    }

    const fixedNow = new Date('2026-12-14T16:30:00.000Z');
    const envelopes = [
      buildMaterialIndexedEvent(
        {
          materialId: MATERIAL_UUID,
          resourceVersion: 1,
          ownerId: OWNER_UUID,
          operationId: OPERATION_UUID,
          correlationId: 'corr-asyncapi-01',
        },
        fixedNow,
      ),
      buildMaterialAudienceUpdatedEvent(
        {
          materialId: MATERIAL_UUID,
          resourceVersion: 1,
          ownerId: OWNER_UUID,
          operationId: null,
          correlationId: 'corr-asyncapi-02',
          dedupeKey: 'audience-private-v1',
        },
        fixedNow,
      ),
      buildMaterialRetiredEvent(
        {
          materialId: MATERIAL_UUID,
          resourceVersion: 2,
          ownerId: OWNER_UUID,
          operationId: null,
          correlationId: 'corr-asyncapi-03',
        },
        fixedNow,
      ),
    ];

    const schemaByType = new Map(
      Object.values(asyncApiDoc.components.schemas).map((schema) => [
        schema.properties.type.const,
        schema,
      ]),
    );

    for (const envelope of envelopes) {
      const schema = schemaByType.get(envelope.type);
      expect(schema).toBeDefined();
      expect(schema?.additionalProperties).toBe(false);
      expect(schema?.properties.data.additionalProperties).toBe(false);
      expect(Object.keys(envelope).sort()).toEqual(
        [...(schema?.required ?? [])].sort(),
      );
      expect(Object.keys(envelope.data).sort()).toEqual(
        [...(schema?.properties.data.required ?? [])].sort(),
      );
      expect(envelope.producer).toBe(schema?.properties.producer.const);
      expect(envelope.schemaVersion).toBe(
        schema?.properties.schemaVersion.const,
      );
      assertValidAsyncApiMaterialEnvelope(envelope, envelope.type);
    }
  });

  it('should throw SyncnotesDomainEventValidationError when envelope has private content, bytes, extra fields, or tokens', () => {
    const validBase = buildMaterialIndexedEvent(
      {
        materialId: MATERIAL_UUID,
        resourceVersion: 1,
        ownerId: OWNER_UUID,
        operationId: OPERATION_UUID,
        correlationId: 'corr-safe-01',
      },
      new Date('2026-12-14T16:30:00.000Z'),
    );

    // Extra envelope fields (full content, private notes, bytes, member lists)
    const invalidEnvelopeVariants: unknown[] = [
      { ...validBase, content: 'Private student notes about exam answers' },
      { ...validBase, documentBytes: Buffer.from('%PDF-1.4 secret bytes') },
      { ...validBase, token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.sig12345678' },
      {
        ...validBase,
        data: {
          ...validBase.data,
          text: 'El teorema fundamental del cálculo...',
        },
      },
      {
        ...validBase,
        data: {
          ...validBase.data,
          blocks: [{ ordinal: 0, text: 'Contenido privado' }],
        },
      },
      {
        ...validBase,
        data: {
          ...validBase.data,
          fileBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
        },
      },
      {
        ...validBase,
        data: {
          ...validBase.data,
          accessToken: 'ya29.a0AfH6SMBxSecretToken',
        },
      },
      {
        ...validBase,
        data: {
          ...validBase.data,
          members: ['student-1', 'student-2'],
        },
      },
      // Sensitive values injected into allowed fields
      {
        ...validBase,
        correlationId: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.signature99',
      },
      {
        ...validBase,
        correlationId: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.signature123',
      },
      {
        ...validBase,
        correlationId: 'sk-live1234567890abcdef',
      },
      {
        ...validBase,
        correlationId: 'password=supersecret',
      },
      {
        ...validBase,
        correlationId: 'https://user:pass@storage.internal/doc.pdf',
      },
      {
        ...validBase,
        correlationId: 'data:application/pdf;base64,JVBERi0xLjQK',
      },
      {
        ...validBase,
        correlationId: '%PDF-1.7-raw-header',
      },
      {
        ...validBase,
        correlationId: 'line1\nline2 private note text',
      },
      {
        ...validBase,
        correlationId: 'free text with spaces should not pass',
      },
      {
        ...validBase,
        eventId: Buffer.from('raw-bytes') as unknown as string,
      },
      {
        ...validBase,
        type: 'syncnotes.material.unknown.v1',
      },
      {
        ...validBase,
        producer: 'g3.chronostudy',
      },
      {
        ...validBase,
        schemaVersion: 2,
      },
      {
        ...validBase,
        resourceVersion: 0,
      },
    ];

    for (const candidate of invalidEnvelopeVariants) {
      expect(() => validateSyncnotesDomainEventEnvelope(candidate)).toThrow(
        SyncnotesDomainEventValidationError,
      );
    }

    expect(
      containsProhibitedEventContent(Buffer.from('secret pdf bytes')),
    ).toBe(true);
    expect(
      containsProhibitedEventContent(
        '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcw',
      ),
    ).toBe(true);
  });

  it('should produce deterministic eventIds for identical transitions and distinct ones when transitions differ', () => {
    const first = computeDeterministicSyncnotesEventId({
      type: 'syncnotes.material.indexado.v1',
      resourceId: MATERIAL_UUID,
      resourceVersion: 1,
      operationId: OPERATION_UUID,
    });
    const repeated = computeDeterministicSyncnotesEventId({
      type: 'syncnotes.material.indexado.v1',
      resourceId: MATERIAL_UUID,
      resourceVersion: 1,
      operationId: OPERATION_UUID,
    });
    const nextVersion = computeDeterministicSyncnotesEventId({
      type: 'syncnotes.material.indexado.v1',
      resourceId: MATERIAL_UUID,
      resourceVersion: 2,
      operationId: OPERATION_UUID,
    });
    const differentOp = computeDeterministicSyncnotesEventId({
      type: 'syncnotes.material.indexado.v1',
      resourceId: MATERIAL_UUID,
      resourceVersion: 1,
      operationId: '00000000-0000-4000-8000-000000000399',
    });
    const retired = computeDeterministicSyncnotesEventId({
      type: 'syncnotes.material.retirado.v1',
      resourceId: MATERIAL_UUID,
      resourceVersion: 1,
      operationId: null,
    });
    const audienceA = computeDeterministicSyncnotesEventId({
      type: 'syncnotes.material.audiencia-actualizada.v1',
      resourceId: MATERIAL_UUID,
      resourceVersion: 1,
      dedupeKey: 'share-course-101',
    });
    const audienceB = computeDeterministicSyncnotesEventId({
      type: 'syncnotes.material.audiencia-actualizada.v1',
      resourceId: MATERIAL_UUID,
      resourceVersion: 1,
      dedupeKey: 'revoke-course-101',
    });

    expect(first).toBe(repeated);
    expect(first).toMatch(/^evt-sn-[0-9a-f]{32}$/);
    expect(new Set([first, nextVersion, differentOp, retired, audienceA, audienceB]).size).toBe(6);
  });

  it('should deduplicate eventIds and reject stale versions when evaluating on publisher or consumer', async () => {
    const clock = new MutableTestClock(new Date('2026-12-14T16:00:00.000Z'));
    const transport = new RecordingEventTransport();
    const publisher = new SyncnotesDomainEventPublisherService(
      transport,
      clock,
    );

    const firstResult = await publisher.publishMaterialIndexed({
      materialId: MATERIAL_UUID,
      resourceVersion: 1,
      ownerId: OWNER_UUID,
      operationId: OPERATION_UUID,
      correlationId: 'corr-dedupe-01',
    });
    const secondResult = await publisher.publishMaterialIndexed({
      materialId: MATERIAL_UUID,
      resourceVersion: 1,
      ownerId: OWNER_UUID,
      operationId: OPERATION_UUID,
      correlationId: 'corr-dedupe-02',
    });

    expect(firstResult.status).toBe('published');
    expect(firstResult.duplicate).toBe(false);
    expect(firstResult.transportConfigured).toBe(true);
    expect(secondResult.status).toBe('duplicate_skipped');
    expect(secondResult.duplicate).toBe(true);
    expect(secondResult.eventId).toBe(firstResult.eventId);
    expect(transport.deliveries).toHaveLength(1);
    expect(transport.deliveries[0]?.context).toEqual({
      channel: 'syncnotes.material.indexado.v1',
      contentType: 'application/json',
      asyncApiVersion: '3.0.0',
    });

    // Consumer-side deduplication & stale version rejection
    const consumerDedupe = new SyncnotesEventDeduplicator({
      windowMs: 24 * MILLISECONDS_PER_HOUR,
      rejectStaleVersions: true,
    });

    const v2Event = buildMaterialIndexedEvent(
      {
        materialId: MATERIAL_UUID,
        resourceVersion: 2,
        ownerId: OWNER_UUID,
        operationId: '00000000-0000-4000-8000-000000000302',
        correlationId: 'corr-v2',
      },
      clock.now(),
    );
    const v1LateEvent = buildMaterialIndexedEvent(
      {
        materialId: MATERIAL_UUID,
        resourceVersion: 1,
        ownerId: OWNER_UUID,
        operationId: OPERATION_UUID,
        correlationId: 'corr-v1-late',
      },
      clock.now(),
    );

    expect(consumerDedupe.evaluateAndRecord(v2Event, clock.now())).toMatchObject({
      accepted: true,
      duplicate: false,
      staleVersion: false,
      reason: 'accepted',
    });
    expect(consumerDedupe.evaluateAndRecord(v2Event, clock.now())).toMatchObject({
      accepted: false,
      duplicate: true,
      staleVersion: false,
      reason: 'duplicate_event_id',
    });
    expect(
      consumerDedupe.evaluateAndRecord(v1LateEvent, clock.now()),
    ).toMatchObject({
      accepted: false,
      duplicate: false,
      staleVersion: true,
      reason: 'stale_resource_version',
      latestSeenVersion: 2,
    });
  });

  it('should skip without blocking when transport is absent and allow retry when transport fails', async () => {
    const clock = new MutableTestClock(new Date('2026-12-14T16:00:00.000Z'));

    // 1. No transport configured (default broker-free behavior)
    const noTransportPublisher = new SyncnotesDomainEventPublisherService(
      undefined,
      clock,
    );
    expect(noTransportPublisher.isTransportConfigured()).toBe(false);

    const res1 = await noTransportPublisher.publishMaterialAudienceUpdated({
      materialId: MATERIAL_UUID,
      resourceVersion: 1,
      ownerId: OWNER_UUID,
      operationId: null,
      correlationId: 'corr-noop-01',
      dedupeKey: 'aud-1',
    });
    expect(res1.status).toBe('unconfigured_transport');
    expect(res1.transportConfigured).toBe(false);
    expect(res1.duplicate).toBe(false);
    assertValidAsyncApiMaterialEnvelope(
      res1.envelope,
      'syncnotes.material.audiencia-actualizada.v1',
    );

    const res1Dup = await noTransportPublisher.publishMaterialAudienceUpdated({
      materialId: MATERIAL_UUID,
      resourceVersion: 1,
      ownerId: OWNER_UUID,
      operationId: null,
      correlationId: 'corr-noop-01',
      dedupeKey: 'aud-1',
    });
    expect(res1Dup.status).toBe('duplicate_skipped');
    expect(res1Dup.duplicate).toBe(true);
    expect(res1Dup.eventId).toBe(res1.eventId);

    // 2. Transient transport failure does not throw and does not mark eventId as delivered
    let attempts = 0;
    const flakyTransport: SyncnotesDomainEventTransport = {
      dispatch: vi.fn().mockImplementation(async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('Broker temporarily unreachable');
        }
      }),
    };

    const flakyPublisher = new SyncnotesDomainEventPublisherService(
      flakyTransport,
      clock,
    );

    const failedAttempt = await flakyPublisher.publishMaterialRetired({
      materialId: MATERIAL_UUID,
      resourceVersion: 2,
      ownerId: OWNER_UUID,
      correlationId: 'corr-flaky-01',
    });
    expect(failedAttempt.status).toBe('transport_failed');
    expect(failedAttempt.errorMessage).toContain('Broker temporarily unreachable');
    expect(flakyPublisher.hasPublishedEventId(failedAttempt.eventId)).toBe(false);

    const retryAttempt = await flakyPublisher.publishMaterialRetired({
      materialId: MATERIAL_UUID,
      resourceVersion: 2,
      ownerId: OWNER_UUID,
      correlationId: 'corr-flaky-01',
    });
    expect(retryAttempt.status).toBe('published');
    expect(retryAttempt.eventId).toBe(failedAttempt.eventId);
    expect(flakyPublisher.hasPublishedEventId(retryAttempt.eventId)).toBe(true);
  });

  it('should resolve safe correlation IDs and strip values when headers are sensitive', () => {
    expect(
      extractCorrelationIdFromHeaders({
        correlationId: 'corr-header-123',
        requestId: 'req-header-456',
      }),
    ).toBe('corr-header-123');
    expect(
      extractCorrelationIdFromHeaders({
        requestId: 'req-header-456',
      }),
    ).toBe('req-header-456');
    expect(
      extractCorrelationIdFromHeaders({
        correlationId: 'Bearer secret-token-value-123456',
      }),
    ).toBeUndefined();
    expect(
      resolveSyncnotesCorrelationId(
        'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMTIzIn0.signature99',
        'corr-safe-fallback',
      ),
    ).toBe('corr-safe-fallback');
  });

  it('should publish syncnotes.material.indexado.v1 only when import worker persists SUCCEEDED', async () => {
    const clock = new MutableTestClock(new Date('2026-12-14T17:00:00.000Z'));
    const transport = new RecordingEventTransport();
    const publisher = new SyncnotesDomainEventPublisherService(
      transport,
      clock,
    );

    const callOrder: string[] = [];
    const prismaMock = {
      processingOperation: {
        updateMany: vi.fn().mockImplementation(async (args: { data: { status: string } }) => {
          callOrder.push(`db:${args.data.status}`);
          return { count: 1 };
        }),
        findUnique: vi.fn().mockResolvedValue({
          id: OPERATION_UUID,
          materialId: MATERIAL_UUID,
          status: 'PROCESSING',
          material: {
            id: MATERIAL_UUID,
            ownerId: OWNER_UUID,
            subjectId: 'subject-calculo-1',
            periodId: 'period-2026-2',
            status: 'ACTIVE',
            versions: [{ versionNumber: 3 }],
            sources: [
              {
                id: SOURCE_UUID,
                reference: 'document-secret-01',
                label: 'pdf',
                metadata: {
                  purpose: 'study',
                  fileName: 'examen-privado.pdf',
                  fileSize: 4096,
                  format: 'pdf',
                  mediaType: 'application/pdf',
                  extension: '.pdf',
                },
              },
            ],
          },
        }),
      },
    };

    const spyTransport: SyncnotesDomainEventTransport = {
      dispatch: (envelope, context) => {
        callOrder.push(`event:${envelope.type}`);
        transport.dispatch(envelope, context);
      },
    };
    const orderedPublisher = new SyncnotesDomainEventPublisherService(
      spyTransport,
      clock,
    );

    const worker = new SyncnotesImportWorker(
      prismaMock as unknown as PrismaService,
      undefined,
      clock,
      orderedPublisher,
    );

    worker.enqueue(OPERATION_UUID, { correlationId: 'corr-import-777' });
    // Must not publish synchronously before worker runs
    expect(transport.deliveries).toHaveLength(0);

    await worker.waitForOperation(OPERATION_UUID);

    expect(callOrder).toEqual([
      'db:PROCESSING',
      'db:SUCCEEDED',
      'event:syncnotes.material.indexado.v1',
    ]);
    expect(transport.deliveries).toHaveLength(1);
    const delivered = transport.deliveries[0]!.envelope;
    assertValidAsyncApiMaterialEnvelope(
      delivered,
      'syncnotes.material.indexado.v1',
    );
    expect(delivered).toMatchObject({
      type: 'syncnotes.material.indexado.v1',
      producer: 'g1.syncnotes',
      schemaVersion: 1,
      resourceId: MATERIAL_UUID,
      resourceVersion: 3,
      correlationId: 'corr-import-777',
      occurredAt: '2026-12-14T17:00:00.000Z',
      data: {
        ownerId: OWNER_UUID,
        operationId: OPERATION_UUID,
      },
    });
    expect(JSON.stringify(delivered)).not.toContain('examen-privado.pdf');
    expect(JSON.stringify(delivered)).not.toContain('document-secret-01');
    await worker.onModuleDestroy();

    // Failed execution must NOT publish any event
    const failedTransport = new RecordingEventTransport();
    const failedPublisher = new SyncnotesDomainEventPublisherService(
      failedTransport,
      clock,
    );
    const failingExecutor: SyncnotesImportJobExecutor = {
      execute: vi
        .fn()
        .mockRejectedValue(
          new SyncnotesProcessingError('STORAGE_ERROR', 'Failed to read source'),
        ),
    };
    const failingWorker = new SyncnotesImportWorker(
      prismaMock as unknown as PrismaService,
      failingExecutor,
      clock,
      failedPublisher,
    );
    await failingWorker.processOperation(OPERATION_UUID, {
      correlationId: 'corr-failed-01',
    });
    expect(failedTransport.deliveries).toHaveLength(0);
    await failingWorker.onModuleDestroy();

    // Transport failure must NOT mark an already-SUCCEEDED operation as FAILED
    const crashingPublisher: SyncnotesDomainEventPublisher = {
      publish: vi.fn().mockRejectedValue(new Error('unexpected publisher crash')),
      publishMaterialIndexed: vi
        .fn()
        .mockRejectedValue(new Error('unexpected publisher crash')),
      publishMaterialAudienceUpdated: vi.fn(),
      publishMaterialRetired: vi.fn(),
    };
    prismaMock.processingOperation.updateMany.mockClear();
    const resilientWorker = new SyncnotesImportWorker(
      prismaMock as unknown as PrismaService,
      undefined,
      clock,
      crashingPublisher,
    );
    await resilientWorker.processOperation(OPERATION_UUID);
    const statusesWritten = prismaMock.processingOperation.updateMany.mock.calls.map(
      (call) => call[0]?.data?.status,
    );
    expect(statusesWritten).toEqual(['PROCESSING', 'SUCCEEDED']);
    expect(statusesWritten).not.toContain('FAILED');
    await resilientWorker.onModuleDestroy();

    // Suppress unused variable warning for publisher
    expect(publisher.isTransportConfigured()).toBe(true);
  });

  it('should publish syncnotes.material.retirado.v1 only when REVOKED is persisted effectively', async () => {
    const clock = new MutableTestClock(new Date('2026-12-14T18:00:00.000Z'));
    const transport = new RecordingEventTransport();
    const publisher = new SyncnotesDomainEventPublisherService(
      transport,
      clock,
    );

    const retiredAt = new Date('2026-12-14T18:00:00.000Z');
    const callOrder: string[] = [];
    let currentStatus: MaterialStatus = MaterialStatus.ACTIVE;

    const prismaMock = {
      owner: {
        findUnique: vi.fn().mockResolvedValue({
          id: OWNER_UUID,
          externalId: 'student-01',
          displayName: 'Student 01',
        }),
      },
      studyMaterial: {
        findUnique: vi.fn().mockImplementation(async () => ({
          id: MATERIAL_UUID,
          ownerId: OWNER_UUID,
          subjectId: 'subject-1',
          periodId: 'period-2026-2',
          title: 'CONFIDENTIAL EXAM SOLUTIONS',
          visibility: 'PRIVATE',
          status: currentStatus,
          retentionUntil: null,
          createdAt: new Date('2026-12-10T10:00:00.000Z'),
          updatedAt: retiredAt,
          owner: {
            id: OWNER_UUID,
            externalId: 'student-01',
            displayName: 'Student 01',
          },
          versions: [{ versionNumber: 2 }],
        })),
        updateMany: vi.fn().mockImplementation(async () => {
          callOrder.push('db:REVOKED');
          currentStatus = MaterialStatus.REVOKED;
          return { count: 1 };
        }),
      },
      materialVersion: {
        findMany: vi.fn().mockResolvedValue([
          { id: VERSION_UUID, versionNumber: 2, _count: { blocks: 3 } },
        ]),
      },
      source: {
        findMany: vi.fn().mockResolvedValue([{ reference: 'doc-1' }]),
      },
      materialPermission: {
        count: vi.fn().mockResolvedValue(1),
      },
      processingOperation: {
        count: vi.fn().mockResolvedValue(1),
        findUnique: vi.fn().mockResolvedValue(null),
      },
    };

    const orderedTransport: SyncnotesDomainEventTransport = {
      dispatch: (envelope, context) => {
        callOrder.push(`event:${envelope.type}`);
        transport.dispatch(envelope, context);
      },
    };
    const orderedPublisher = new SyncnotesDomainEventPublisherService(
      orderedTransport,
      clock,
    );
    const workerMock = { enqueue: vi.fn() } as unknown as SyncnotesImportWorker;

    const service = new SyncnotesService(
      prismaMock as unknown as PrismaService,
      workerMock,
      undefined,
      clock,
      undefined,
      orderedPublisher,
      {
        verifyConfirmation: vi.fn(async () => ({
          verified: true,
          mode: 'platform_auth' as const,
        })),
      },
    );

    // Version conflict (expectedVersion=1 != 2) must NOT publish
    await expect(
      service.retireMaterial(
        MATERIAL_UUID,
        { expectedVersion: 1 },
        {
          requester: OWNER_UUID,
          confirmationId: 'confirm-retire-01',
          correlationId: 'corr-conflict-01',
        },
      ),
    ).rejects.toThrow();
    expect(transport.deliveries).toHaveLength(0);

    // Effective retirement publishes AFTER DB transition
    const retiredResponse = await service.retireMaterial(
      MATERIAL_UUID,
      { expectedVersion: 2 },
      {
        requester: OWNER_UUID,
        confirmationId: 'confirm-retire-01',
        correlationId: 'corr-retire-888',
      },
    );
    expect(retiredResponse.status).toBe('REVOKED');
    expect(retiredResponse.alreadyRevoked).toBe(false);
    expect(callOrder).toEqual(['db:REVOKED', 'event:syncnotes.material.retirado.v1']);
    expect(transport.deliveries).toHaveLength(1);

    const retiredEvent = transport.deliveries[0]!.envelope;
    assertValidAsyncApiMaterialEnvelope(
      retiredEvent,
      'syncnotes.material.retirado.v1',
    );
    expect(retiredEvent).toMatchObject({
      type: 'syncnotes.material.retirado.v1',
      resourceId: MATERIAL_UUID,
      resourceVersion: 2,
      correlationId: 'corr-retire-888',
      occurredAt: retiredAt.toISOString(),
      data: {
        ownerId: OWNER_UUID,
        operationId: null,
      },
    });
    expect(JSON.stringify(retiredEvent)).not.toContain('CONFIDENTIAL EXAM SOLUTIONS');
    expect(JSON.stringify(retiredEvent)).not.toContain('confirm-retire-01');

    // Idempotent replay on already-REVOKED material must NOT publish another event
    const replayResponse = await service.retireMaterial(
      MATERIAL_UUID,
      { expectedVersion: 2 },
      {
        requester: OWNER_UUID,
        confirmationId: 'confirm-retire-02',
        correlationId: 'corr-retire-replay',
      },
    );
    expect(replayResponse.alreadyRevoked).toBe(true);
    expect(replayResponse.idempotentReplay).toBe(true);
    expect(transport.deliveries).toHaveLength(1);
    expect(publisher.isTransportConfigured()).toBe(true);
  });

  it('should publish syncnotes.material.indexado.v1 without leaking content when PDF/XLSX extraction reaches READY', async () => {
    const clock = new MutableTestClock(new Date('2026-12-14T19:00:00.000Z'));
    const transport = new RecordingEventTransport();
    const publisher = new SyncnotesDomainEventPublisherService(
      transport,
      clock,
    );

    const secretPdfText = 'CONTENIDO PRIVADO DE APUNTES CONFIDENCIALES DE CALCULO';
    const pdfBuffer = buildMinimalDigitalPdf([secretPdfText], 'Titulo Privado PDF');
    const pdfVersionId = '00000000-0000-4000-8000-000000000411';
    const pdfOpId = '00000000-0000-4000-8000-000000000311';

    const pdfPrismaMock = {
      studyMaterial: {
        findUnique: vi.fn().mockResolvedValue({
          id: MATERIAL_UUID,
          ownerId: OWNER_UUID,
          subjectId: 'subject-1',
          periodId: 'period-2026-2',
          title: 'Titulo Privado PDF',
          status: 'ACTIVE',
          owner: { id: OWNER_UUID, externalId: 'student-01' },
          sources: [
            {
              id: SOURCE_UUID,
              reference: 'doc-pdf-01',
              label: 'pdf',
              metadata: {
                format: 'pdf',
                mediaType: 'application/pdf',
                extension: '.pdf',
              },
            },
          ],
          versions: [],
        }),
      },
      materialVersion: {
        create: vi.fn().mockResolvedValue({
          id: pdfVersionId,
          materialId: MATERIAL_UUID,
          versionNumber: 1,
          status: 'PROCESSING',
          checksum: 'abc',
        }),
        update: vi.fn().mockResolvedValue({
          id: pdfVersionId,
          materialId: MATERIAL_UUID,
          versionNumber: 1,
          status: 'READY',
          blocks: [
            {
              id: '00000000-0000-4000-8000-000000000901',
              versionId: pdfVersionId,
              ordinal: 0,
              blockType: 'TEXT',
              text: secretPdfText,
            },
          ],
        }),
      },
      processingOperation: {
        create: vi.fn().mockResolvedValue({
          id: pdfOpId,
          status: 'PROCESSING',
        }),
        update: vi.fn().mockResolvedValue({
          id: pdfOpId,
          status: 'SUCCEEDED',
        }),
      },
    };

    const pdfService = new PdfExtractionService(
      new ExtractionRepository(pdfPrismaMock as unknown as PrismaService),
      undefined,
      publisher,
      clock,
    );

    const pdfResult = await pdfService.extractMaterialPdf({
      materialId: MATERIAL_UUID,
      ownerId: OWNER_UUID,
      content: pdfBuffer,
      correlationId: 'corr-pdf-extract-01',
    });
    expect(pdfResult.status).toBe('extracted');
    expect(pdfResult.versionStatus).toBe('READY');
    expect(transport.deliveries).toHaveLength(1);
    const pdfEvent = transport.deliveries[0]!.envelope;
    assertValidAsyncApiMaterialEnvelope(
      pdfEvent,
      'syncnotes.material.indexado.v1',
    );
    expect(pdfEvent).toMatchObject({
      resourceId: MATERIAL_UUID,
      resourceVersion: 1,
      correlationId: 'corr-pdf-extract-01',
      data: {
        ownerId: OWNER_UUID,
        operationId: pdfOpId,
      },
    });
    expect(JSON.stringify(pdfEvent)).not.toContain(secretPdfText);
    expect(JSON.stringify(pdfEvent)).not.toContain('Titulo Privado PDF');
    expect(JSON.stringify(pdfEvent)).not.toContain('%PDF-');

    // Failed PDF extraction (no binary provided) must NOT publish
    const failedPdfResult = await pdfService.extractMaterialPdf({
      materialId: MATERIAL_UUID,
      ownerId: OWNER_UUID,
      correlationId: 'corr-pdf-failed',
    });
    expect(failedPdfResult.status).toBe('failed');
    expect(transport.deliveries).toHaveLength(1);

    // XLSX extraction publishes v2 with no cell values or zip bytes leaked
    const secretCellValue = 'RESPUESTA PRIVADA EXCEL 42';
    const xlsxBuffer = buildMinimalXlsx('NotasPrivadas', [
      ['Tema', 'Detalle'],
      ['Derivadas', secretCellValue],
    ]);
    const xlsxVersionId = '00000000-0000-4000-8000-000000000412';
    const xlsxOpId = '00000000-0000-4000-8000-000000000312';

    const xlsxPrismaMock = {
      studyMaterial: {
        findUnique: vi.fn().mockResolvedValue({
          id: MATERIAL_UUID,
          ownerId: OWNER_UUID,
          subjectId: 'subject-1',
          periodId: 'period-2026-2',
          title: 'Hoja Privada',
          status: 'ACTIVE',
          owner: { id: OWNER_UUID, externalId: 'student-01' },
          sources: [
            {
              id: SOURCE_UUID,
              reference: 'doc-xlsx-01',
              label: 'xlsx',
              metadata: {
                format: 'xlsx',
                mediaType:
                  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                extension: '.xlsx',
              },
            },
          ],
          versions: [{ versionNumber: 1 }],
        }),
      },
      materialVersion: {
        create: vi.fn().mockResolvedValue({
          id: xlsxVersionId,
          materialId: MATERIAL_UUID,
          versionNumber: 2,
          status: 'PROCESSING',
          checksum: 'def',
        }),
        update: vi.fn().mockImplementation(async (args: { data: { blocks?: { create: Array<{ ordinal: number; blockType: string; text: string }> } } }) => ({
          id: xlsxVersionId,
          materialId: MATERIAL_UUID,
          versionNumber: 2,
          status: 'READY',
          blocks: (args.data.blocks?.create ?? []).map((b, idx) => ({
            id: `00000000-0000-4000-8000-00000000091${idx}`,
            versionId: xlsxVersionId,
            ordinal: b.ordinal,
            blockType: b.blockType,
            text: b.text,
          })),
        })),
      },
      processingOperation: {
        create: vi.fn().mockResolvedValue({
          id: xlsxOpId,
          status: 'PROCESSING',
        }),
        update: vi.fn().mockResolvedValue({
          id: xlsxOpId,
          status: 'SUCCEEDED',
        }),
      },
    };

    const xlsxService = new XlsxExtractionService(
      new ExtractionRepository(xlsxPrismaMock as unknown as PrismaService),
      undefined,
      publisher,
      clock,
    );

    const xlsxResult = await xlsxService.extractMaterialXlsx({
      materialId: MATERIAL_UUID,
      ownerId: OWNER_UUID,
      content: xlsxBuffer,
      correlationId: 'corr-xlsx-extract-02',
    });
    expect(xlsxResult.status).toBe('extracted');
    expect(transport.deliveries).toHaveLength(2);
    const xlsxEvent = transport.deliveries[1]!.envelope;
    assertValidAsyncApiMaterialEnvelope(
      xlsxEvent,
      'syncnotes.material.indexado.v1',
    );
    expect(xlsxEvent).toMatchObject({
      resourceId: MATERIAL_UUID,
      resourceVersion: 2,
      correlationId: 'corr-xlsx-extract-02',
      data: {
        ownerId: OWNER_UUID,
        operationId: xlsxOpId,
      },
    });
    expect(JSON.stringify(xlsxEvent)).not.toContain(secretCellValue);
    expect(JSON.stringify(xlsxEvent)).not.toContain('NotasPrivadas');
  });

  it('should wire SyncnotesModule with unconfigured transport without blocking when default config is used', async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    }).compile();

    const publisherService = moduleFixture.get(
      SyncnotesDomainEventPublisherService,
    );
    const publisherPort = moduleFixture.get<SyncnotesDomainEventPublisher>(
      SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
    );
    expect(publisherPort).toBe(publisherService);
    expect(publisherService.isTransportConfigured()).toBe(false);

    const result = await publisherPort.publishMaterialIndexed({
      materialId: MATERIAL_UUID,
      resourceVersion: 1,
      ownerId: OWNER_UUID,
      operationId: OPERATION_UUID,
      correlationId: 'corr-module-default',
    });
    expect(result.status).toBe('unconfigured_transport');
    expect(result.transportConfigured).toBe(false);
    await moduleFixture.close();
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite(
  'SyncNotes SN-17 PostgreSQL Persistence & Lifecycle Event Integration',
  () => {
    it('should publish domain events after import, extraction, normalization, and retirement when run on PostgreSQL', async () => {
      const clock = new MutableTestClock(new Date('2026-12-14T20:00:00.000Z'));
      const transport = new RecordingEventTransport();

      const moduleFixture = await Test.createTestingModule({
        imports: [SyncnotesModule],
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

      const prisma = moduleFixture.get(PrismaService);
      const syncnotesService = moduleFixture.get(SyncnotesService);
      const worker = moduleFixture.get(SyncnotesImportWorker);
      const pdfService = moduleFixture.get(PdfExtractionService);
      const normService = moduleFixture.get(ContentNormalizationService);

      const createdMaterialIds: string[] = [];
      const createdOwnerIds: string[] = [];

      try {
        const owner = await prisma.owner.create({
          data: {
            externalId: `sn17-pg-owner-${randomUUID()}`,
            displayName: 'Estudiante SN-17',
          },
        });
        createdOwnerIds.push(owner.id);

        // 1. Import material -> queued (no event yet) -> worker succeeds -> syncnotes.material.indexado.v1
        const imported = await syncnotesService.importMaterial(
          {
            documentId: `sn17-doc-${randomUUID()}`,
            ownerId: owner.id,
            subjectId: 'subject-sn17',
            periodId: 'period-2026-2',
            purpose: 'study',
            fileName: 'apuntes-privados-sn17.pdf',
            fileSize: 4096,
            mediaType: 'application/pdf',
            extension: '.pdf',
            metadata: { title: 'Apuntes Confidenciales SN-17', pageCount: 1 },
          },
          { correlationId: 'corr-pg-import-01' },
        );
        createdMaterialIds.push(imported.materialId);

        await worker.waitForOperation(imported.operationId);

        const persistedOp = await prisma.processingOperation.findUnique({
          where: { id: imported.operationId },
        });
        expect(persistedOp?.status).toBe(OperationStatus.SUCCEEDED);
        expect(transport.deliveries).toHaveLength(1);
        const importEvent = transport.deliveries[0]!.envelope;
        assertValidAsyncApiMaterialEnvelope(
          importEvent,
          'syncnotes.material.indexado.v1',
        );
        expect(importEvent).toMatchObject({
          resourceId: imported.materialId,
          resourceVersion: 1,
          correlationId: 'corr-pg-import-01',
          data: {
            ownerId: owner.id,
            operationId: imported.operationId,
          },
        });

        // 2. PDF extraction -> creates MaterialVersion v1 READY -> publishes syncnotes.material.indexado.v1
        const privateBody = 'TEXTO PRIVADO DEL ESTUDIANTE PARA PRUEBA SN17 NO DEBE SALIR EN EVENTOS';
        const pdfResult = await pdfService.extractMaterialPdf({
          materialId: imported.materialId,
          ownerId: owner.id,
          content: buildMinimalDigitalPdf([privateBody], 'Titulo Secreto SN17'),
          correlationId: 'corr-pg-extract-01',
        });
        expect(pdfResult.status).toBe('extracted');
        expect(pdfResult.versionNumber).toBe(1);
        expect(pdfResult.versionStatus).toBe(MaterialVersionStatus.READY);
        expect(transport.deliveries).toHaveLength(2);
        const extractEvent = transport.deliveries[1]!.envelope;
        assertValidAsyncApiMaterialEnvelope(
          extractEvent,
          'syncnotes.material.indexado.v1',
        );
        expect(extractEvent).toMatchObject({
          resourceId: imported.materialId,
          resourceVersion: 1,
          correlationId: 'corr-pg-extract-01',
          data: {
            ownerId: owner.id,
            operationId: pdfResult.operationId,
          },
        });
        expect(extractEvent.eventId).not.toBe(importEvent.eventId);
        expect(JSON.stringify(extractEvent)).not.toContain(privateBody);

        // 3. Content normalization -> creates MaterialVersion v2 READY -> publishes syncnotes.material.indexado.v1 (version 2)
        const normResult = await normService.normalizeMaterialVersion({
          materialId: imported.materialId,
          ownerId: owner.id,
          sourceVersionId: pdfResult.versionId,
          correlationId: 'corr-pg-normalize-02',
        });
        expect(normResult.status).toBe('normalized');
        expect(normResult.deduplicated).toBe(false);
        expect(normResult.versionNumber).toBe(2);
        expect(transport.deliveries).toHaveLength(3);
        const normEvent = transport.deliveries[2]!.envelope;
        assertValidAsyncApiMaterialEnvelope(
          normEvent,
          'syncnotes.material.indexado.v1',
        );
        expect(normEvent).toMatchObject({
          resourceId: imported.materialId,
          resourceVersion: 2,
          correlationId: 'corr-pg-normalize-02',
          data: {
            ownerId: owner.id,
            operationId: normResult.operationId,
          },
        });
        expect(JSON.stringify(normEvent)).not.toContain(privateBody);

        // Deduplicated re-normalization must NOT emit a duplicate event
        const dedupNormResult = await normService.normalizeMaterialVersion({
          materialId: imported.materialId,
          ownerId: owner.id,
          sourceVersionId: pdfResult.versionId,
          correlationId: 'corr-pg-normalize-dup',
        });
        expect(dedupNormResult.deduplicated).toBe(true);
        expect(transport.deliveries).toHaveLength(3);

        // 4. Logical retirement -> persists REVOKED -> publishes syncnotes.material.retirado.v1 (version 2)
        const retired = await syncnotesService.retireMaterial(
          imported.materialId,
          { expectedVersion: 2 },
          {
            requester: owner.id,
            confirmationId: 'confirm-pg-retire-01',
            correlationId: 'corr-pg-retire-01',
          },
        );
        expect(retired.status).toBe('REVOKED');
        expect(retired.alreadyRevoked).toBe(false);
        expect(transport.deliveries).toHaveLength(4);
        const retiredEvent = transport.deliveries[3]!.envelope;
        assertValidAsyncApiMaterialEnvelope(
          retiredEvent,
          'syncnotes.material.retirado.v1',
        );
        expect(retiredEvent).toMatchObject({
          resourceId: imported.materialId,
          resourceVersion: 2,
          correlationId: 'corr-pg-retire-01',
          data: {
            ownerId: owner.id,
            operationId: null,
          },
        });

        // Idempotent retirement replay must NOT emit another event
        const replayRetired = await syncnotesService.retireMaterial(
          imported.materialId,
          { expectedVersion: 2 },
          {
            requester: owner.id,
            confirmationId: 'confirm-pg-retire-02',
            correlationId: 'corr-pg-retire-replay',
          },
        );
        expect(replayRetired.alreadyRevoked).toBe(true);
        expect(transport.deliveries).toHaveLength(4);

        // Verify all persisted records remain intact in PostgreSQL
        const persistedMaterial = await prisma.studyMaterial.findUnique({
          where: { id: imported.materialId },
          include: { versions: true, operations: true },
        });
        expect(persistedMaterial?.status).toBe(MaterialStatus.REVOKED);
        expect(persistedMaterial?.versions).toHaveLength(2);
        expect(
          persistedMaterial?.operations.map((op) => op.operationType).sort(),
        ).toEqual([
          OperationType.EXTRACT,
          OperationType.INGEST,
          OperationType.NORMALIZE,
        ]);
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
        await moduleFixture.close();
      }
    });

    it('should keep PostgreSQL persistence committed when transport is absent or throws', async () => {
      // Case A: Default module (no transport configured)
      const defaultModule = await Test.createTestingModule({
        imports: [SyncnotesModule],
      })
        .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
        .useValue({ execute: defaultExecuteImportJob })
        .overrideProvider(ChatApiConfirmationVerifierAdapter)
        .useValue({
          verifyConfirmation: vi.fn(async () => ({
            verified: true,
            mode: 'platform_auth' as const,
          })),
        })
        .compile();

      const prismaA = defaultModule.get(PrismaService);
      const serviceA = defaultModule.get(SyncnotesService);
      const workerA = defaultModule.get(SyncnotesImportWorker);
      const createdMaterialsA: string[] = [];
      const createdOwnersA: string[] = [];

      try {
        const owner = await prismaA.owner.create({
          data: { externalId: `sn17-pg-notransport-${randomUUID()}` },
        });
        createdOwnersA.push(owner.id);

        const imported = await serviceA.importMaterial({
          documentId: `sn17-notransport-doc-${randomUUID()}`,
          ownerId: owner.id,
          subjectId: 'subject-sn17-nt',
          periodId: 'period-2026-2',
          purpose: 'study',
          fileName: 'sin-transporte.pdf',
          fileSize: 2048,
          mediaType: 'application/pdf',
          extension: '.pdf',
        });
        createdMaterialsA.push(imported.materialId);

        await workerA.waitForOperation(imported.operationId);
        const op = await prismaA.processingOperation.findUnique({
          where: { id: imported.operationId },
        });
        expect(op?.status).toBe(OperationStatus.SUCCEEDED);

        const retired = await serviceA.retireMaterial(
          imported.materialId,
          { expectedVersion: 1 },
          {
            requester: owner.id,
            confirmationId: 'confirm-no-transport',
          },
        );
        expect(retired.status).toBe('REVOKED');
      } finally {
        await workerA.waitForIdle();
        if (createdMaterialsA.length > 0) {
          await prismaA.studyMaterial.deleteMany({
            where: { id: { in: createdMaterialsA } },
          });
        }
        if (createdOwnersA.length > 0) {
          await prismaA.owner.deleteMany({
            where: { id: { in: createdOwnersA } },
          });
        }
        await defaultModule.close();
      }

      // Case B: Transport throws on dispatch -> PostgreSQL persistence stays committed
      const failingTransport: SyncnotesDomainEventTransport = {
        dispatch: vi
          .fn()
          .mockRejectedValue(new Error('Downstream transport unavailable')),
      };
      const failingModule = await Test.createTestingModule({
        imports: [SyncnotesModule],
      })
        .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
        .useValue({ execute: defaultExecuteImportJob })
        .overrideProvider(SYNCNOTES_DOMAIN_EVENT_TRANSPORT)
        .useValue(failingTransport)
        .overrideProvider(ChatApiConfirmationVerifierAdapter)
        .useValue({
          verifyConfirmation: vi.fn(async () => ({
            verified: true,
            mode: 'platform_auth' as const,
          })),
        })
        .compile();

      const prismaB = failingModule.get(PrismaService);
      const serviceB = failingModule.get(SyncnotesService);
      const workerB = failingModule.get(SyncnotesImportWorker);
      const createdMaterialsB: string[] = [];
      const createdOwnersB: string[] = [];

      try {
        const owner = await prismaB.owner.create({
          data: { externalId: `sn17-pg-failtransport-${randomUUID()}` },
        });
        createdOwnersB.push(owner.id);

        const imported = await serviceB.importMaterial({
          documentId: `sn17-failtransport-doc-${randomUUID()}`,
          ownerId: owner.id,
          subjectId: 'subject-sn17-ft',
          periodId: 'period-2026-2',
          purpose: 'study',
          fileName: 'transporte-caido.pdf',
          fileSize: 2048,
          mediaType: 'application/pdf',
          extension: '.pdf',
        });
        createdMaterialsB.push(imported.materialId);

        await workerB.waitForOperation(imported.operationId);
        const op = await prismaB.processingOperation.findUnique({
          where: { id: imported.operationId },
        });
        expect(op?.status).toBe(OperationStatus.SUCCEEDED);

        const retired = await serviceB.retireMaterial(
          imported.materialId,
          { expectedVersion: 1 },
          {
            requester: owner.id,
            confirmationId: 'confirm-failing-transport',
          },
        );
        expect(retired.status).toBe('REVOKED');

        const persisted = await prismaB.studyMaterial.findUnique({
          where: { id: imported.materialId },
        });
        expect(persisted?.status).toBe(MaterialStatus.REVOKED);
        expect(failingTransport.dispatch).toHaveBeenCalledTimes(2);
      } finally {
        await workerB.waitForIdle();
        if (createdMaterialsB.length > 0) {
          await prismaB.studyMaterial.deleteMany({
            where: { id: { in: createdMaterialsB } },
          });
        }
        if (createdOwnersB.length > 0) {
          await prismaB.owner.deleteMany({
            where: { id: { in: createdOwnersB } },
          });
        }
        await failingModule.close();
      }
    });

    it('should not publish syncnotes.material.indexado.v1 when async import job fails in PostgreSQL', async () => {
      const transport = new RecordingEventTransport();
      const failingExecutor: SyncnotesImportJobExecutor = {
        execute: vi
          .fn()
          .mockRejectedValue(
            new SyncnotesProcessingError(
              'EXTRACT_SIMULATED_FAILURE',
              'Simulated processing failure',
            ),
          ),
      };

      const moduleFixture = await Test.createTestingModule({
        imports: [SyncnotesModule],
      })
        .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
        .useValue(failingExecutor)
        .overrideProvider(SYNCNOTES_DOMAIN_EVENT_TRANSPORT)
        .useValue(transport)
        .compile();

      const prisma = moduleFixture.get(PrismaService);
      const service = moduleFixture.get(SyncnotesService);
      const worker = moduleFixture.get(SyncnotesImportWorker);
      const createdMaterialIds: string[] = [];
      const createdOwnerIds: string[] = [];

      try {
        const owner = await prisma.owner.create({
          data: { externalId: `sn17-pg-failjob-${randomUUID()}` },
        });
        createdOwnerIds.push(owner.id);

        const imported = await service.importMaterial({
          documentId: `sn17-failjob-doc-${randomUUID()}`,
          ownerId: owner.id,
          subjectId: 'subject-sn17-fj',
          periodId: 'period-2026-2',
          purpose: 'study',
          fileName: 'fallo-worker.pdf',
          fileSize: 2048,
          mediaType: 'application/pdf',
          extension: '.pdf',
        });
        createdMaterialIds.push(imported.materialId);

        await worker.waitForOperation(imported.operationId);
        const op = await prisma.processingOperation.findUnique({
          where: { id: imported.operationId },
        });
        expect(op?.status).toBe(OperationStatus.FAILED);
        expect(transport.deliveries).toHaveLength(0);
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
        await moduleFixture.close();
      }
    });
  },
);
