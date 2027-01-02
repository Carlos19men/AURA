import { randomUUID } from 'node:crypto';
import { recordChange } from '../../events/outbox.js';
import type { Sql } from '../../operations/database.js';
import { ProblemException } from '../../shared/problem.js';
import type { AcademicCatalog } from '../academic-catalog.js';
import { type Profile, type Proposal, type Span, weekOf } from './candidates.js';
import type { Capacity, RoundOption } from './selection.js';
import { isWeekly, weeklyTime } from './weekly.js';

const day = 86_400_000;
export const marginMs = 2 * 3600_000;
export const conflict = () => new ProblemException('STATE_CONFLICT');
export type Input = {
  job_id: string; requested_at: Date; horizon_to: Date; response_deadline: Date;
  roster: {id: string; version: number}[];
};
export type Candidate = Profile & { owner: string };

export async function capture(db: Sql, jobId: string, note: string | null, now: Date,
  subjects: string[], catalog: AcademicCatalog) {
  // Check eligibility before the limit. Never serialize an owner or an authorization into the job.
  const active = await db.$queryRaw<{ id: string; version: number; role: string; offers: string[]; needs: string[] }[]>`
    SELECT p.participant_id AS id, p.version, p.role,
      ARRAY(SELECT o.subject_id FROM grupo2.profile_offers o WHERE o.participant_id=p.participant_id AND
        (cardinality(o.topic_ids)=0 OR EXISTS (SELECT 1 FROM grupo2.topics t WHERE t.id=ANY(o.topic_ids)
         AND t.subject_id=o.subject_id AND t.state='active'))) AS offers,
      ARRAY(SELECT n.subject_id FROM grupo2.profile_needs n WHERE n.participant_id=p.participant_id AND
        (cardinality(n.topic_ids)=0 OR EXISTS (SELECT 1 FROM grupo2.topics t WHERE t.id=ANY(n.topic_ids)
         AND t.subject_id=n.subject_id AND t.state='active'))) AS needs
    FROM grupo2.profiles p WHERE p.state='active'
    AND p.owner IN (SELECT jsonb_array_elements_text(${JSON.stringify(subjects)}::jsonb))
    ORDER BY p.participant_id`;
  const usable = (id: string) => catalog.hasSubject(id);
  const roster = active.filter(p => p.offers.some(usable) && (p.role === 'volunteer_tutor' || p.needs.some(usable)))
    .map(({ id, version }) => ({ id, version }));
  if (roster.length > 500) throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
  await db.$executeRaw`INSERT INTO grupo2.round_inputs(job_id, note, roster, requested_at, horizon_to, response_deadline)
    VALUES(${jobId},${note},${JSON.stringify(roster)}::jsonb,${now},${new Date(+now + 14 * day)},${new Date(+now + 2 * day)})`;
}

// Profile replacement increments the version. Re-check topic state separately because retirement does not.
export async function candidates(db: Sql, input: Input) {
  const rows = await db.$queryRaw<Candidate[]>`
    SELECT p.participant_id AS id, p.owner, p.version, p.role, p.modalities, p.campus_ids AS campuses,
      p.session_minutes AS minutes, p.max_exchanges_per_week AS maximum, p.queue_priority AS priority, b.reputation,
      coalesce((SELECT jsonb_agg(jsonb_build_object('subjectId',o.subject_id,'topicIds',o.topic_ids) ORDER BY o.position)
        FROM grupo2.profile_offers o WHERE o.participant_id=p.participant_id), '[]') AS offers,
      coalesce((SELECT jsonb_agg(jsonb_build_object('subjectId',n.subject_id,'topicIds',n.topic_ids,
        'neededBy',to_char(n.needed_by,'YYYY-MM-DD')) ORDER BY n.position)
        FROM grupo2.profile_needs n WHERE n.participant_id=p.participant_id), '[]') AS needs
    FROM grupo2.profiles p JOIN jsonb_to_recordset(${JSON.stringify(input.roster)}::jsonb) AS r(id text, version int)
      ON p.participant_id=r.id AND p.version=r.version
    LEFT JOIN grupo2.session_balances b ON b.participant_id=p.participant_id
    WHERE p.state='active' ORDER BY p.participant_id`;
  const ids = [...new Set(rows.flatMap(r => [...r.offers, ...r.needs].flatMap(e => e.topicIds)))];
  const topics = await db.$queryRaw<{id: string; subject_id: string}[]>`
    SELECT id, subject_id FROM grupo2.topics WHERE state='active'
    AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)) ORDER BY id FOR SHARE`;
  const active = new Map(topics.map(t => [t.id, t.subject_id]));
  for (const p of rows) {
    for (const key of ['offers', 'needs'] as const) {
      p[key] = p[key].filter(e => {
        if (!e.topicIds.length) return true;
        e.topicIds = e.topicIds.filter(id => active.get(id) === e.subjectId);
        return e.topicIds.length > 0;
      });
    }
  }
  return rows;
}

export async function bookings(db: Sql, input: Input, people: Profile[]) {
  const existing = await db.$queryRaw<{id: string; exchange: string; start_at: Date; end_at: Date}[]>`
    SELECT m.participant_id AS id, x.id AS exchange, s.start_at, s.end_at
    FROM grupo2.exchange_members m JOIN grupo2.exchanges x ON x.id=m.exchange_id
    JOIN grupo2.sessions s ON s.exchange_id=x.id AND m.participant_id IN (s.teacher_id,s.learner_id)
    WHERE m.participant_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(people.map(p => p.id))}::jsonb))
      AND x.state <> 'cancelled' AND s.state NOT IN ('cancelled','not_held')
      AND s.start_at >= ${new Date(+input.requested_at - 7 * day)} AND s.start_at < ${new Date(+input.horizon_to + 7 * day)}`;
  const roster = new Map<string, Capacity>();
  const busy = new Map<string, Span[]>();
  for (const person of people) {
    const occupied = existing.filter(row => row.id === person.id);
    busy.set(person.id, occupied.map(row => [+row.start_at, +row.end_at]));
    const remaining = new Map<string, number>();
    for (let t = +input.requested_at; t <= +input.horizon_to; t += day) {
      const week = weekOf(t);
      if (remaining.has(week)) continue;
      const used = new Set(occupied.filter(r => weekOf(+r.start_at) === week).map(r => r.exchange));
      remaining.set(week, Math.max(0, person.maximum - used.size));
    }
    roster.set(person.id, { remaining, queuePriority: person.priority });
  }
  return { roster, busy };
}

export function freeOfBookings(option: RoundOption, busy: Map<string, Span[]>) {
  return option.members.every(m => !busy.get(m.id)?.some(([a, b]) =>
    m.slots.some(([start, end]) => a < end && start < b)));
}

export async function persist(db: Sql, input: Input, started: Date, now: Date, owners: Map<string,string>,
  selected: (RoundOption & Proposal)[], stats: { eligibleParticipants: number; matchedParticipants: number;
    skippedCalendarUnavailable: number; solution: string }, schedule: number | null = null) {
  const weekly = isWeekly(input.job_id);
  const round = weekly ? input.job_id : randomUUID();
  const scheduledAt = weeklyTime(input.job_id, schedule) ?? input.requested_at;
  const totals = { ...stats, proposedExchanges: selected.length,
    cyclesOfTwo: selected.filter(x => x.kind === 'cycle' && x.members.length === 2).length,
    cyclesOfThree: selected.filter(x => x.kind === 'cycle' && x.members.length === 3).length,
    chains: selected.filter(x => x.kind === 'chain').length };
  await db.$executeRaw`INSERT INTO grupo2.rounds(id,state,version,scheduled_at,started_at,completed_at,
    horizon_from,horizon_to,response_deadline,stats) VALUES(${round},'completed',${weekly ? 2 : 1},${scheduledAt},${started},${now},
    ${input.requested_at},${input.horizon_to},${input.response_deadline},${JSON.stringify(totals)}::jsonb)`;
  for (const proposal of selected) {
    const id = randomUUID();
    await db.$executeRaw`INSERT INTO grupo2.exchanges(id,round_id,kind,state,response_deadline,version,created,updated)
      VALUES(${id},${round},${proposal.kind},'proposed',${input.response_deadline},1,${now},${now})`;
    const members = proposal.members.map(m => m.id);
    await db.$executeRaw`INSERT INTO grupo2.exchange_members(exchange_id,participant_id)
      SELECT ${id}, jsonb_array_elements_text(${JSON.stringify(members)}::jsonb)`;
    // A new proposal uses up the priority. Publication already holds the lock on these profiles.
    await db.$executeRaw`UPDATE grupo2.profiles SET queue_priority=false
      WHERE participant_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(members)}::jsonb))`;
    for (const s of proposal.sessions) {
      await db.$executeRaw`INSERT INTO grupo2.sessions(id,exchange_id,teacher_id,learner_id,subject_id,topic_ids,
        start_at,end_at,modality,campus_id,state) VALUES(${randomUUID()},${id},${s.teacherId},${s.learnerId},${s.subjectId},
        ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(s.topicIds)}::jsonb)),${new Date(s.start)},${new Date(s.end)},
        ${s.modality},${s.campusId},'proposed')`;
    }
    await recordChange(db, { kind: 'exchange', state: 'proposed', resourceId: id, version: 1,
      roundId: round, occurredAt: now, responseDeadline: input.response_deadline, correlationId: input.job_id },
      members.map(member => owners.get(member)!));
  }
  await db.$executeRaw`DELETE FROM grupo2.round_inputs WHERE job_id=${input.job_id}`;
  return round;
}
