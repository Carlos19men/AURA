import { createHmac } from 'node:crypto';
import { fingerprint } from '../../shared/fingerprint.js';
import { ProblemException } from '../../shared/problem.js';
import { fold, type BibRecord } from '../analysis/parse.js';

export type Upsert = {
  expectedVersion: number;
  kind: 'thesis' | 'book' | 'other';
  record: BibRecord;
  callNumber: string | null;
  state: 'active' | 'retired';
  provenance: { kind: 'manual_entry' | 'library_export'; documentId: string | null; note: string | null };
  validationScope: 'project_review' | 'institutional_document';
};

export type Row = Pick<Upsert, 'state' | 'kind' | 'record' | 'provenance'> & {
  id: string; reviewed_at: Date; version: number; call_number: string | null;
};

export function present(row: Row) {
  return { recordId: row.id, kind: row.kind, record: row.record, callNumber: row.call_number,
    state: row.state, version: row.version, provenance: row.provenance, validationScope: 'project_review',
    reviewedAt: row.reviewed_at.toISOString() };
}

export function invalid(): never {
  throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
}

// This is the reviewed record fingerprint. The original file checksum stays with the preview.
export function prepare(id: string, input: Upsert) {
  const { record, provenance } = input;
  const { note, documentId } = provenance;
  const title = fold(record.title ?? '');
  const authors = fold(record.authors.join(' '));
  if (input.validationScope !== 'project_review' || !title || !note?.trim() || !id.trim() ||
      record.authors.some(a => !a.trim()) || (input.callNumber !== null && !input.callNumber.trim()) ||
      (documentId !== null && !documentId.trim()) || (provenance.kind === 'library_export' && !documentId) ||
      !Number.isSafeInteger(input.expectedVersion)) invalid();
  const match = /^https:\/\/sib\.ucab\.edu\.ve\/cgi-bin\/koha\/opac-detail\.pl\?biblionumber=([1-9]\d*)$/.exec(note);
  const remote = match?.[1] ?? null;
  if (remote) {
    if (id !== 'sib-' + remote || !Number.isSafeInteger(Number(remote))) invalid();
  } else if (/^sib-\d+$/i.test(id) || /sib\.ucab\.edu\.ve/i.test(note)) invalid();
  const url = remote ? note : null;
  const origin = remote ? 'sib.ucab.edu.ve' : provenance.kind;
  const digest = fingerprint({ record, kind: input.kind, callNumber: input.callNumber, provenance });
  return { title, authors, remote, origin, url, digest };
}

// Tokens generate candidates only. The analyzer still scores complete bibliographic records.
export function keys(record: BibRecord): string[] {
  const tokens = new Set(fold(record.title ?? '').split(' ').filter(Boolean));
  if (record.doi) tokens.add('doi:' + record.doi.toLowerCase().trim());
  if (record.isbn) tokens.add('isbn:' + record.isbn.toUpperCase().replace(/[ -]/g, ''));
  return [...tokens];
}

export function filters(query: Record<string, unknown>) {
  const q = fold(typeof query.q === 'string' ? query.q : '');
  if (Array.from(q).length < 2) invalid();
  return { q, kind: query.kind ?? null, year: query.year ?? null, limit: Number(query.limit ?? 20) };
}

// The catalog has no physical delete. Sum(version) changes on every committed write.
export function pagination(secret: string, filter: ReturnType<typeof filters>, revision: string, cursor: unknown) {
  const encode = (offset: number) => {
    const signature = createHmac('sha256', secret)
      .update(JSON.stringify(['refcheck.catalog.v1', filter, revision, offset])).digest('base64url');
    return Buffer.from(String(offset) + '.' + signature).toString('base64url');
  };
  if (cursor === undefined) return { offset: 0, encode };
  if (typeof cursor !== 'string' || cursor.length > 100) invalid();
  const offset = Number(Buffer.from(cursor, 'base64url').toString().split('.')[0]);
  if (!Number.isSafeInteger(offset) || offset < 1 || cursor !== encode(offset)) invalid();
  return { offset, encode };
}
