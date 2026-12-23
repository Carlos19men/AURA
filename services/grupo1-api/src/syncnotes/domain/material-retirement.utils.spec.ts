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
    it('accepts valid expectedVersion, X-Confirmation-Id, confirm=true, and Idempotency-Key', () => {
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

    it('accepts numeric expectedVersion without optional confirm or Idempotency-Key', () => {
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

    it('rejects missing or blank X-Confirmation-Id with 422 CONFIRMATION_REQUIRED', () => {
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

    it('rejects explicit confirm=false or non-true confirm even when X-Confirmation-Id is present', () => {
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

    it('rejects overly long, array, or control-character X-Confirmation-Id with 422 INVALID_CONFIRMATION_ID', () => {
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

    it('rejects missing expectedVersion with 422 EXPECTED_VERSION_REQUIRED', () => {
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

    it('rejects non-positive, fractional, non-numeric, or array expectedVersion with 422 INVALID_EXPECTED_VERSION', () => {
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

    it('rejects blank, overly long, control-char, or array Idempotency-Key with 422 INVALID_IDEMPOTENCY_KEY', () => {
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
    it('returns baseline version 1 when no MaterialVersion rows exist', () => {
      expect(resolveMaterialConcurrencyVersion([])).toBe(1);
    });

    it('returns the highest versionNumber across versions', () => {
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
    it('exposes logical-retirement-only purge policy without promising physical purge', () => {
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

    it('preserves existing retentionUntil ISO string when present without claiming physical purge', () => {
      const retentionDate = new Date('2027-01-01T00:00:00.000Z');
      const policy = buildMaterialPurgePolicy(retentionDate);
      expect(policy.retentionUntil).toBe('2027-01-01T00:00:00.000Z');
      expect(policy.physicalPurgePerformed).toBe(false);
      expect(policy.externalOriginalsDeleted).toBe(false);
      expect(policy.status).toBe('not_performed_pending_custody_policy');
    });
  });

  describe('buildRetirementAffectedResources', () => {
    it('deduplicates non-empty external source document references and clamps negative counts', () => {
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
