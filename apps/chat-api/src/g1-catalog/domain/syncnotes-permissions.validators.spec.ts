import { describe, expect, it } from 'vitest';
import {
  validateSyncnotesGetMaterialContentOutput,
  validateSyncnotesGetMaterialOutput,
  validateSyncnotesListMaterialsOutput,
} from './g1-validators.js';
import {
  validateSyncnotesGrantPermissionInput,
  validateSyncnotesGrantPermissionOutput,
  validateSyncnotesListPermissionsInput,
  validateSyncnotesListPermissionsOutput,
  validateSyncnotesRevokePermissionInput,
  validateSyncnotesRevokePermissionOutput,
} from './syncnotes-permissions.validators.js';

const META = {
  requestId: 'req-1',
  generatedAt: '2026-01-01T00:00:00.000Z',
  completeness: 'complete',
  warnings: [],
  missingFields: [],
};

describe('syncnotes permissions and contributorName validators', () => {
  it('should accept contributorName and ownedByMe in list, detail, and content outputs', () => {
    const listResult = validateSyncnotesListMaterialsOutput({
      data: {
        items: [
          {
            materialId: 'mat-1',
            contributorName: 'Ana Perez',
            ownedByMe: false,
          },
        ],
        hasMore: false,
        nextCursor: null,
      },
      meta: META,
    });
    expect(listResult.ok).toBe(true);

    const detailResult = validateSyncnotesGetMaterialOutput({
      data: {
        materialId: 'mat-1',
        subjectId: 'subj-1',
        title: 'Algebra Notes',
        status: 'ACTIVE',
        contributorName: 'Ana Perez',
        ownedByMe: false,
      },
      meta: META,
    });
    expect(detailResult.ok).toBe(true);

    const contentResult = validateSyncnotesGetMaterialContentOutput({
      data: {
        materialId: 'mat-1',
        blocks: [],
        blockCount: 0,
        contributorName: null,
        ownedByMe: true,
      },
      meta: META,
    });
    expect(contentResult.ok).toBe(true);
  });

  it('should reject invalid contributorName or ownedByMe types in material outputs', () => {
    const listResult = validateSyncnotesListMaterialsOutput({
      data: {
        items: [{ materialId: 'mat-1', contributorName: 123, ownedByMe: 'yes' }],
        hasMore: false,
        nextCursor: null,
      },
      meta: META,
    });
    expect(listResult.ok).toBe(false);
  });

  it('should validate grant, list, and revoke permission inputs and outputs', () => {
    expect(
      validateSyncnotesListPermissionsInput({ pathParams: { materialId: 'mat-1' } }).ok,
    ).toBe(true);
    expect(
      validateSyncnotesListPermissionsOutput({ data: { items: [] }, meta: META }).ok,
    ).toBe(true);

    expect(
      validateSyncnotesGrantPermissionInput({
        pathParams: { materialId: 'mat-1', granteeId: 'user-2' },
        body: { ownerName: 'Owner', granteeName: 'Peer' },
      }).ok,
    ).toBe(true);
    expect(
      validateSyncnotesGrantPermissionOutput({
        data: {
          granteeId: 'user-2',
          granteeName: 'Peer',
          grantedAt: '2026-01-01T00:00:00.000Z',
        },
        meta: META,
      }).ok,
    ).toBe(true);

    expect(
      validateSyncnotesRevokePermissionInput({
        pathParams: { materialId: 'mat-1', granteeId: 'user-2' },
      }).ok,
    ).toBe(true);
    expect(
      validateSyncnotesRevokePermissionOutput({ data: { revoked: true }, meta: META }).ok,
    ).toBe(true);
  });
});
