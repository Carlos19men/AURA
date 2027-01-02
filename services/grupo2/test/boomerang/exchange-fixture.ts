import { randomUUID } from 'node:crypto';
import type { TestingModuleBuilder } from '@nestjs/testing';
import { vi } from 'vitest';
import { FREE_BUSY, type ReadFreeBusy } from '../../src/boomerang/availability/adapters.js';
import { ExchangeWorker } from '../../src/boomerang/scheduling/worker.js';
import { SessionWorker } from '../../src/boomerang/sessions/worker.js';
import { Jobs } from '../../src/operations/jobs.js';
import { CONFIRMATIONS, type LocalConfirmations } from '../../src/shared/confirmations.js';
import { fingerprint } from '../../src/shared/fingerprint.js';
import { type OperationId, policyOf } from '../../src/shared/operations.js';
import { contractError, NOW, signToken, startApp } from '../http/harness.js';

export const hour = 3600_000;
export const at = (hours: number) => new Date(+NOW + hours * hour);
/** Answers are due in 48 hours. The first session of every exchange starts at hour 72. */
export const DEADLINE = at(48);
type Answer = 'pending' | 'accepted';
interface Shape { state?: string; answers?: Answer[]; starts?: number[]; online?: boolean }
export interface View {
  state: string; version: number; cancelReason: string | null; myResponse: string; pendingResponses: number; requeuedWithPriority: boolean;
  sessions: { sessionId: string; startAt: string; state: string; meetingUrl: string | null; location: unknown }[];
}

/** Nobody has other plans unless a test says so. */
const free: ReadFreeBusy = () => Promise.resolve({ busy: [], readAt: NOW.toISOString() });

/** An application whose exchange worker only moves when a test calls `tick`. */
export async function startExchanges(configure = (_builder: TestingModuleBuilder) => {}) {
  const url = process.env.G2_TEST_DATABASE_URL;
  if (!url || !new URL(url).pathname.endsWith('_test') || new URL(url).searchParams.get('schema') !== 'grupo2') {
    throw new Error('Use a disposable _test database with schema=grupo2');
  }
  const closure = vi.spyOn(SessionWorker.prototype, 'onApplicationBootstrap').mockReturnValue();
  const loop = vi.spyOn(ExchangeWorker.prototype, 'onApplicationBootstrap').mockReturnValue();
  const started = await startApp({ env: { GRUPO2_MODE: 'local', DATABASE_URL: url }, doubles: false, limited: false, configure: builder => {
    builder.overrideProvider(FREE_BUSY).useValue(free);
    configure(builder);
  } });
  loop.mockRestore();
  closure.mockRestore();
  const { app, clock, send } = started;
  const jobs: Jobs = app.get(Jobs);
  const worker: ExchangeWorker = app.get(ExchangeWorker);
  const bearer = (operation: OperationId, sub: string) => 'Bearer ' + signToken(
    { aud: policyOf(operation).service, scope: policyOf(operation).permission, role: 'USER', sub }, { now: clock.now });
  const run = 'bm05-' + randomUUID();
  const round = run + '-round';
  await jobs.transaction(db => db.$executeRaw`INSERT INTO grupo2.rounds(id,state,version,scheduled_at,started_at,completed_at,
    horizon_from,horizon_to,response_deadline) VALUES(${round},'completed',1,${NOW},${NOW},${NOW},${NOW},${at(336)},${DEADLINE})`);

  /** A cycle of two or three new people: each one teaches the next. */
  async function exchange({ state = 'proposed', answers = ['pending', 'pending', 'pending'], starts = [72, 73, 74], online = true }: Shape = {}) {
    const id = randomUUID();
    const people = answers.map((_, i) => `${run}-${id}-${i}`);
    await jobs.transaction(async db => {
      const working = state === 'confirmed' ? NOW : null;
      await db.$executeRaw`INSERT INTO grupo2.exchanges(id,round_id,kind,state,response_deadline,version,created,updated,confirmed_at,next_attempt_at)
        VALUES(${id},${round},'cycle',${state},${DEADLINE},1,${NOW},${NOW},${state === 'proposed' ? null : NOW},${working})`;
      for (const [i, person] of people.entries()) {
        await db.$executeRaw`INSERT INTO grupo2.profiles(owner,participant_id,version,state,role,modalities,campus_ids,
          session_minutes,max_exchanges_per_week,created,updated)
          VALUES(${person + '-private'},${person},1,'active','exchange',ARRAY['online'],ARRAY[]::text[],60,1,${NOW},${NOW})`;
        await db.$executeRaw`INSERT INTO grupo2.exchange_members(exchange_id,participant_id,response) VALUES(${id},${person},${answers[i]})`;
      }
      for (const [i, teacher] of people.entries()) {
        await db.$executeRaw`INSERT INTO grupo2.sessions(id,exchange_id,teacher_id,learner_id,subject_id,topic_ids,start_at,end_at,
          modality,campus_id,state,event_id,event_state) VALUES(${id + '-' + i},${id},${teacher},${people[(i + 1) % people.length]},'subject-example-01',ARRAY[]::text[],
          ${at(starts[i]!)},${at(starts[i]! + 1)},${online ? 'online' : 'in_person'},${online ? null : 'campus-example-01'},
          ${state === 'scheduled' ? 'scheduled' : 'proposed'},${state === 'scheduled' ? id + '-event-' + i : null},${state === 'scheduled' ? 'created' : null})`;
      }
    });
    const path = '/api/v1/boomerang/intercambios/' + id;
    const read = async (who = 0) => {
      const operation = 'boomerang_consultar_intercambio';
      const reply = await send('GET', path, { authorization: bearer(operation, people[who] + '-private') });
      const error = contractError(operation, reply.status, reply.body);
      if (error) throw new Error(error);
      return reply.body.data as View;
    };
    const write = (action: 'respuesta' | 'cancelacion') => async (who: number | string, body: object, headers: Record<string, string> = {}) => {
      const operation = action === 'respuesta' ? 'boomerang_responder_intercambio' : 'boomerang_cancelar_intercambio';
      const subject = typeof who === 'string' ? who : people[who] + '-private';
      const confirmation = randomUUID();
      app.get<LocalConfirmations>(CONFIRMATIONS).grant(confirmation, { subject, operationId: operation,
        inputFingerprint: fingerprint({ path: { exchangeId: id }, query: {}, body }), expiresAt: new Date(+clock.now + 60_000) });
      const reply = await send('POST', `${path}/${action}`, {
        authorization: bearer(operation, subject),
        'idempotency-key': randomUUID(), 'x-confirmation-id': confirmation, ...headers,
      }, body);
      const error = contractError(operation, reply.status, reply.body);
      if (error) throw new Error(error);
      return { status: reply.status, code: reply.body.code, data: reply.body.data as View };
    };
    /** One line per notice, in version order. */
    const notices = async () => (await jobs.transaction(db => db.$queryRaw<{ version: number; recipient: string; data: { state: string; cancelReason: string | null } }[]>`
      SELECT resource_version AS version, recipient, payload->'data' AS data FROM grupo2.outbox
      WHERE resource_id=${id} ORDER BY resource_version, recipient`))
      .map(n => `${n.version} ${n.data.cancelReason ?? n.data.state} ${people.indexOf(n.recipient.replace('-private', ''))}`);
    const priority = async () => (await jobs.transaction(db => db.$queryRaw<{ id: string }[]>`
      SELECT participant_id AS id FROM grupo2.profiles WHERE queue_priority AND starts_with(participant_id,${run + '-' + id})`))
      .map(p => people.indexOf(p.id)).sort((a, b) => a - b);
    const stored = async () => (await jobs.transaction(db => db.$queryRaw<Record<string, unknown>[]>`
      SELECT * FROM grupo2.exchanges WHERE id=${id}`))[0]!;
    const events = async () => jobs.transaction(db => db.$queryRaw<{ id: string; state: string | null }[]>`
      SELECT s.event_id AS id, s.event_state AS state FROM grupo2.sessions s WHERE s.exchange_id=${id} ORDER BY s.id`);
    return { id, people, read, events, respond: write('respuesta'), cancel: write('cancelacion'), notices, priority, stored };
  }

  async function close() {
    try {
      await jobs.transaction(async db => {
        await db.$executeRaw`DELETE FROM grupo2.outbox WHERE starts_with(recipient,${run})`;
        await db.$executeRaw`DELETE FROM grupo2.rounds WHERE id=${round}`;
        await db.$executeRaw`DELETE FROM grupo2.receipts WHERE starts_with(subject,${run})`;
        await db.$executeRaw`DELETE FROM grupo2.profiles WHERE starts_with(participant_id,${run})`;
      });
    } finally {
      await started.close();
    }
  }
  return { app, clock, send, jobs, worker, exchange, close };
}
