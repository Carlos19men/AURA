import { refCheckReader } from '../../dist/veritas/refcheck.js';
import { refCheckStamp } from '../../dist/shared/access.js';
import { boomerangReader } from '../../dist/chronostudy/boomerang-reader.js';
import { previewTutoring } from '../../dist/chronostudy/boomerang.js';
import { verifiedAudit } from '../../test/fixtures/refcheck.ts';
import { tutoringSlot } from './sample.js';

// Both transports return synthetic records. They have no remote origin or credentials.
export const boomerang = {
  forStudent(ownerId, scope) {
    const timeZone = 'America/Caracas';
    let booking;
    return {
      ownerId,
      scope,
      expiresAt: Date.now() + 60_000,
      signal: new AbortController().signal,
      async get(path) {
        const query = new URLSearchParams(path.split('?')[1]);
        const meta = { completeness: 'complete', missingFields: [], warnings: [] };
        if (path.startsWith('/api/v1/boomerang/disponibilidad?')) {
          const from = query.get('from'),
            to = query.get('to');
          const date = new Date(from).toLocaleDateString('en-CA', { timeZone });
          const { start, end } = tutoringSlot(date);
          booking = {
            exchangeId: 'example',
            state: 'confirmed',
            version: 1,
            sessions: [{ sessionId: 'tutorial', state: 'scheduled', timeZone, startAt: start, endAt: end }],
          };
          const basis = { source: 'google_calendar_freebusy', readAt: new Date().toISOString() };
          return Response.json({ data: { from, to, timeZone, minMinutes: 60, windows: [], basis }, meta });
        }
        if (!booking || !path.startsWith('/api/v1/boomerang/intercambios?'))
          return new Response(null, { status: 404 });
        const items = query.get('state') === 'confirmed' ? [booking] : [];
        return Response.json({ data: { items, page: { nextCursor: null } }, meta });
      },
    };
  },
};
export function tutoringPreview(ownerId, schedule) {
  const grant = boomerang.forStudent(ownerId, 'boomerang:read');
  return previewTutoring(ownerId, schedule, boomerangReader(grant, grant.get));
}

export function auditExample(ownerId, draftId, key, expiresAt) {
  const { header, page, item, operation } = verifiedAudit();
  const selection = { auditId: key, version: header.data.version };
  const expiry = new Date(expiresAt).toISOString();
  Object.assign(header.data, selection, { ownerId, expiresAt: expiry });
  operation.data.expiresAt = expiry;
  operation.data.resultRefs = [{ kind: 'audit', resourceId: key, url: '/api/v1/refcheck/auditorias/' + key }];
  const record = { doi: '10.5555/first', authors: ['Díaz, B.'], year: 2024, title: 'Memoria' };
  item.rawText = 'Díaz, B. (2024). Memoria. 10.5555/first';
  Object.assign(item.parsed, record);
  Object.assign(item.matchedRecord.record, record);
  item.matchedRecord.sourceRecordId = record.doi;
  const permission = {
    ...selection,
    ownerId,
    draftId,
    expiresAt,
    operationId: operation.data.operationId,
    scope: 'refcheck:read',
    purpose: 'veritas',
    signal: new AbortController().signal,
  };
  const reader = refCheckReader(
    async (owner, document, scope) =>
      owner === ownerId && document === draftId && scope === permission.scope ? permission : null,
    async (path) =>
      Response.json(
        path.includes('/operaciones/') ? operation : path.includes('/referencias?') ? page : header,
      ),
  );
  return { selection, stamp: refCheckStamp(selection), reader };
}
