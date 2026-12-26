import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  DEFAULT_LIST_MATERIALS_LIMIT,
  MAX_LIST_MATERIALS_LIMIT,
  MIN_LIST_MATERIALS_LIMIT,
} from '../presentation/dto/list-materials.dto.js';
import {
  buildMaterialCursorWhereClause,
  buildMaterialFilterWhereClauses,
  buildMaterialOrderBy,
  computeMaterialListFilterHash,
  decodeMaterialListCursor,
  encodeMaterialListCursor,
  validateListMaterialsQuery,
  verifyMaterialListCursorBinding,
} from './material-list.utils.js';

describe('material-list.utils (SN-11)', () => {
  describe('validateListMaterialsQuery', () => {
    it('should use default limit=20 and createdAt desc ordering when query is empty', () => {
      const validated = validateListMaterialsQuery({});

      expect(validated).toEqual({
        subjectId: undefined,
        periodId: undefined,
        format: undefined,
        sourceType: undefined,
        documentId: undefined,
        search: undefined,
        accessRole: undefined,
        versionStatus: undefined,
        sortBy: 'createdAt',
        sortOrder: 'desc',
        limit: DEFAULT_LIST_MATERIALS_LIMIT,
        cursor: undefined,
      });
    });

    it('should accept boundary limits 1 and 100 when passed as numbers or numeric strings', () => {
      expect(
        validateListMaterialsQuery({ limit: MIN_LIST_MATERIALS_LIMIT }).limit,
      ).toBe(1);
      expect(validateListMaterialsQuery({ limit: '1' }).limit).toBe(1);
      expect(
        validateListMaterialsQuery({ limit: MAX_LIST_MATERIALS_LIMIT }).limit,
      ).toBe(100);
      expect(validateListMaterialsQuery({ limit: '100' }).limit).toBe(100);
    });

    it.each([0, -1, 101, 1.5, '0', '-5', '101', '1.5', 'abc', '', '  ', NaN])(
      'should reject with 422 INVALID_LIMIT when limit is %p',
      (invalidLimit) => {
        expect(() =>
          validateListMaterialsQuery({
            limit: invalidLimit as unknown as number,
          }),
        ).toThrow(UnprocessableEntityException);

        try {
          validateListMaterialsQuery({
            limit: invalidLimit as unknown as number,
          });
        } catch (error) {
          expect(error).toBeInstanceOf(UnprocessableEntityException);
          expect((error as UnprocessableEntityException).getResponse()).toMatchObject({
            code: 'INVALID_LIMIT',
          });
        }
      },
    );

    it('should normalize combinable filters and sort parameters when query values are valid', () => {
      const validated = validateListMaterialsQuery({
        subjectId: '  subject-calculo-1  ',
        periodId: ' period-2026-1 ',
        format: 'PDF',
        sourceType: 'external_reference',
        documentId: ' doc-001 ',
        search: ' Límites ',
        accessRole: 'VIEWER',
        versionStatus: 'READY',
        sortBy: 'title',
        sortOrder: 'ASC',
        limit: '15',
      });

      expect(validated).toEqual({
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        format: 'pdf',
        sourceType: 'EXTERNAL_REFERENCE',
        documentId: 'doc-001',
        search: 'Límites',
        accessRole: 'viewer',
        versionStatus: 'ready',
        sortBy: 'title',
        sortOrder: 'asc',
        limit: 15,
        cursor: undefined,
      });
    });

    it('should reject with 422 INVALID_FILTER when filters are empty, overly long, arrays, or unknown enums', () => {
      expect(() => validateListMaterialsQuery({ subjectId: '   ' })).toThrow(
        UnprocessableEntityException,
      );
      expect(() =>
        validateListMaterialsQuery({ subjectId: 'a'.repeat(129) }),
      ).toThrow(UnprocessableEntityException);
      expect(() =>
        validateListMaterialsQuery({
          subjectId: ['s1', 's2'] as unknown as string,
        }),
      ).toThrow(UnprocessableEntityException);
      expect(() => validateListMaterialsQuery({ format: 'docx' })).toThrow(
        UnprocessableEntityException,
      );
      expect(() => validateListMaterialsQuery({ sourceType: 'FTP' })).toThrow(
        UnprocessableEntityException,
      );
      expect(() => validateListMaterialsQuery({ accessRole: 'admin' })).toThrow(
        UnprocessableEntityException,
      );
      expect(() =>
        validateListMaterialsQuery({ versionStatus: 'revoked' }),
      ).toThrow(UnprocessableEntityException);
      expect(() => validateListMaterialsQuery({ sortBy: 'ownerId' })).toThrow(
        UnprocessableEntityException,
      );
      expect(() => validateListMaterialsQuery({ sortOrder: 'random' })).toThrow(
        UnprocessableEntityException,
      );
    });
  });

  describe('opaque cursor encoding, tampering, and binding', () => {
    const actorA = randomUUID();
    const actorB = randomUUID();
    const lastId = randomUUID();

    it('should produce an opaque token without leaking actorId, lastId, or title when encoding cursor', () => {
      const query = validateListMaterialsQuery({
        subjectId: 'subject-calculo-1',
        sortBy: 'title',
        sortOrder: 'asc',
      });
      const filterHash = computeMaterialListFilterHash(query);

      const cursor = encodeMaterialListCursor({
        v: 1,
        actorId: actorA,
        filterHash,
        sortBy: 'title',
        sortOrder: 'asc',
        lastId,
        lastSortValue: 'Confidencial Apuntes Secretos',
      });

      const rawDecoded = Buffer.from(cursor, 'base64url').toString('utf8');
      expect(cursor).not.toContain(actorA);
      expect(cursor).not.toContain(lastId);
      expect(rawDecoded).not.toContain(actorA);
      expect(rawDecoded).not.toContain(lastId);
      expect(rawDecoded).not.toContain('Confidencial');

      const decoded = decodeMaterialListCursor(cursor);
      expect(decoded).toEqual({
        v: 1,
        actorId: actorA,
        filterHash,
        sortBy: 'title',
        sortOrder: 'asc',
        lastId,
        lastSortValue: 'Confidencial Apuntes Secretos',
      });
    });

    it('should reject with 422 INVALID_CURSOR when cursor is tampered, truncated, forged, or signed with wrong secret', () => {
      const query = validateListMaterialsQuery({});
      const filterHash = computeMaterialListFilterHash(query);

      const validCursor = encodeMaterialListCursor({
        v: 1,
        actorId: actorA,
        filterHash,
        sortBy: 'createdAt',
        sortOrder: 'desc',
        lastId,
        lastSortValue: '2026-12-12T10:00:00.000Z',
      });

      // Flip a character in the middle of the cursor
      const mid = Math.floor(validCursor.length / 2);
      const flippedChar = validCursor[mid] === 'A' ? 'B' : 'A';
      const tampered =
        validCursor.slice(0, mid) + flippedChar + validCursor.slice(mid + 1);

      const forgedJson = Buffer.from(
        JSON.stringify({
          v: 1,
          actorId: actorA,
          filterHash,
          sortBy: 'createdAt',
          sortOrder: 'desc',
          lastId,
          lastSortValue: '2026-12-12T10:00:00.000Z',
        }),
        'utf8',
      ).toString('base64url');

      for (const badCursor of [
        '',
        '   ',
        'not-a-valid-cursor',
        validCursor.slice(0, 12),
        tampered,
        `${validCursor}extra`,
        forgedJson,
      ]) {
        expect(() => decodeMaterialListCursor(badCursor)).toThrow(
          UnprocessableEntityException,
        );
      }

      expect(() =>
        decodeMaterialListCursor(validCursor, 'different-secret-key'),
      ).toThrow(UnprocessableEntityException);
    });

    it('should reject with 403 CURSOR_ACTOR_MISMATCH or 422 CURSOR_STATE_MISMATCH when actor, filter, or sort order changes', () => {
      const query = validateListMaterialsQuery({
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
      });
      const filterHash = computeMaterialListFilterHash(query);
      const payload = {
        v: 1 as const,
        actorId: actorA,
        filterHash,
        sortBy: query.sortBy,
        sortOrder: query.sortOrder,
        lastId,
        lastSortValue: '2026-12-12T10:00:00.000Z',
      };

      expect(() =>
        verifyMaterialListCursorBinding(payload, {
          actorId: actorA,
          filterHash,
          sortBy: query.sortBy,
          sortOrder: query.sortOrder,
        }),
      ).not.toThrow();

      expect(() =>
        verifyMaterialListCursorBinding(payload, {
          actorId: actorB,
          filterHash,
          sortBy: query.sortBy,
          sortOrder: query.sortOrder,
        }),
      ).toThrow(ForbiddenException);

      const changedFilterQuery = validateListMaterialsQuery({
        subjectId: 'subject-fisica-1',
        periodId: 'period-2026-1',
      });
      expect(() =>
        verifyMaterialListCursorBinding(payload, {
          actorId: actorA,
          filterHash: computeMaterialListFilterHash(changedFilterQuery),
          sortBy: changedFilterQuery.sortBy,
          sortOrder: changedFilterQuery.sortOrder,
        }),
      ).toThrow(UnprocessableEntityException);

      const changedSortQuery = validateListMaterialsQuery({
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        sortOrder: 'asc',
      });
      expect(() =>
        verifyMaterialListCursorBinding(payload, {
          actorId: actorA,
          filterHash: computeMaterialListFilterHash(changedSortQuery),
          sortBy: changedSortQuery.sortBy,
          sortOrder: changedSortQuery.sortOrder,
        }),
      ).toThrow(UnprocessableEntityException);
    });
  });

  describe('Prisma clause builders', () => {
    it('should build stable orderBy with deterministic id tie-breaker when sorting by field', () => {
      expect(buildMaterialOrderBy('createdAt', 'desc')).toEqual([
        { createdAt: 'desc' },
        { id: 'desc' },
      ]);
      expect(buildMaterialOrderBy('updatedAt', 'asc')).toEqual([
        { updatedAt: 'asc' },
        { id: 'asc' },
      ]);
      expect(buildMaterialOrderBy('title', 'asc')).toEqual([
        { title: 'asc' },
        { id: 'asc' },
      ]);
    });

    it('should build keyset cursor and combinable filter clauses when constructing Prisma where', () => {
      const actorId = randomUUID();
      const lastId = randomUUID();
      const query = validateListMaterialsQuery({
        subjectId: 'sub-1',
        periodId: 'per-1',
        format: 'pdf',
        search: 'algebra',
        accessRole: 'owner',
      });

      const filters = buildMaterialFilterWhereClauses(query, actorId);
      expect(filters).toHaveLength(5);

      const cursorWhere = buildMaterialCursorWhereClause({
        v: 1,
        actorId,
        filterHash: computeMaterialListFilterHash(query),
        sortBy: 'createdAt',
        sortOrder: 'desc',
        lastId,
        lastSortValue: '2026-12-12T10:00:00.000Z',
      });
      expect(cursorWhere).toEqual({
        OR: [
          { createdAt: { lt: new Date('2026-12-12T10:00:00.000Z') } },
          {
            AND: [
              { createdAt: new Date('2026-12-12T10:00:00.000Z') },
              { id: { lt: lastId } },
            ],
          },
        ],
      });
    });
  });
});
