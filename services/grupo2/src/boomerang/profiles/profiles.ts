import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Sql, unavailable } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { Call } from '../../shared/http.js';
import { type FieldError, ProblemException } from '../../shared/problem.js';
import { WriteExecutor } from '../../shared/write-executor.js';
import { ACADEMIC_CATALOG, type AcademicCatalog } from '../academic-catalog.js';
import { CALENDAR_CONNECTIONS, type CalendarConnection, type CalendarConnections } from '../calendar.js';
import { weekOf } from '../rounds/candidates.js';
import { type Candidate, eligibilityOf } from './eligibility.js';

interface Entry {
  subjectId: string;
  topicIds: string[];
}

interface Offer extends Entry {
  evidence: { kind: 'none' | 'declared_grade' | 'declared_tutor_experience'; declaredGrade: number | null; note: string | null; verified: false };
}

interface Need extends Entry {
  neededBy: string | null;
}

interface ProfileUpdate extends Pick<Candidate, 'state' | 'role'> {
  expectedVersion: number;
  preferences: { modalities: ('in_person' | 'online')[]; campusIds: string[]; sessionMinutes: 45 | 60; maxExchangesPerWeek: number };
  offers: Offer[];
  needs: Need[];
}

interface ProfileRow extends Omit<ProfileUpdate, 'expectedVersion'> {
  participantId: string;
  version: number;
  queuePriority: boolean;
  updated: Date;
  activeTopicIds: string[];
  exchangesThisWeek: number;
}

const conflict = () => new ProblemException('VERSION_OR_IDEMPOTENCY_CONFLICT');
const missing = () => new ProblemException('RESOURCE_NOT_FOUND');

/** Checks what the published schema only describes in words, and the shared catalog. */
function inputErrors({ role, preferences, offers, needs }: ProfileUpdate, catalog: AcademicCatalog): FieldError[] {
  const errors: FieldError[] = [];
  if (role === 'volunteer_tutor' && needs.length > 0) errors.push({ path: '/needs', message: 'must be empty for a volunteer tutor' });
  if (!preferences.modalities.includes('in_person') && preferences.campusIds.length > 0) {
    errors.push({ path: '/preferences/campusIds', message: 'must be empty without the in_person modality' });
  }
  for (const [i, id] of preferences.campusIds.entries()) {
    if (!catalog.hasCampus(id)) errors.push({ path: `/preferences/campusIds/${i}`, message: 'is not in the catalog' });
  }
  for (const [list, entries] of Object.entries({ offers, needs })) {
    for (const [i, { subjectId }] of entries.entries()) {
      if (!catalog.hasSubject(subjectId)) errors.push({ path: `/${list}/${i}/subjectId`, message: 'is not in the catalog' });
    }
  }
  for (const [i, { neededBy }] of needs.entries()) {
    // The date format admits the year 0000, which PostgreSQL does not.
    if (neededBy?.startsWith('0000')) errors.push({ path: `/needs/${i}/neededBy`, message: 'must be a real date' });
  }
  return errors;
}

@Injectable()
export class Profiles {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(WriteExecutor) private readonly writes: WriteExecutor,
    @Inject(ACADEMIC_CATALOG) private readonly catalog: AcademicCatalog | null,
    @Inject(CALENDAR_CONNECTIONS) private readonly calendars: CalendarConnections,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async read(owner: string) {
    const calendar = await this.calendars.of(owner);
    const row = await this.jobs.transaction((db) => this.load(db, owner));
    if (!row) throw missing();
    return this.present(row, calendar);
  }

  // Pausing rounds does not revoke the owner's permission to read their own availability.
  // Keep offers, grades, needs, participant IDs and queue priority out of the calendar adapter.
  async forAvailability(owner: string, signal: AbortSignal) {
    type Projection = Pick<ProfileRow, 'state'> & Pick<ProfileUpdate['preferences'], 'modalities' | 'campusIds' | 'sessionMinutes'>;
    const [row] = await this.jobs.transaction((db) => db.$queryRaw<Projection[]>`
      SELECT state, modalities, campus_ids AS "campusIds", session_minutes AS "sessionMinutes"
      FROM grupo2.profiles WHERE owner=${owner}`);
    signal.throwIfAborted();
    if (!row) return null;
    const { state, modalities, campusIds, sessionMinutes } = row;
    return { state, preferences: { modalities, campusIds, sessionMinutes }, calendar: await this.calendars.of(owner) };
  }

  async save(call: Call) {
    const owner = call.actor.subject;
    // Outside the transaction, because a real adapter can be slow.
    const calendar = await this.calendars.of(owner);
    return this.writes.execute<ReturnType<Profiles['present']>>(call, {
      apply: async ({ db }) => {
        if (!db || !this.catalog) return unavailable();
        const input = call.input.body as ProfileUpdate;
        const errors = inputErrors(input, this.catalog);
        const previous = await this.load(db, owner);
        if ((previous?.version ?? 0) !== input.expectedVersion) throw conflict();
        errors.push(...(await this.topicErrors(db, input, previous)));
        if (errors.length > 0) throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', { errors });
        await this.replace(db, owner, input, previous?.participantId ?? null);
        const saved = await this.load(db, owner);
        if (!saved) throw new Error('The profile was not saved');
        return this.present(saved, calendar);
      },
      authorizeReplay: async ({ db }) => {
        if (!db) return unavailable();
        if (!(await this.load(db, owner))) throw missing();
      },
    });
  }

  private async load(db: Sql, owner: string): Promise<ProfileRow | null> {
    // As in round planning, charge each exchange once per participant and Caracas week.
    const monday = new Date(`${weekOf(+this.clock())}T00:00:00-04:00`);
    const nextMonday = new Date(+monday + 7 * 86_400_000);
    // One statement takes one snapshot, so the lists always belong to the returned version.
    const [row] = await db.$queryRaw<ProfileRow[]>`
      SELECT p.participant_id AS "participantId", p.version, p.state, p.role, p.queue_priority AS "queuePriority", p.updated,
        jsonb_build_object('modalities', p.modalities, 'campusIds', p.campus_ids, 'sessionMinutes', p.session_minutes,
          'maxExchangesPerWeek', p.max_exchanges_per_week) AS preferences,
        coalesce((SELECT jsonb_agg(jsonb_build_object('subjectId', o.subject_id, 'topicIds', o.topic_ids, 'evidence',
            jsonb_build_object('kind', o.evidence_kind, 'declaredGrade', o.declared_grade, 'note', o.note, 'verified', false)) ORDER BY o.position)
          FROM grupo2.profile_offers o WHERE o.participant_id=p.participant_id), '[]') AS offers,
        coalesce((SELECT jsonb_agg(jsonb_build_object('subjectId', n.subject_id, 'topicIds', n.topic_ids,
            'neededBy', to_char(n.needed_by, 'YYYY-MM-DD')) ORDER BY n.position)
          FROM grupo2.profile_needs n WHERE n.participant_id=p.participant_id), '[]') AS needs,
        coalesce((SELECT jsonb_agg(t.id) FROM grupo2.topics t WHERE t.state='active' AND t.id IN (
            SELECT unnest(o.topic_ids) FROM grupo2.profile_offers o WHERE o.participant_id=p.participant_id
            UNION SELECT unnest(n.topic_ids) FROM grupo2.profile_needs n WHERE n.participant_id=p.participant_id)), '[]') AS "activeTopicIds",
        (SELECT count(DISTINCT x.id)::int FROM grupo2.exchange_members m
          JOIN grupo2.exchanges x ON x.id=m.exchange_id
          JOIN grupo2.sessions s ON s.exchange_id=x.id AND m.participant_id IN (s.teacher_id,s.learner_id)
          WHERE m.participant_id=p.participant_id AND x.state<>'cancelled' AND s.state NOT IN ('cancelled','not_held')
            AND s.start_at>=${monday} AND s.start_at<${nextMonday}) AS "exchangesThisWeek"
      FROM grupo2.profiles p WHERE p.owner=${owner}`;
    return row ?? null;
  }

  private async topicErrors(db: Sql, { offers, needs }: ProfileUpdate, previous: ProfileRow | null) {
    const ids = [...new Set([...offers, ...needs].flatMap((entry) => entry.topicIds))];
    if (ids.length === 0) return [];
    // The shared lock keeps an administrator from retiring one of them before this commit.
    const rows = await db.$queryRaw<{ id: string; subjectId: string; state: string }[]>`
      SELECT id, subject_id AS "subjectId", state FROM grupo2.topics
      WHERE id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)) ORDER BY id FOR SHARE`;
    const topics = new Map(rows.map((row) => [row.id, row]));
    // Keep retired topics only in the original list and at most as often as before.
    const errors: FieldError[] = [];
    for (const list of ['offers', 'needs'] as const) {
      const entries = list === 'offers' ? offers : needs;
      const kept = new Map<string, number>();
      for (const entry of previous?.[list] ?? []) {
        for (const id of entry.topicIds) kept.set(id, (kept.get(id) ?? 0) + 1);
      }
      for (const [i, entry] of entries.entries()) {
        for (const [j, id] of entry.topicIds.entries()) {
          const topic = topics.get(id);
          const path = `/${list}/${i}/topicIds/${j}`;
          if (topic?.subjectId !== entry.subjectId) errors.push({ path, message: 'is not a topic of this subject' });
          else if (topic.state !== 'active') {
            const available = kept.get(id) ?? 0;
            if (!available) errors.push({ path, message: 'is retired' });
            else kept.set(id, available - 1);
          }
        }
      }
    }
    return errors;
  }

  private async replace(db: Sql, owner: string, input: ProfileUpdate, existingId: string | null) {
    const { expectedVersion, state, role, preferences, offers, needs } = input;
    const { modalities, campusIds, sessionMinutes, maxExchangesPerWeek } = preferences;
    const now = this.clock();
    const participantId = existingId ?? randomUUID();
    const changed = existingId === null
      ? await db.$executeRaw`
        INSERT INTO grupo2.profiles(owner,participant_id,version,state,role,modalities,campus_ids,session_minutes,max_exchanges_per_week,created,updated)
        VALUES(${owner},${participantId},1,${state},${role},${modalities}::text[],${campusIds}::text[],${sessionMinutes}::int,${maxExchangesPerWeek}::int,${now},${now})
        ON CONFLICT(owner) DO NOTHING`
      : await db.$executeRaw`
        UPDATE grupo2.profiles SET version=version+1, state=${state}, role=${role}, modalities=${modalities}::text[], campus_ids=${campusIds}::text[],
          session_minutes=${sessionMinutes}::int, max_exchanges_per_week=${maxExchangesPerWeek}::int, updated=${now}
        WHERE owner=${owner} AND version=${expectedVersion}::int`;
    // A concurrent change committed after the version was read.
    if (changed !== 1) throw conflict();

    await db.$executeRaw`DELETE FROM grupo2.profile_offers WHERE participant_id=${participantId}`;
    await db.$executeRaw`DELETE FROM grupo2.profile_needs WHERE participant_id=${participantId}`;
    await db.$executeRaw`
      INSERT INTO grupo2.profile_offers(participant_id,position,subject_id,topic_ids,evidence_kind,declared_grade,note)
      SELECT ${participantId}, position, entry->>'subjectId', ARRAY(SELECT jsonb_array_elements_text(entry->'topicIds')),
        entry->'evidence'->>'kind', (entry->'evidence'->>'declaredGrade')::double precision, entry->'evidence'->>'note'
      FROM jsonb_array_elements(${JSON.stringify(offers)}::jsonb) WITH ORDINALITY AS list(entry, position)`;
    await db.$executeRaw`
      INSERT INTO grupo2.profile_needs(participant_id,position,subject_id,topic_ids,needed_by)
      SELECT ${participantId}, position, entry->>'subjectId', ARRAY(SELECT jsonb_array_elements_text(entry->'topicIds')), (entry->>'neededBy')::date
      FROM jsonb_array_elements(${JSON.stringify(needs)}::jsonb) WITH ORDINALITY AS list(entry, position)`;
  }

  private present(row: ProfileRow, calendar: CalendarConnection) {
    const { catalog } = this;
    if (!catalog) return unavailable();
    const { participantId, version, state, role, preferences, offers, needs, queuePriority } = row;
    const active = new Set(row.activeTopicIds);
    // No topics means the whole subject. Otherwise one active topic is enough.
    const isUsable = ({ subjectId, topicIds }: Entry) => catalog.hasSubject(subjectId) && (topicIds.length === 0 || topicIds.some((id) => active.has(id)));
    const eligibility = eligibilityOf({
      state,
      role,
      calendarConnected: calendar.state === 'connected',
      usableOffers: offers.filter(isUsable).length,
      usableNeeds: needs.filter(isUsable).length,
      exchangesThisWeek: row.exchangesThisWeek,
      maxExchangesPerWeek: preferences.maxExchangesPerWeek,
    });
    return { participantId, version, state, role, preferences, offers, needs, calendar, eligibility, queuePriority, updatedAt: row.updated.toISOString() };
  }
}
