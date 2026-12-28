import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test, TestingModule } from '@nestjs/testing';
import { SyncnotesController } from './syncnotes.controller.js';
import { SyncnotesModule } from '../syncnotes.module.js';
import { SyncnotesService } from '../application/syncnotes.service.js';
import { MaterialAccessService } from '../application/material-access.service.js';

describe('SyncnotesModule', () => {
  let moduleFixture: TestingModule;
  let controller: SyncnotesController;

  beforeEach(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    }).compile();

    controller = moduleFixture.get(SyncnotesController);
  });

  afterEach(async () => {
    await moduleFixture.close();
  });

  it('should load the controller and services when module compiles', () => {
    expect(controller).toBeInstanceOf(SyncnotesController);
    expect(moduleFixture.get(SyncnotesService)).toBeInstanceOf(
      SyncnotesService,
    );
    expect(moduleFixture.get(MaterialAccessService)).toBeInstanceOf(
      MaterialAccessService,
    );
  });

  it('should return an operational health response when calling getHealth', () => {
    expect(controller.getHealth()).toMatchObject({
      status: 'ok',
      module: 'syncnotes',
    });
  });

  it('should document 202 accepted fields, operation status states, and errors in Swagger when generating OpenAPI spec', async () => {
    const app = moduleFixture.createNestApplication();
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Grupo 1 API')
      .setVersion('0.0.1')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    const importOp =
      document.paths['/api/v1/syncnotes/materials/import']?.post;
    const listOp = document.paths['/api/v1/syncnotes/materials']?.get;
    const detailOp =
      document.paths['/api/v1/syncnotes/materials/{materialId}']?.get;
    const retireOp =
      document.paths['/api/v1/syncnotes/materials/{materialId}']?.delete;
    const contentOp =
      document.paths['/api/v1/syncnotes/materials/{materialId}/content']?.get;
    const statusOp =
      document.paths['/api/v1/syncnotes/operations/{operationId}']?.get;
    const consultOp = document.paths['/api/v1/syncnotes/consultas']?.post;
    const consultRequestSchema = document.components?.schemas
      ?.ConsultationRequestDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;
    const consultResponseSchema = document.components?.schemas
      ?.ConsultationResponseDto as
      | {
          required?: string[];
          properties?: Record<string, { enum?: string[] }>;
        }
      | undefined;
    const consultCitationSchema = document.components?.schemas
      ?.ConsultationCitationDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;
    const importSchema = document.components?.schemas?.ImportMaterialDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;
    const acceptedSchema = document.components?.schemas
      ?.ImportMaterialAcceptedDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;
    const listResponseSchema = document.components?.schemas
      ?.ListMaterialsResponseDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;
    const listItemSchema = document.components?.schemas?.MaterialListItemDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;
    const detailResponseSchema = document.components?.schemas
      ?.MaterialDetailResponseDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;
    const contentResponseSchema = document.components?.schemas
      ?.MaterialContentResponseDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;
    const versionSummarySchema = document.components?.schemas
      ?.MaterialVersionSummaryDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;
    const contentBlockSchema = document.components?.schemas
      ?.MaterialContentBlockDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;
    const operationStatusSchema = document.components?.schemas
      ?.OperationStatusDto as
      | {
          required?: string[];
          properties?: Record<string, { enum?: string[] }>;
        }
      | undefined;
    const resultRefSchema = document.components?.schemas
      ?.OperationResultRefDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;
    const retireResponseSchema = document.components?.schemas
      ?.RetireMaterialResponseDto as
      | {
          required?: string[];
          properties?: Record<string, { enum?: string[] }>;
        }
      | undefined;
    const purgePolicySchema = document.components?.schemas
      ?.MaterialPurgePolicyDto as
      | {
          required?: string[];
          properties?: Record<string, { enum?: string[] }>;
        }
      | undefined;
    const affectedResourcesSchema = document.components?.schemas
      ?.MaterialRetirementAffectedResourcesDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;

    expect(detailOp).toBeDefined();
    expect(detailOp?.responses).toHaveProperty('200');
    expect(detailOp?.responses).toHaveProperty('401');
    expect(detailOp?.responses).toHaveProperty('403');
    expect(detailOp?.responses).toHaveProperty('404');
    expect(detailResponseSchema?.required).toEqual(
      expect.arrayContaining([
        'materialId',
        'ownerId',
        'ownerExternalId',
        'subjectId',
        'periodId',
        'title',
        'visibility',
        'status',
        'accessRole',
        'currentVersion',
        'availableVersions',
        'source',
        'sources',
        'url',
        'contentUrl',
        'createdAt',
        'updatedAt',
      ]),
    );

    expect(contentOp).toBeDefined();
    expect(contentOp?.responses).toHaveProperty('200');
    expect(contentOp?.responses).toHaveProperty('401');
    expect(contentOp?.responses).toHaveProperty('403');
    expect(contentOp?.responses).toHaveProperty('404');
    expect(contentOp?.responses).toHaveProperty('422');
    expect(
      (contentOp as Record<string, unknown> | undefined)?.['x-agent'],
    ).toMatchObject({ exposed: false });
    expect(document.paths['/api/v1/syncnotes/queries']).toBeUndefined();
    expect(document.paths['/api/v1/syncnotes/chat']).toBeUndefined();
    expect(contentResponseSchema?.required).toEqual(
      expect.arrayContaining([
        'materialId',
        'ownerId',
        'ownerExternalId',
        'subjectId',
        'periodId',
        'title',
        'visibility',
        'status',
        'accessRole',
        'url',
        'contentUrl',
        'version',
        'currentVersion',
        'availableVersions',
        'source',
        'sources',
        'blockCount',
        'blocks',
        'createdAt',
        'updatedAt',
      ]),
    );
    expect(versionSummarySchema?.required).toEqual(
      expect.arrayContaining([
        'versionId',
        'materialId',
        'versionNumber',
        'status',
        'checksum',
        'blockCount',
        'contentUrl',
        'createdAt',
      ]),
    );
    expect(contentBlockSchema?.required).toEqual(
      expect.arrayContaining([
        'blockId',
        'materialId',
        'versionId',
        'versionNumber',
        'ordinal',
        'blockType',
        'kind',
        'text',
        'language',
        'level',
        'locator',
        'sourceLocator',
        'sourceId',
        'documentId',
        'createdAt',
      ]),
    );

    expect(listOp).toBeDefined();
    expect(listOp?.responses).toHaveProperty('200');
    expect(listOp?.responses).toHaveProperty('401');
    expect(listOp?.responses).toHaveProperty('403');
    expect(listOp?.responses).toHaveProperty('422');
    const listQueryParamNames = (listOp?.parameters ?? [])
      .filter(
        (param): param is { name: string; in: string } =>
          typeof param === 'object' &&
          param !== null &&
          'in' in param &&
          param.in === 'query' &&
          'name' in param,
      )
      .map((param) => param.name);
    expect(listQueryParamNames).toEqual(
      expect.arrayContaining([
        'subjectId',
        'periodId',
        'format',
        'sourceType',
        'documentId',
        'search',
        'accessRole',
        'versionStatus',
        'sortBy',
        'sortOrder',
        'limit',
        'cursor',
        'ownerId',
      ]),
    );
    expect(listResponseSchema?.required).toEqual(
      expect.arrayContaining(['items', 'nextCursor', 'hasMore']),
    );
    expect(listItemSchema?.required).toEqual(
      expect.arrayContaining([
        'materialId',
        'ownerId',
        'ownerExternalId',
        'subjectId',
        'periodId',
        'title',
        'visibility',
        'status',
        'accessRole',
        'version',
        'versionStatus',
        'url',
        'source',
        'createdAt',
        'updatedAt',
      ]),
    );

    expect(importOp?.responses).toHaveProperty('202');
    expect(importOp?.responses).toHaveProperty('403');
    expect(importOp?.responses).toHaveProperty('413');
    expect(importOp?.responses).toHaveProperty('415');
    expect(importOp?.responses).toHaveProperty('422');
    expect(importSchema?.required).toEqual(
      expect.arrayContaining([
        'documentId',
        'ownerId',
        'subjectId',
        'periodId',
        'purpose',
        'fileName',
        'fileSize',
      ]),
    );
    expect(importSchema?.properties).toHaveProperty('fileName');
    expect(importSchema?.properties).toHaveProperty('fileSize');
    expect(importSchema?.properties).toHaveProperty('mediaType');
    expect(importSchema?.properties).toHaveProperty('extension');

    expect(acceptedSchema?.required).toEqual(
      expect.arrayContaining([
        'operationId',
        'status',
        'statusUrl',
        'materialId',
        'expiresAt',
      ]),
    );
    expect(acceptedSchema?.properties).toHaveProperty('statusUrl');
    expect(acceptedSchema?.properties).toHaveProperty('expiresAt');

    expect(statusOp?.responses).toHaveProperty('200');
    expect(statusOp?.responses).toHaveProperty('401');
    expect(statusOp?.responses).toHaveProperty('403');
    expect(statusOp?.responses).toHaveProperty('404');

    const status200 = statusOp?.responses?.['200'] as
      | {
          content?: {
            'application/json'?: {
              examples?: Record<string, unknown>;
            };
          };
        }
      | undefined;
    expect(
      Object.keys(status200?.content?.['application/json']?.examples ?? {}),
    ).toEqual(
      expect.arrayContaining(['queued', 'processing', 'succeeded', 'failed']),
    );

    expect(operationStatusSchema?.properties?.status?.enum).toEqual([
      'queued',
      'processing',
      'succeeded',
      'failed',
    ]);
    expect(operationStatusSchema?.required).toEqual(
      expect.arrayContaining([
        'operationId',
        'status',
        'statusUrl',
        'materialId',
        'createdAt',
        'updatedAt',
        'expiresAt',
        'resultRefs',
        'error',
      ]),
    );
    expect(resultRefSchema?.required).toEqual(
      expect.arrayContaining(['kind', 'resourceId', 'url']),
    );

    expect(consultOp).toBeDefined();
    expect(consultOp?.responses).toHaveProperty('200');
    expect(consultOp?.responses).toHaveProperty('401');
    expect(consultOp?.responses).toHaveProperty('403');
    expect(consultOp?.responses).toHaveProperty('404');
    expect(consultOp?.responses).toHaveProperty('422');
    expect(consultOp?.responses).toHaveProperty('503');
    expect(
      (consultOp as Record<string, unknown> | undefined)?.['x-agent'],
    ).toMatchObject({ exposed: true, alias: 'syncnotes_consultar_apuntes' });

    const consult200 = consultOp?.responses?.['200'] as
      | {
          content?: {
            'application/json'?: {
              examples?: Record<string, unknown>;
            };
          };
        }
      | undefined;
    expect(
      Object.keys(consult200?.content?.['application/json']?.examples ?? {}),
    ).toEqual(
      expect.arrayContaining([
        'answered',
        'partial_coverage',
        'insufficient_evidence',
      ]),
    );

    expect(consultRequestSchema?.required).toEqual(
      expect.arrayContaining(['question']),
    );
    expect(consultRequestSchema?.properties).toHaveProperty('question');
    expect(consultRequestSchema?.properties).toHaveProperty('subjectId');
    expect(consultRequestSchema?.properties).toHaveProperty('periodId');
    expect(consultRequestSchema?.properties).toHaveProperty('materialId');

    expect(consultResponseSchema?.properties?.answerStatus?.enum).toEqual([
      'answered',
      'insufficient_evidence',
    ]);
    expect(consultResponseSchema?.required).toEqual(
      expect.arrayContaining([
        'answerStatus',
        'answer',
        'citations',
        'limitations',
        'question',
        'appliedFilters',
      ]),
    );
    expect(consultCitationSchema?.required).toEqual(
      expect.arrayContaining([
        'materialId',
        'fragmentId',
        'blockId',
        'versionId',
        'versionNumber',
        'sourceVersion',
        'ownerId',
        'ownerExternalId',
        'authorId',
        'title',
        'locator',
        'sourceLocator',
        'url',
        'contentUrl',
        'excerpt',
      ]),
    );

    expect(retireOp).toBeDefined();
    expect(retireOp?.responses).toHaveProperty('200');
    expect(retireOp?.responses).toHaveProperty('401');
    expect(retireOp?.responses).toHaveProperty('403');
    expect(retireOp?.responses).toHaveProperty('404');
    expect(retireOp?.responses).toHaveProperty('409');
    expect(retireOp?.responses).toHaveProperty('422');
    expect(
      (retireOp as Record<string, unknown> | undefined)?.['x-agent'],
    ).toMatchObject({ exposed: true, alias: 'syncnotes_retirar_material' });
    expect(
      (retireOp as Record<string, unknown> | undefined)?.[
        'x-confirmation-policy'
      ],
    ).toBe('explicit');

    const retire200 = retireOp?.responses?.['200'] as
      | {
          content?: {
            'application/json'?: {
              examples?: Record<string, unknown>;
            };
          };
        }
      | undefined;
    expect(
      Object.keys(retire200?.content?.['application/json']?.examples ?? {}),
    ).toEqual(expect.arrayContaining(['retired', 'idempotentReplay']));

    expect(retireResponseSchema?.properties?.status?.enum).toEqual(['REVOKED']);
    expect(retireResponseSchema?.properties?.state?.enum).toEqual(['revoked']);
    expect(retireResponseSchema?.required).toEqual(
      expect.arrayContaining([
        'materialId',
        'ownerId',
        'ownerExternalId',
        'status',
        'state',
        'previousStatus',
        'version',
        'alreadyRevoked',
        'idempotentReplay',
        'confirmationId',
        'idempotencyKey',
        'retiredAt',
        'affectedResources',
        'purgePolicy',
      ]),
    );
    expect(purgePolicySchema?.properties?.mode?.enum).toEqual([
      'logical_retirement_only',
    ]);
    expect(purgePolicySchema?.properties?.status?.enum).toEqual([
      'not_performed_pending_custody_policy',
    ]);
    expect(purgePolicySchema?.required).toEqual(
      expect.arrayContaining([
        'mode',
        'status',
        'physicalPurgePerformed',
        'externalOriginalsDeleted',
        'retentionUntil',
        'summary',
      ]),
    );
    expect(affectedResourcesSchema?.required).toEqual(
      expect.arrayContaining([
        'versionsBlocked',
        'contentBlocksBlocked',
        'viewerPermissionsBlocked',
        'operationsBlocked',
        'externalSourceDocumentIds',
        'derivedProductsNote',
      ]),
    );

    // SN-18: verify OpenAPI operationId and x-agent exposure alignment
    const healthOp = document.paths['/api/v1/syncnotes']?.get;
    expect(importOp?.operationId).toBe('syncnotes_incorporar_material');
    expect(
      (importOp as Record<string, unknown> | undefined)?.['x-agent'],
    ).toMatchObject({ exposed: true, alias: 'syncnotes_incorporar_material' });
    expect(listOp?.operationId).toBe('syncnotes_listar_materiales');
    expect(
      (listOp as Record<string, unknown> | undefined)?.['x-agent'],
    ).toMatchObject({ exposed: true, alias: 'syncnotes_listar_materiales' });
    expect(detailOp?.operationId).toBe('syncnotes_consultar_material');
    expect(
      (detailOp as Record<string, unknown> | undefined)?.['x-agent'],
    ).toMatchObject({ exposed: true, alias: 'syncnotes_consultar_material' });
    expect(consultOp?.operationId).toBe('syncnotes_consultar_apuntes');
    expect(retireOp?.operationId).toBe('syncnotes_retirar_material');
    expect(statusOp?.operationId).toBe('syncnotes_consultar_operacion');
    expect(
      (statusOp as Record<string, unknown> | undefined)?.['x-agent'],
    ).toMatchObject({ exposed: false, alias: 'syncnotes_consultar_operacion' });
    expect(contentOp?.operationId).toBe('syncnotes_consultar_contenido');
    expect(
      (contentOp as Record<string, unknown> | undefined)?.['x-agent'],
    ).toMatchObject({ exposed: false, alias: 'syncnotes_consultar_contenido' });
    expect(
      (healthOp as Record<string, unknown> | undefined)?.['x-agent'],
    ).toMatchObject({ exposed: false });

    const statusQueryParams = (statusOp?.parameters ?? [])
      .filter((param) => 'in' in param && param.in === 'query')
      .map((param) => ('name' in param ? param.name : ''));
    expect(statusQueryParams).toEqual(['ownerId']);

    await app.close();
  });
});
