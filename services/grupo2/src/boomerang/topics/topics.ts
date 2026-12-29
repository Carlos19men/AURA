import { Inject, Injectable } from '@nestjs/common';
import { unavailable } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { containsUnstorable } from '../../shared/contract-validator.js';
import { decodeCursor, encodeCursor } from '../../shared/cursor.js';
import { PartialResult } from '../../shared/envelope.js';
import type { Call } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';
import { WriteExecutor } from '../../shared/write-executor.js';
import { ACADEMIC_CATALOG, type AcademicCatalog } from '../academic-catalog.js';

interface TopicUpsert {
  expectedVersion: number;
  subjectId: string;
  name: string;
  state: 'active' | 'retired';
}

interface TopicRow {
  id: string;
  subject_id: string;
  name: string;
  name_key: string;
  state: 'active' | 'retired';
  version: number;
  reviewed_at: Date;
}

const SUBJECT_UNCHECKED = 'El catálogo común de asignaturas no está disponible. No se comprobó que la asignatura exista.';

const invalid = (path: string, message: string) => new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', { errors: [{ path, message }] });

/** Sorts names the way a reader expects, without case or accents. It never contains a line break. */
const sortKey = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/gu, ' ').trim();

const present = (row: TopicRow) => ({
  topicId: row.id,
  subjectId: row.subject_id,
  name: row.name,
  state: row.state,
  version: row.version,
  reviewedAt: row.reviewed_at.toISOString(),
});

@Injectable()
export class Topics {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(WriteExecutor) private readonly writes: WriteExecutor,
    @Inject(ACADEMIC_CATALOG) private readonly catalog: AcademicCatalog | null,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(call: Call) {
    const { subjectId, state = 'active', cursor } = call.input.query;
    const limit = Number(call.input.query.limit);
    if (this.catalog && !this.catalog.hasSubject(String(subjectId))) throw invalid('/subjectId', 'is not in the catalog');
    const listing = [call.operationId, subjectId, state];
    let key: string | null = null;
    let id: string | null = null;
    if (typeof cursor === 'string') {
      const position = decodeCursor(listing, cursor);
      const separator = position.indexOf('\n');
      if (separator < 0 || containsUnstorable(position)) throw invalid('/cursor', 'no corresponde a este listado');
      key = position.slice(0, separator);
      id = position.slice(separator + 1);
    }
    const rows = await this.jobs.transaction((db) => db.$queryRaw<TopicRow[]>`
      SELECT id, subject_id, name, name_key, state, version, reviewed_at FROM grupo2.topics
      WHERE subject_id=${subjectId} AND state=${state} AND (${id}::text IS NULL OR (name_key, id) > (${key}::text, ${id}::text))
      ORDER BY name_key, id LIMIT ${limit + 1}`);
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const result = { items: page.map(present), page: { nextCursor: rows.length > limit && last ? encodeCursor(listing, `${last.name_key}\n${last.id}`) : null } };
    return this.catalog ? result : new PartialResult(result, [SUBJECT_UNCHECKED]);
  }

  save(call: Call) {
    const { topicId } = call.input.path;
    if (!topicId) throw new ProblemException('RESOURCE_NOT_FOUND');
    const { expectedVersion, subjectId, name, state } = call.input.body as TopicUpsert;
    return this.writes.execute(call, {
      apply: async ({ db }) => {
        if (!db || !this.catalog) return unavailable();
        if (!name.trim()) throw invalid('/name', 'must not be blank');
        if (!this.catalog.hasSubject(subjectId)) throw invalid('/subjectId', 'is not in the catalog');
        const [previous] = await db.$queryRaw<{ version: number; subjectId: string }[]>`
          SELECT version, subject_id AS "subjectId" FROM grupo2.topics WHERE id=${topicId} FOR UPDATE`;
        if ((previous?.version ?? 0) !== expectedVersion) throw new ProblemException('VERSION_OR_IDEMPOTENCY_CONFLICT');
        // Offers that hold this topic would end up under another subject.
        if (previous && previous.subjectId !== subjectId) throw invalid('/subjectId', 'cannot change; retire this topic and create another');
        const [saved] = await db.$queryRaw<TopicRow[]>`
          INSERT INTO grupo2.topics(id,subject_id,name,name_key,state,version,reviewer,reviewed_at)
          VALUES(${topicId},${subjectId},${name},${sortKey(name)},${state},1,${call.actor.subject},${this.clock()})
          ON CONFLICT(id) DO UPDATE SET name=excluded.name, name_key=excluded.name_key, state=excluded.state,
            version=topics.version+1, reviewer=excluded.reviewer, reviewed_at=excluded.reviewed_at
          WHERE topics.version=${expectedVersion}::int
          RETURNING id, subject_id, name, name_key, state, version, reviewed_at`;
        // Another first save won.
        if (!saved) throw new ProblemException('VERSION_OR_IDEMPOTENCY_CONFLICT');
        return present(saved);
      },
      // The guard already checked the administrator, and a topic has no private owner.
      authorizeReplay: () => Promise.resolve(),
    });
  }
}
