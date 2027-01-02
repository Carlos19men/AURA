import { setImmediate } from 'node:timers/promises';
import { ProblemException } from '../../shared/problem.js';
import { optimizeRound } from './optimizer.js';
import { searchRound, selectRound, type Capacity, type RoundOption } from './selection.js';

type Span = readonly [start: number, end: number];

interface RoundSnapshot {
  // Re-read before publishing. Only eligible people, after deducting existing bookings.
  roster: ReadonlyMap<string, Capacity>;
  // [] means fully booked. A missing or null entry means the calendar could not be read.
  windows: ReadonlyMap<string, readonly Span[] | null> | null;
  horizon: Span;
  responseDeadline: number;
  marginMs: number;
  now: number;
}

// BM-03 supplies complete options with compatible topics, modality and campus.
// This pass can discard a whole option, never an individual leg of a cycle or chain.
function prepareRound<T extends RoundOption>(options: readonly T[], snapshot: RoundSnapshot) {
  const { roster, windows, horizon: [from, to], responseDeadline, marginMs, now } = snapshot;
  if (roster.size > 500) throw new RangeError('ROUND_LIMIT');
  if (![from, to, responseDeadline, marginMs, now].every(Number.isSafeInteger) ||
      from >= to || to - from > 14 * 86_400_000 || marginMs <= 0) {
    throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
  }
  if (responseDeadline <= now) throw new ProblemException('STATE_CONFLICT');
  if (!windows) throw new ProblemException('DEPENDENCY_UNAVAILABLE');
  let skippedCalendarUnavailable = 0;
  for (const id of roster.keys()) {
    if (!windows.get(id)) skippedCalendarUnavailable++;
  }
  if (roster.size && skippedCalendarUnavailable === roster.size) throw new ProblemException('DEPENDENCY_UNAVAILABLE');
  const earliest = Math.max(from, responseDeadline + marginMs);
  const available = options.filter(option => option.members.every(({ id, slots }) => {
    const free = windows.get(id);
    return roster.has(id) && free && slots.every(([start, end]) =>
      start >= earliest && end <= to && free.some(([a, b]) => a <= start && end <= b));
  }));
  return { available, stats: { eligibleParticipants: roster.size, skippedCalendarUnavailable } };
}

export function planRound<T extends RoundOption>(options: readonly T[], snapshot: RoundSnapshot) {
  const { available, stats } = prepareRound(options, snapshot);
  return { ...selectRound(available, snapshot.roster), ...stats };
}

// Keep the event loop available while searching. The worker binds renew to its
// current Jobs lease and uses the same wall clock as the response deadline.
export async function planRoundForJob<T extends RoundOption>(
  options: readonly T[], snapshot: RoundSnapshot, lease: { now: () => number; renew: () => Promise<boolean> },
  python?: string,
) {
  const deadline = performance.now() + 600_000;
  const { available, stats } = prepareRound(options, snapshot);
  const renew = async () => {
    if (lease.now() >= snapshot.responseDeadline || !await lease.renew() || lease.now() >= snapshot.responseDeadline) {
      throw new ProblemException('STATE_CONFLICT');
    }
  };
  if (python) {
    const result = await optimizeRound(python, available, snapshot.roster, renew, deadline);
    if (lease.now() >= snapshot.responseDeadline) throw new ProblemException('STATE_CONFLICT');
    return { ...result, ...stats };
  }
  const budgetMs = deadline - performance.now();
  if (budgetMs <= 0) throw new ProblemException('PROCESSING_DEADLINE_EXCEEDED');
  const search = searchRound(available, snapshot.roster, { budgetMs });
  let renewAt = -Infinity;
  while (true) {
    const now = lease.now();
    if (now >= snapshot.responseDeadline) throw new ProblemException('STATE_CONFLICT');
    if (now >= renewAt) {
      await renew();
      renewAt = now + 10_000;
    }
    const step = search.next();
    if (step.done) {
      if (lease.now() >= snapshot.responseDeadline) throw new ProblemException('STATE_CONFLICT');
      return { ...step.value, ...stats };
    }
    await setImmediate();
  }
}
