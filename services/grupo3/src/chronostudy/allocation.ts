export type Span = { start: number; end: number };
export const minute = 60_000;
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' });
const pause = 10 * minute;
const maxSession = 50;

export function estimateMinutes(
  { weightPercent, difficulty, mastery }: { weightPercent: number; difficulty: number; mastery: number },
  minimum: number,
) {
  // Provisional heuristic, rounded to the nearest five minutes.
  const raw = 20 + (weightPercent * (difficulty + 5 - mastery)) / 2;
  return Math.max(minimum, 5 * Math.round(raw / 5));
}

function reserve(spans: Span[], session: Span, minimum: number) {
  const rest: Span[] = [];
  for (const slot of spans) {
    const left = { start: slot.start, end: Math.min(slot.end, session.start - pause) };
    const right = { start: Math.max(slot.start, session.end + pause), end: slot.end };
    if (left.end - left.start >= minimum * minute) rest.push(left);
    if (right.end - right.start >= minimum * minute) rest.push(right);
  }
  return rest;
}

function duration(pending: number, minimum: number, capacity: number, moreSlots: boolean) {
  const count = Math.ceil(pending / maxSession);
  const canBalance = pending >= count * minimum && (moreSlots || capacity >= pending + (count - 1) * 10);
  return Math.min(capacity, canBalance ? Math.ceil(pending / count) : Math.min(maxSession, pending));
}

export function allocate(remaining: Span[], deadline: number, estimatedMinutes: number, minimum: number) {
  const sessions: Span[] = [];
  let pending = estimatedMinutes;
  const visits = new Map<string, number>();
  while (pending >= minimum) {
    // Prefer a full session, then an unused Caracas date, then the latest end.
    const target = duration(pending, minimum, maxSession, true);
    const candidates = remaining
      .map((slot) => {
        const end = Math.min(slot.end, deadline);
        const date = day.format(end - 1);
        const capacity = Math.floor((end - slot.start) / minute);
        const shortage = Math.max(0, target - capacity);
        return { end, date, used: visits.get(date) ?? 0, capacity, shortage };
      })
      .filter((c) => c.capacity >= minimum)
      .sort((a, b) => a.shortage - b.shortage || a.used - b.used || b.end - a.end);
    const choice = candidates[0];
    if (!choice) break;
    // An even split can strand minutes when the other windows are shorter.
    const elsewhere = candidates.slice(1).reduce((sum, slot) => sum + slot.capacity, 0);
    const length = elsewhere
      ? Math.min(maxSession, choice.capacity, Math.max(target, pending - elsewhere))
      : duration(pending, minimum, choice.capacity, false);
    const slot = { start: choice.end - length * minute, end: choice.end };
    sessions.push(slot);
    visits.set(choice.date, choice.used + 1);
    remaining = reserve(remaining, slot, minimum);
    pending -= length;
  }
  return { sessions, remaining, pending };
}
