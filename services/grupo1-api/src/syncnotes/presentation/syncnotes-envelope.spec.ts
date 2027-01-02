import { describe, expect, it, vi } from 'vitest';
import type { SyncnotesService } from '../application/syncnotes.service.js';
import { SyncnotesController } from './syncnotes.controller.js';
import {
  SyncnotesCompleteness,
  resolveSyncnotesRequestId,
  wrapSyncnotesEnvelope,
} from './syncnotes-envelope.js';

const MOCK_REQUEST_ID = 'req-aur90-01';
const MOCK_MATERIAL_ID = '00000000-0000-4000-8000-000000000001';
const MOCK_OPERATION_ID = '00000000-0000-4000-8000-000000000002';

function expectValidEnvelope(response: unknown, expectedData: unknown): void {
  expect(response).toEqual({
    data: expectedData,
    meta: {
      requestId: expect.any(String),
      generatedAt: expect.any(String),
      completeness: SyncnotesCompleteness.COMPLETE,
      warnings: [],
      missingFields: [],
    },
  });
}

describe('syncnotes-envelope', () => {
  it('should wrap payloads with meta envelope when given a request id header', () => {
    const payload = { ok: true };
    const result = wrapSyncnotesEnvelope(payload, MOCK_REQUEST_ID);

    expect(result.data).toEqual(payload);
    expect(result.meta.requestId).toBe(MOCK_REQUEST_ID);
    expect(result.meta.completeness).toBe(SyncnotesCompleteness.COMPLETE);
    expect(result.meta.warnings).toEqual([]);
    expect(result.meta.missingFields).toEqual([]);
    expect(Number.isNaN(Date.parse(result.meta.generatedAt))).toBe(false);
  });

  it('should generate a non-empty request id when header is absent', () => {
    expect(resolveSyncnotesRequestId(undefined).length).toBeGreaterThan(0);
  });

  it('should wrap all seven implemented controller operations in data and meta', async () => {
    const listData = { items: [], nextCursor: null, hasMore: false };
    const consultData = {
      answerStatus: 'answered',
      answer: 'Test',
      citations: [],
      limitations: [],
    };
    const importData = { operationId: MOCK_OPERATION_ID, status: 'queued' };
    const contentData = { materialId: MOCK_MATERIAL_ID, blockCount: 0, blocks: [] };
    const detailData = { materialId: MOCK_MATERIAL_ID, title: 'Notes', status: 'ACTIVE' };
    const retireData = { materialId: MOCK_MATERIAL_ID, status: 'REVOKED', version: 1 };
    const operationData = { operationId: MOCK_OPERATION_ID, status: 'succeeded' };

    const service = {
      listMaterials: vi.fn().mockResolvedValue(listData),
      consultNotes: vi.fn().mockResolvedValue(consultData),
      importMaterial: vi.fn().mockResolvedValue(importData),
      getMaterialContent: vi.fn().mockResolvedValue(contentData),
      getMaterialDetail: vi.fn().mockResolvedValue(detailData),
      retireMaterial: vi.fn().mockResolvedValue(retireData),
      getOperationStatus: vi.fn().mockResolvedValue(operationData),
    } as unknown as SyncnotesService;

    const controller = new SyncnotesController(service);

    expectValidEnvelope(
      await controller.listMaterials({}, undefined, undefined, undefined, undefined, MOCK_REQUEST_ID),
      listData,
    );
    expectValidEnvelope(
      await controller.consultNotes(
        { question: 'What is a limit?' } as never,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        MOCK_REQUEST_ID,
      ),
      consultData,
    );
    expectValidEnvelope(
      await controller.importMaterial(
        {} as never,
        'idem-1',
        undefined,
        MOCK_REQUEST_ID,
        undefined,
        undefined,
      ),
      importData,
    );
    expectValidEnvelope(
      await controller.getMaterialContent(
        MOCK_MATERIAL_ID,
        {} as never,
        undefined,
        undefined,
        undefined,
        undefined,
        MOCK_REQUEST_ID,
      ),
      contentData,
    );
    expectValidEnvelope(
      await controller.getMaterialDetail(
        MOCK_MATERIAL_ID,
        {} as never,
        undefined,
        undefined,
        undefined,
        undefined,
        MOCK_REQUEST_ID,
      ),
      detailData,
    );
    expectValidEnvelope(
      await controller.retireMaterial(
        MOCK_MATERIAL_ID,
        {} as never,
        undefined,
        'conf-1',
        'idem-2',
        undefined,
        undefined,
        undefined,
        MOCK_REQUEST_ID,
        undefined,
      ),
      retireData,
    );
    expectValidEnvelope(
      await controller.getOperationStatus(
        MOCK_OPERATION_ID,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        MOCK_REQUEST_ID,
      ),
      operationData,
    );
  });
});
