import { Inject, Injectable } from '@nestjs/common';
import { type Sql, unavailable } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import { ProblemException } from '../../shared/problem.js';
import type { RecordHit, Snapshot } from '../analysis/catalog.js';
import { parse } from '../analysis/parse.js';
import type { Entry } from '../intake/analyzer.js';
import { filters, keys, pagination, prepare, present, type Row, type Upsert } from './records.js';

type Index = {
  state: 'not_configured' | 'unavailable' | 'available';
  basis: 'manual_load' | null; dataAsOf: string | null; recordCount: number | null;
};
const empty = (state: 'not_configured' | 'unavailable'): Index =>
  ({ state, basis: null, dataAsOf: null, recordCount: null });

export function coverage(index: Index) {
  if (index.state === 'not_configured') return 'Catálogo local sin configurar. No se puede descartar la existencia de la obra.';
  if (index.state === 'unavailable') return 'Catálogo local temporalmente no disponible. La consulta queda pendiente.';
  return 'Carga manual parcial del proyecto. Las actualizaciones del SIB requieren revisión y pueden estar pendientes.';
}

async function metadata(db: Sql) {
  // Share a stable revision across metadata + result rows in READ COMMITTED.
  await db.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock_shared(hashtextextended('grupo2.local_records',0))`;
  const [row] = await db.$queryRaw<{ stamp: Date | null; revision: string; active: number }[]>`
    SELECT max(reviewed_at) AS stamp, coalesce(sum(version),0)::text AS revision,
      count(*) FILTER (WHERE state='active')::int AS active FROM grupo2.local_records`;
  if (!row) return unavailable();
  const index: Index = row.stamp
    ? { state: 'available', basis: 'manual_load', dataAsOf: row.stamp.toISOString(), recordCount: row.active }
    : empty('not_configured');
  return { index, revision: row.revision };
}

async function candidates(db: Sql, entries: Entry[]) {
  const tokens = [...new Set(entries.flatMap(entry => keys(parse(entry.rawText))))];
  const hits = await db.$queryRaw<RecordHit[]>`
    SELECT id, record, source_url AS url FROM grupo2.local_records
    WHERE state='active' AND match_keys && ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(tokens)}::jsonb))
    ORDER BY id COLLATE "C"`;
  const lookup = new Map<string, RecordHit[]>();
  for (const hit of hits) {
    for (const key of keys(hit.record)) {
      const list = lookup.get(key) ?? [];
      list.push(hit);
      lookup.set(key, list);
    }
  }
  return { find: (record: RecordHit['record']) => [...new Set(keys(record).flatMap(key => lookup.get(key) ?? []))] };
}

@Injectable()
export class LocalIndex {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async read<T>(run: (db: Sql, index: Index, revision: string) => Promise<T>, fallback: (index: Index) => T) {
    if (!this.config.databaseUrl) return fallback(empty('not_configured'));
    try {
      return await this.jobs.transaction(async db => {
        const { index, revision } = await metadata(db);
        return run(db, index, revision);
      });
    } catch (error) {
      if (error instanceof ProblemException && error.code === 'DEPENDENCY_UNAVAILABLE') return fallback(empty('unavailable'));
      throw error;
    }
  }

  status() {
    return this.read(async (_, index) => index, index => index);
  }

  snapshot(entries: Entry[]): Promise<Snapshot> {
    const absent = (index: Index): Snapshot =>
      ({ search: null, dataAsOf: null, missing: index.state === 'not_configured' ? 'not_configured' : 'unavailable' });
    return this.read<Snapshot>(async (db, index) => {
      if (index.state !== 'available') return absent(index);
      return { search: await candidates(db, entries), dataAsOf: index.dataAsOf, missing: null };
    }, absent);
  }

  search(query: Record<string, unknown>) {
    const filter = filters(query);
    const { q, kind, year, limit } = filter;
    type Page = { items: ReturnType<typeof present>[]; page: { nextCursor: string | null }; index: Index };
    const noIndex = (index: Index): Page => ({ items: [], page: { nextCursor: null }, index });
    return this.read<Page>(async (db, index, revision) => {
      const { offset, encode } = pagination(this.config.token.secret, filter, revision, query.cursor);
      if (index.state !== 'available') return noIndex(index);
      const rows = await db.$queryRaw<Row[]>`
        SELECT id,kind,record,call_number,state,version,provenance,reviewed_at FROM grupo2.local_records
        WHERE state='active' AND (${kind}::text IS NULL OR kind=${kind}::text)
          AND (${year}::int IS NULL OR (record->>'year')::int=${year}::int)
          AND (strpos(title_search,${q}) > 0 OR strpos(authors_search,${q}) > 0)
        ORDER BY CASE WHEN title_search=${q} THEN 0 WHEN authors_search=${q} THEN 1
          WHEN strpos(title_search,${q})=1 THEN 2 WHEN strpos(authors_search,${q})=1 THEN 3
          WHEN strpos(title_search,${q})>0 THEN 4 ELSE 5 END, id COLLATE "C"
        LIMIT ${limit + 1} OFFSET ${offset}`;
      const nextCursor = rows.length > limit ? encode(offset + limit) : null;
      return { items: rows.slice(0, limit).map(present), page: { nextCursor }, index };
    }, noIndex);
  }

  async save(db: Sql, id: string, input: Upsert, reviewer: string) {
    const { title, authors, remote, origin, url, digest } = prepare(id, input);
    const { expectedVersion, kind, record, callNumber, state, provenance } = input;
    // Individual admin edits only. Serialize first insert and version checks as well as updates.
    await db.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(hashtextextended('grupo2.local_records',0))`;
    const [previous] = await db.$queryRaw<{ version: number }[]>`SELECT version FROM grupo2.local_records WHERE id=${id}`;
    if ((previous?.version ?? 0) !== expectedVersion) throw new ProblemException('VERSION_OR_IDEMPOTENCY_CONFLICT');
    const [row] = await db.$queryRaw<Row[]>`
      INSERT INTO grupo2.local_records(id,version,kind,record,call_number,state,provenance,reviewer,reviewed_at,
        source_origin,remote_id,source_url,record_fingerprint,title_search,authors_search,match_keys)
      VALUES(${id},${expectedVersion + 1},${kind},${JSON.stringify(record)}::jsonb,${callNumber},${state},
        ${JSON.stringify(provenance)}::jsonb,${reviewer},${this.clock()},${origin},${remote},${url},${digest},${title},${authors},
        ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(keys(record))}::jsonb)))
      ON CONFLICT(id) DO UPDATE SET version=excluded.version, kind=excluded.kind, record=excluded.record,
        call_number=excluded.call_number, state=excluded.state, provenance=excluded.provenance,
        reviewer=excluded.reviewer, reviewed_at=excluded.reviewed_at, source_origin=excluded.source_origin,
        remote_id=excluded.remote_id, source_url=excluded.source_url, record_fingerprint=excluded.record_fingerprint,
        title_search=excluded.title_search, authors_search=excluded.authors_search, match_keys=excluded.match_keys
      RETURNING id,kind,record,call_number,state,version,provenance,reviewed_at`;
    if (!row) return unavailable();
    return present(row);
  }
}
