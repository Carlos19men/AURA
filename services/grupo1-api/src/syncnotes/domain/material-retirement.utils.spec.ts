import { UnprocessableEntityException } from '@nestjs/common';
import {
  MAX_RETIREMENT_CONFIRMATION_ID_LENGTH,
  MAX_RETIREMENT_IDEMPOTENCY_KEY_LENGTH,
  RETIREMENT_DERIVED_PRODUCTS_NOTE,
  RETIREMENT_PURGE_POLICY_SUMMARY,
  buildMaterialPurgePolicy,
  buildRetirementAffectedResources,
  resolveMaterialConcurrencyVersion,
  validateRetireMaterialInput,
} from './material-retirement.utils.js';
import {
  SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
} from '../presentation/dto/retire-material.dto.js';

describe('material-retirement.utils (SN-15)', () => {
  describe('validateRetireMaterialInput', () => {
    it('should return parsed input when expectedVersion, X-Confirmation-Id, confirm=true, and Idempotency-Key are valid', () => {
      const result = validateRetireMaterialInput({
        query: {
          expectedVersion: '3',
          confirm: 'true',
        },
        confirmationIdHeader: '  confirm-retire-001  ',
        idempotencyKeyHeader: '  idem-retire-001  ',
      });

      expect(result).toEqual({
        expectedVersion: 3,
        confirmationId: 'confirm-retire-001',
        idempotencyKey: 'idem-retire-001',
      });
    });

    it('should accept numeric expectedVersion when optional confirm and Idempotency-Key are omitted', () => {
      const result = validateRetireMaterialInput({
        query: { expectedVersion: 1 },
        confirmationIdHeader: 'confirm-xyz',
      });

      expect(result).toEqual({
        expectedVersion: 1,
        confirmationId: 'confirm-xyz',
        idempotencyKey: null,
      });
    });

    it('should reject with 422 CONFIRMATION_REQUIRED when X-Confirmation-Id is missing or blank', () => {
      for (const header of [undefined, '', '   ']) {
        try {
          validateRetireMaterialInput({
            query: { expectedVersion: 1 },
            confirmationIdHeader: header,
          });
          throw new Error('Expected exception');
        } catch (error) {
          expect(error).toBeInstanceOf(UnprocessableEntityException);
          expect((error as UnprocessableEntityException).getResponse()).toMatchObject(
            { code: 'CONFIRMATION_REQUIRED' },
          );
        }
      }
    });

    it('should reject with 422 CONFIRMATION_REQUIRED when confirm is false or non-true', () => {
      for (const confirm of [false, 'false', '0', 'no', ['true', 'true']]) {
        try {
          validateRetireMaterialInput({
            query: {
              expectedVersion: 1,
              confirm: confirm as unknown as boolean,
            },
            confirmationIdHeader: 'confirm-001',
          });
          throw new Error('Expected exception');
        } catch (error) {
          expect(error).toBeInstanceOf(UnprocessableEntityException);
          expect((error as UnprocessableEntityException).getResponse()).toMatchObject(
            { code: 'CONFIRMATION_REQUIRED' },
          );
        }
      }
    });

    it('should reject with 422 INVALID_CONFIRMATION_ID when X-Confirmation-Id is too long, array, or has control chars', () => {
      for (const header of [
        'a'.repeat(MAX_RETIREMENT_CONFIRMATION_ID_LENGTH + 1),
        'confirm\n001',
        ['confirm-1', 'confirm-2'],
      ]) {
        try {
          validateRetireMaterialInput({
            query: { expectedVersion: 1 },
            confirmationIdHeader: header,
          });
          throw new Error('Expected exception');
        } catch (error) {
          expect(error).toBeInstanceOf(UnprocessableEntityException);
          expect((error as UnprocessableEntityException).getResponse()).toMatchObject(
            { code: 'INVALID_CONFIRMATION_ID' },
          );
        }
      }
    });

    it('should reject with 422 EXPECTED_VERSION_REQUIRED when expectedVersion is missing', () => {
      for (const query of [undefined, {}, { expectedVersion: '' }]) {
        try {
          validateRetireMaterialInput({
            query: query as never,
            confirmationIdHeader: 'confirm-001',
          });
          throw new Error('Expected exception');
        } catch (error) {
          expect(error).toBeInstanceOf(UnprocessableEntityException);
          expect((error as UnprocessableEntityException).getResponse()).toMatchObject(
            { code: 'EXPECTED_VERSION_REQUIRED' },
          );
        }
      }
    });

    it('should reject with 422 INVALID_EXPECTED_VERSION when expectedVersion is not a positive integer', () => {
      for (const badVersion of [0, -1, 1.5, '0', '-2', '1.5', 'abc', ['1', '2']]) {
        try {
          validateRetireMaterialInput({
            query: { expectedVersion: badVersion as unknown as number },
            confirmationIdHeader: 'confirm-001',
          });
          throw new Error('Expected exception');
        } catch (error) {
          expect(error).toBeInstanceOf(UnprocessableEntityException);
          expect((error as UnprocessableEntityException).getResponse()).toMatchObject(
            { code: 'INVALID_EXPECTED_VERSION' },
          );
        }
      }
    });

    it('should reject with 422 INVALID_IDEMPOTENCY_KEY when Idempotency-Key is blank, too long, array, or has control chars', () => {
      for (const badKey of [
        '',
        '   ',
        'k'.repeat(MAX_RETIREMENT_IDEMPOTENCY_KEY_LENGTH + 1),
        'key\tbad',
        ['k1', 'k2'],
      ]) {
        try {
          validateRetireMaterialInput({
            query: { expectedVersion: 1 },
            confirmationIdHeader: 'confirm-001',
            idempotencyKeyHeader: badKey,
          });
          throw new Error('Expected exception');
        } catch (error) {
          expect(error).toBeInstanceOf(UnprocessableEntityException);
          expect((error as UnprocessableEntityException).getResponse()).toMatchObject(
            { code: 'INVALID_IDEMPOTENCY_KEY' },
          );
        }
      }
    });
  });

  describe('resolveMaterialConcurrencyVersion', () => {
    it('should return baseline version 1 when no MaterialVersion rows exist', () => {
      expect(resolveMaterialConcurrencyVersion([])).toBe(1);
    });

    it('should return the highest versionNumber when multiple versions exist', () => {
      expect(
        resolveMaterialConcurrencyVersion([
          { versionNumber: 1 },
          { versionNumber: 3 },
          { versionNumber: 2 },
        ]),
      ).toBe(3);
    });
  });

  describe('buildMaterialPurgePolicy', () => {
    it('should expose logical-retirement-only purge policy when retentionUntil is null', () => {
      const policy = buildMaterialPurgePolicy(null);
      expect(policy).toEqual({
        mode: SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
        status: SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
        physicalPurgePerformed: false,
        externalOriginalsDeleted: false,
        retentionUntil: null,
        summary: RETIREMENT_PURGE_POLICY_SUMMARY,
      });
    });

    it('should preserve retentionUntil ISO string without claiming physical purge when date is present', () => {
      const retentionDate = new Date('2027-01-01T00:00:00.000Z');
      const policy = buildMaterialPurgePolicy(retentionDate);
      expect(policy.retentionUntil).toBe('2027-01-01T00:00:00.000Z');
      expect(policy.physicalPurgePerformed).toBe(false);
      expect(policy.externalOriginalsDeleted).toBe(false);
      expect(policy.status).toBe('not_performed_pending_custody_policy');
    });
  });

  describe('buildRetirementAffectedResources', () => {
    it('should deduplicate non-empty references and clamp negative counts when building affected resources', () => {
      const affected = buildRetirementAffectedResources({
        versionsBlocked: 2,
        contentBlocksBlocked: 5,
        viewerPermissionsBlocked: 1,
        operationsBlocked: -1,
        sourceReferences: ['doc-001', null, '  doc-001 ', '', 'doc-002', undefined],
      });

      expect(affected).toEqual({
        versionsBlocked: 2,
        contentBlocksBlocked: 5,
        viewerPermissionsBlocked: 1,
        operationsBlocked: 0,
        externalSourceDocumentIds: ['doc-001', 'doc-002'],
        derivedProductsNote: RETIREMENT_DERIVED_PRODUCTS_NOTE,
      });
    });
  });
});
