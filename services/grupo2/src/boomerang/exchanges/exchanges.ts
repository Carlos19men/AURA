import { Inject, Injectable } from '@nestjs/common';
import { type Sql, unavailable } from '../../operations/database.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { Call } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';
import { WriteExecutor } from '../../shared/write-executor.js';
import { ownExchange } from '../rounds/queries.js';
import { advance, dissolve, lockExchange, membersOf } from './transitions.js';

const missing = () => new ProblemException('RESOURCE_NOT_FOUND');
const conflict = () => new ProblemException('STATE_CONFLICT');

@Injectable()
export class Exchanges {
  constructor(
    @Inject(WriteExecutor) private readonly writes: WriteExecutor,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  respond(call: Call) {
    const { decision, expectedVersion } = call.input.body as { decision: 'accept' | 'reject'; expectedVersion: number };
    return this.change(call, async (db, { exchange, members, me }) => {
      const cause = { now: this.clock(), correlationId: call.requestId };
      if (exchange.state !== 'proposed' || me.response !== 'pending' || cause.now >= exchange.response_deadline) throw conflict();
      this.expect(exchange.version, expectedVersion);
      await db.$executeRaw`UPDATE grupo2.exchange_members SET response=${decision === 'accept' ? 'accepted' : 'rejected'},
        responded_at=${cause.now} WHERE exchange_id=${exchange.id} AND participant_id=${me.id}`;
      const others = members.filter(m => m !== me);
      if (decision === 'reject') {
        await dissolve(db, exchange, 'rejected', others.filter(m => m.response === 'accepted').map(m => m.id), cause);
      } else if (others.every(m => m.response === 'accepted')) {
        await advance(db, exchange, { state: 'confirmed' }, cause);
        await db.$executeRaw`UPDATE grupo2.exchanges SET confirmed_at=${cause.now}, next_attempt_at=${cause.now} WHERE id=${exchange.id}`;
      } else {
        await db.$executeRaw`UPDATE grupo2.exchanges SET version=version+1, updated=${cause.now} WHERE id=${exchange.id}`;
      }
    });
  }

  cancel(call: Call) {
    const { reason, expectedVersion } = call.input.body as { reason: string | null; expectedVersion: number };
    return this.change(call, async (db, { exchange, members, me }) => {
      const cause = { now: this.clock(), correlationId: call.requestId };
      const active = exchange.state === 'confirmed' || exchange.state === 'scheduled' ||
        (exchange.state === 'proposed' && me.response === 'accepted' && cause.now < exchange.response_deadline);
      const [left] = await db.$queryRaw<unknown[]>`SELECT 1::int FROM grupo2.sessions
        WHERE exchange_id=${exchange.id} AND state IN ('proposed','scheduled') AND end_at>${cause.now} LIMIT 1`;
      if (!active || !left) throw conflict();
      this.expect(exchange.version, expectedVersion);
      await dissolve(db, exchange, 'cancelled_by_participant', members.filter(m => m !== me).map(m => m.id), cause);
      await db.$executeRaw`UPDATE grupo2.exchanges SET cancelled_by=${me.id}, cancel_note=${reason || null} WHERE id=${exchange.id}`;
    });
  }

  // The state is checked first: repeating an answer with an old version is a state conflict, as the contract says.
  private expect(version: number, expected: number) {
    if (version !== expected) throw new ProblemException('VERSION_OR_IDEMPOTENCY_CONFLICT');
  }

  private change(call: Call, apply: (db: Sql, context: Awaited<ReturnType<typeof load>>) => Promise<void>) {
    const { actor: { subject }, input: { path: { exchangeId } } } = call;
    if (!exchangeId) throw missing();
    return this.writes.execute<Awaited<ReturnType<typeof ownExchange>>>(call, {
      apply: async ({ db }) => {
        if (!db) return unavailable();
        await apply(db, await load(db, subject, exchangeId));
        return ownExchange(db, subject, exchangeId);
      },
      authorizeReplay: async ({ db }) => {
        if (!db) return unavailable();
        await ownExchange(db, subject, exchangeId);
      },
    });
  }
}

async function load(db: Sql, subject: string, id: string) {
  const exchange = await lockExchange(db, id);
  const members = exchange ? await membersOf(db, id) : [];
  const me = members.find(m => m.owner === subject);
  if (!exchange || !me) throw missing();
  return { exchange, members, me };
}
