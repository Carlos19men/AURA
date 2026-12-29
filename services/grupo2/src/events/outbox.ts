import { randomUUID } from 'node:crypto';
import type { Sql } from '../operations/database.js';
import type { Jobs } from '../operations/jobs.js';
import type { Clock } from '../shared/clock.js';

const day = 86400_000;
type Reason = 'rejected' | 'response_expired' | 'cancelled_by_participant' | 'scheduling_failed' | 'participant_data_deleted';
type Change = { resourceId: string; correlationId: string | null; occurredAt: Date } & (
  | { kind: 'session'; exchangeId: string; ratingDueAt: Date }
  | { kind: 'exchange'; version: number; roundId: string } & (
    | { state: 'proposed'; responseDeadline: Date }
    | { state: 'cancelled'; cancelReason: Reason }
    | { state: 'confirmed' | 'scheduled' | 'completed' }
  )
);

export function message(change: Change, ownerId: string) {
  const { resourceId, correlationId, occurredAt } = change;
  const session = change.kind === 'session';
  const type = session ? 'boomerang.sesion.finalizada.v1' : 'boomerang.intercambio.actualizado.v1';
  return {
    eventId: randomUUID(), type, producer: 'g2.boomerang', occurredAt: occurredAt.toISOString(), schemaVersion: 1,
    resourceId, resourceVersion: session ? 1 : change.version, correlationId,
    data: session ? { ownerId, exchangeId: change.exchangeId, ratingDueAt: change.ratingDueAt.toISOString() }
      : { ownerId, roundId: change.roundId, state: change.state,
        responseDeadline: change.state === 'proposed' ? change.responseDeadline.toISOString() : null,
        cancelReason: change.state === 'cancelled' ? change.cancelReason : null },
  };
}

// BM-05 / BM-08 will pass their transaction and the participants of this specific resource.
export async function recordChange(db: Sql, change: Change, recipients: readonly string[]) {
  for (const recipient of new Set(recipients)) {
    const event = message(change, recipient);
    await db.$executeRaw`INSERT INTO grupo2.outbox(event_id,topic,resource_id,resource_version,recipient,occurred_at,next_at,payload)
      VALUES(${event.eventId},${event.type},${event.resourceId},${event.resourceVersion},${recipient},
        ${change.occurredAt},${change.occurredAt},${JSON.stringify(event)}::jsonb)
      ON CONFLICT(topic,resource_id,resource_version,recipient) DO NOTHING`;
  }
}

type Claim = { event_id: string; attempts: number; payload: unknown };
type Store = Pick<Jobs, 'transaction'>;

// Explicit adapter only. No broker, subscription or background polling is started by this module.
export class Outbox {
  constructor(private readonly store: Store, private readonly clock: Clock) {}

  async deliverOne(send: (event: unknown, signal: AbortSignal) => Promise<void>) {
    const now = this.clock();
    const token = randomUUID();
    const [item] = await this.store.transaction(db => db.$queryRaw<Claim[]>`
      UPDATE grupo2.outbox SET attempts=attempts+1, lease_token=${token}, next_at=${new Date(+now + 30_000)}
      WHERE event_id=(SELECT event_id FROM grupo2.outbox
        WHERE delivered_at IS NULL AND next_at<=${now} AND occurred_at>${new Date(+now - day)}
        ORDER BY next_at,event_id LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING event_id,attempts,payload`);
    if (!item) return 'idle';
    let success = false;
    try {
      await send(item.payload, AbortSignal.timeout(20_000));
      success = true;
    } catch {
      // Retain only the attempt count. Transport exceptions can carry private payloads.
    }
    const ended = this.clock();
    const delay = Math.min(3600_000, 1000 * 2 ** Math.min(12, item.attempts - 1));
    const changed = await this.store.transaction(db => db.$executeRaw`
      UPDATE grupo2.outbox SET delivered_at=${success ? ended : null}, lease_token=NULL, next_at=${new Date(+ended + delay)}
      WHERE event_id=${item.event_id} AND lease_token=${token} AND delivered_at IS NULL`);
    return changed !== 1 ? 'superseded' : success ? 'delivered' : 'retry';
  }

  async metrics() {
    const cutoff = new Date(+this.clock() - day);
    const [summary] = await this.store.transaction(db => db.$queryRaw<{
      pending: number; expired: number; retries: number; oldest: Date | null;
    }[]>`SELECT count(*) FILTER (WHERE occurred_at>${cutoff})::int AS pending,
        count(*) FILTER (WHERE occurred_at<=${cutoff})::int AS expired,
        coalesce(sum(greatest(attempts-1,0)),0)::int AS retries, min(occurred_at) AS oldest
      FROM grupo2.outbox WHERE delivered_at IS NULL`);
    return summary;
  }
}
