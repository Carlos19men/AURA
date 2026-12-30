import { describe, expect, it, vi } from 'vitest';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { G1CallerContext, G1CatalogErrorCode, G1OperationId } from '../g1-catalog.constants.js';
import type { G1HttpAdapter } from '../infrastructure/g1-http.adapter.js';
import { G1CatalogError } from './g1-operation.types.js';
import {
  validateSyncnotesConsultNotesOutput,
  validateSyncnotesGetMaterialContentOutput,
  validateSyncnotesGetMaterialOutput,
  validateSyncnotesGetOperationOutput,
  validateSyncnotesImportMaterialOutput,
  validateSyncnotesListMaterialsOutput,
  validateSyncnotesRetireMaterialOutput,
} from './g1-validators.js';

const VALID_META = {
  requestId: 'req-aur90-01',
  generatedAt: '2026-12-30T00:00:00.000Z',
  completeness: 'complete',
  warnings: [],
  missingFields: [],
};

const TEST_USER = {
  userId: 'user-1',
  email: 'student@est.ucab.edu.ve',
  displayName: 'Student',
  role: ChatUserRole.USER,
  sessionId: 'sess-1',
  expiresAt: new Date('2027-01-01T00:00:00.000Z'),
};

function wrap<T>(data: T) {
  return { data, meta: VALID_META };
}

describe('SyncNotes { data, meta } contract validation (AUR-90)', () => {
  it('should accept valid envelopes and unwrap data for all seven operations', () => {
    const importData = {
      operationId: 'op-1',
      status: 'queued',
      statusUrl: '/api/v1/syncnotes/operaciones/op-1',
      materialId: 'mat-1',
    };
    const listData = { items: [], hasMore: false, nextCursor: null };
    const detailData = {
      materialId: 'mat-1',
      subjectId: 'INF-101',
      title: 'Notes',
      status: 'ACTIVE',
    };
    const retireData = { materialId: 'mat-1', status: 'REVOKED', state: 'revoked', version: 1 };
    const consultData = {
      answerStatus: 'answered',
      answer: 'Derivative measures instantaneous rate of change.',
      citations: [],
      limitations: [],
    };
    const operationData = {
      operationId: 'op-1',
      status: 'succeeded',
      statusUrl: '/api/v1/syncnotes/operaciones/op-1',
    };
    const contentData = { materialId: 'mat-1', blocks: [], blockCount: 0 };

    expect(validateSyncnotesImportMaterialOutput(wrap(importData))).toEqual({
      ok: true,
      value: importData,
    });
    expect(validateSyncnotesListMaterialsOutput(wrap(listData))).toEqual({
      ok: true,
      value: listData,
    });
    expect(validateSyncnotesGetMaterialOutput(wrap(detailData))).toEqual({
      ok: true,
      value: detailData,
    });
    expect(validateSyncnotesRetireMaterialOutput(wrap(retireData))).toEqual({
      ok: true,
      value: retireData,
    });
    expect(validateSyncnotesConsultNotesOutput(wrap(consultData))).toEqual({
      ok: true,
      value: consultData,
    });
    expect(validateSyncnotesGetOperationOutput(wrap(operationData))).toEqual({
      ok: true,
      value: operationData,
    });
    expect(validateSyncnotesGetMaterialContentOutput(wrap(contentData))).toEqual({
      ok: true,
      value: contentData,
    });
  });

  it('should reject flat responses without data and meta envelope', () => {
    expect(validateSyncnotesListMaterialsOutput({ items: [], hasMore: false, nextCursor: null }).ok).toBe(
      false,
    );
    expect(
      validateSyncnotesConsultNotesOutput({
        answerStatus: 'answered',
        answer: 'Test',
        citations: [],
        limitations: [],
      }).ok,
    ).toBe(false);
    expect(
      validateSyncnotesGetOperationOutput({
        operationId: 'op-1',
        status: 'succeeded',
        statusUrl: '/api/v1/syncnotes/operaciones/op-1',
      }).ok,
    ).toBe(false);
  });

  it('should reject responses with invalid meta completeness', () => {
    const result = validateSyncnotesListMaterialsOutput({
      data: { items: [], hasMore: false, nextCursor: null },
      meta: { ...VALID_META, completeness: 'unknown' },
    });
    expect(result.ok).toBe(false);
  });

  it('should throw G1_INVALID_OUTPUT in G1CatalogExecutorService when upstream returns a flat SyncNotes body', async () => {
    const httpAdapter = {
      send: vi.fn().mockResolvedValue({
        status: 200,
        resolvedPath: '/api/v1/syncnotes/materials',
        body: { items: [], hasMore: false, nextCursor: null },
        durationMs: 12,
      }),
    } as unknown as G1HttpAdapter;

    const executor = new G1CatalogExecutorService(httpAdapter);

    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
        callerContext: G1CallerContext.AGENT,
        user: TEST_USER,
        input: { query: { limit: 10 } },
      }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof G1CatalogError && error.code === G1CatalogErrorCode.G1_INVALID_OUTPUT,
    );
  });
});
