import { ProblemException } from '../../shared/problem.js';
import { compareCoverage, qualityCeiling, roundBounds } from './bounds.js';

// BM-03 supplies complete sessions and quality. BM-04 derives the charged
// weeks and participant slots from those sessions. Times are epoch milliseconds.
export interface RoundOption {
  id: string;
  exchangeKey: string; // Alternative schedules of one exchange share a key.
  quality: number;
  members: readonly {
    id: string;
    weeks: readonly string[];
    slots: readonly (readonly [start: number, end: number])[];
  }[];
}

export interface Capacity {
  queuePriority: boolean;
  remaining: ReadonlyMap<string, number>; // Exchanges per week, after previous rounds.
}

function hasQuota(option: RoundOption, selected: RoundOption[], capacity: ReadonlyMap<string, Capacity>) {
  if (selected.some(other => option.exchangeKey === other.exchangeKey)) return false;
  for (const member of option.members) {
    for (const week of member.weeks) {
      const left = capacity.get(member.id)?.remaining.get(week) ?? 0;
      if (!Number.isInteger(left) || left <= 0) return false;
      let used = 0;
      for (const prior of selected) {
        if (prior.members.some(m => m.id === member.id && m.weeks.includes(week))) used++;
        if (used >= left) return false;
      }
    }
  }
  return true;
}

function overlaps(option: RoundOption, selected: RoundOption[]) {
  for (const member of option.members) {
    for (const prior of selected) {
      const other = prior.members.find(m => m.id === member.id);
      if (other?.slots.some(([a, b]) => member.slots.some(([start, end]) => a < end && start < b))) return true;
    }
  }
  return false;
}

export function fits(option: RoundOption, selected: RoundOption[], capacity: ReadonlyMap<string, Capacity>) {
  return hasQuota(option, selected, capacity) && !overlaps(option, selected);
}

// Adjacent alternatives can only differ in timing. Keep distinct exchange
// keys, scores, rosters and weekly charges in separate branches.
function sameChoice(a: RoundOption, b: RoundOption) {
  return a.exchangeKey === b.exchangeKey && a.quality === b.quality &&
    a.members.length === b.members.length && a.members.every((member, i) => {
      const other = b.members[i]!;
      return member.id === other.id && member.weeks.length === other.weeks.length &&
        member.weeks.every((week, j) => week === other.weeks[j]);
    });
}

// For compact rounds only, account for the slots and quotas already taken.
// Filtering by time makes this bound specific to this branch's schedules.
function* remainingBounds(
  options: readonly RoundOption[], selected: RoundOption[], capacity: ReadonlyMap<string, Capacity>,
) {
  const remaining = new Map(capacity);
  for (const option of selected) {
    for (const { id, weeks } of option.members) {
      const person = remaining.get(id)!;
      const places = new Map(person.remaining);
      for (const week of new Set(weeks)) places.set(week, places.get(week)! - 1);
      remaining.set(id, { ...person, remaining: places });
    }
  }
  const available = options.filter(option => fits(option, selected, capacity));
  const bounds = yield* roundBounds(available, remaining);
  return { available, remaining, exchanges: bounds.exchanges };
}

// A solution covering everyone has to use some schedule for each person.
// Bound each person's best such schedule, then take the tightest ceiling.
function* fullCoverageLimit(
  options: readonly RoundOption[], capacity: ReadonlyMap<string, Capacity>, limit: number,
) {
  const ceilings = new Map<string, number>();
  for (const [i, option] of options.entries()) {
    if (i && i % 16 === 0) yield;
    if (!fits(option, [], capacity) || option.members.every(m => ceilings.get(m.id) === limit)) continue;
    const rest = yield* remainingBounds(options, [option], capacity);
    const bound = Math.min(limit, 1 + rest.exchanges);
    for (const { id } of option.members) ceilings.set(id, Math.max(ceilings.get(id) ?? 0, bound));
  }
  return Math.min(limit, ...ceilings.values());
}

// Once coverage and priority can at best tie the incumbent, bound
// additional quality by taking at most one schedule per exchange and charging
// at least two participant-week places for each additional exchange.
function* canImproveQuality(
  ordered: readonly RoundOption[], next: number, selected: RoundOption[],
  capacity: ReadonlyMap<string, Capacity>, quality: number, best: number, exchangeLimit: number,
) {
  const scores = new Map<string, number>();
  const places = new Map<string, Map<string, number>>();
  let largest = 0;
  let integral = Number.isSafeInteger(quality);
  for (let i = next; i < ordered.length; i++) {
    if (i > next && (i - next) % 256 === 0) yield;
    const option = ordered[i]!;
    // Ignore time conflicts here. An earlier choice could be rescheduled.
    if (option.quality <= 0 || !hasQuota(option, selected, capacity)) continue;
    scores.set(option.exchangeKey, Math.max(scores.get(option.exchangeKey) ?? 0, option.quality));
    largest = Math.max(largest, option.quality);
    integral = integral && Number.isSafeInteger(option.quality);
    for (const { id, weeks } of option.members) {
      let left = places.get(id);
      if (!left) {
        left = new Map();
        places.set(id, left);
      }
      // Charging just the first week overestimates room for multi-week options.
      const week = weeks[0]!;
      if (!left.has(week)) left.set(week, capacity.get(id)!.remaining.get(week)!);
    }
  }
  for (const option of selected) {
    for (const { id, weeks } of option.members) {
      const left = places.get(id);
      if (!left) continue;
      for (const week of new Set(weeks)) {
        if (left.has(week)) left.set(week, left.get(week)! - 1);
      }
    }
  }
  let free = 0;
  for (const weeks of places.values()) {
    for (const count of weeks.values()) free += count;
  }
  const count = Math.min(scores.size, Math.floor(free / 2), exchangeLimit - selected.length);
  // Reordering fractional additions can round down. Repeating the largest
  // score instead is a monotone upper bound in the selector's addition order.
  const exact = integral && Math.abs(quality) + largest * count <= Number.MAX_SAFE_INTEGER;
  const sorted = exact ? [...scores.values()].sort((a, b) => b - a) : null;
  let upper = quality;
  for (let i = 0; i < count; i++) {
    upper += sorted?.[i] ?? largest;
    if (upper > best) return true;
  }
  return upper > best;
}

// Synchronous reference for small fixtures only. Workers use planRoundForJob.
export function selectRound<T extends RoundOption>(
  options: readonly T[], capacity: ReadonlyMap<string, Capacity>, timing?: { now?: () => number; budgetMs?: number },
) {
  const search = searchRound(options, capacity, timing);
  let step = search.next();
  while (!step.done) step = search.next();
  return step.value;
}

// The reference search and CP-SAT must agree on ordering and valid options.
export function* validatedOptions<T extends RoundOption>(options: readonly T[]) {
  const ordered = [...options].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const [i, option] of ordered.entries()) {
    if (i && i % 128 === 0) yield;
    const ids = new Set(option.members.map(m => m.id));
    if (!option.id || !option.exchangeKey || ordered[i - 1]?.id === option.id || !Number.isFinite(option.quality) ||
        ids.size !== option.members.length || ids.size < 2 || ids.size > 3 ||
        option.members.some(m => !m.id || !m.weeks.length || !m.slots.length ||
          m.slots.some(([a, b], index) => !Number.isFinite(a) || !Number.isFinite(b) || a >= b ||
            m.slots.some(([start, end], j) => j < index && a < end && start < b)))) {
      throw new Error('INVALID_ROUND_OPTION');
    }
  }
  return ordered;
}

// Provisional objective (D08): distinct people,
// then distinct priority people, then total quality. Sorted depth-first traversal keeps
// the lexicographically first list of option IDs on ties. No timetable is split.
export function* searchRound<T extends RoundOption>(
  options: readonly T[],
  capacity: ReadonlyMap<string, Capacity>,
  { now = () => performance.now(), budgetMs = 600_000 } = {},
) {
  if (!(budgetMs > 0 && budgetMs <= 600_000) || capacity.size > 500) throw new RangeError('ROUND_LIMIT');
  const deadline = now() + budgetMs;
  const ordered = yield* validatedOptions(options);
  const remaining = Array.from({ length: ordered.length + 1 }, () => 0);
  const afterChoice = Array.from({ length: ordered.length }, (_, i) => i + 1);
  const reachable = new Set<string>();
  for (let i = ordered.length - 1; i >= 0; i--) {
    if (i && i % 256 === 0) yield;
    for (const member of ordered[i]!.members) reachable.add(member.id);
    remaining[i] = reachable.size;
    const following = ordered[i + 1];
    if (following && sameChoice(ordered[i]!, following)) afterChoice[i] = afterChoice[i + 1]!;
  }
  const bounds = yield* roundBounds(ordered, capacity);
  let fullLimit: number | undefined;
  let fullQuality = Infinity;
  let best = { selected: [] as T[], matchedParticipants: 0, prioritizedParticipants: 0, quality: 0 };
  const selected: T[] = [];
  const resume: { next: number; retry: number; matched: number; quality: number }[] = [];
  let next = 0;
  let matched = 0;
  let quality = 0;
  let checkBound = false;
  let steps = 0;
  while (next < ordered.length || resume.length) {
    if (++steps % 128 === 0) yield;
    if (now() >= deadline) {
      if (!best.selected.length) throw new ProblemException('PROCESSING_DEADLINE_EXCEEDED');
      return { ...best, solution: 'feasible_time_limit' as const };
    }
    // Equal scores cannot replace the earlier lexicographic winner. Recompute
    // only when entering a branch or returning to it, not for each failed fit.
    let prune = next === ordered.length || matched + remaining[next]! < best.matchedParticipants;
    if (!prune && checkBound) {
      const full = best.matchedParticipants === reachable.size;
      const coverage = full ? 0 : compareCoverage(bounds, selected, capacity, best);
      prune = coverage < 0;
      if (coverage === 0) {
        // Probe individual schedules only if a compact search outlives its
        // first batch. Large rounds keep the inexpensive global bound.
        const probe = ordered.length <= 256 && steps >= 128;
        if (full && probe && fullLimit === undefined) {
          fullLimit = yield* fullCoverageLimit(ordered, capacity, bounds.exchanges);
          fullQuality = yield* qualityCeiling(ordered, capacity, fullLimit, 0, { groups: bounds.groups, selected: [] });
        }
        if (full && best.quality >= fullQuality) break;
        const limit = fullLimit ?? bounds.exchanges;
        prune = !(yield* canImproveQuality(ordered, next, selected, capacity, quality, best.quality, limit));
        if (!prune && probe && selected.length) {
          const branch = yield* remainingBounds(ordered.slice(next), selected, capacity);
          const count = Math.min(branch.exchanges, limit - selected.length);
          const cover = full ? { groups: bounds.groups, selected } : undefined;
          const upper = yield* qualityCeiling(branch.available, branch.remaining, count, quality, cover);
          if (count <= 0 || upper <= best.quality) {
            // This bound depends on exact times. Never suppress an earlier
            // schedule change just because the current one cannot improve.
            for (const frame of resume) frame.next = frame.retry;
            prune = true;
          }
        }
      }
    }
    if (prune) {
      if (!resume.length) break;
      selected.pop();
      ({ next, matched, quality } = resume.pop()!);
      checkBound = true;
      continue;
    }
    checkBound = false;
    const end = afterChoice[next]!;
    let index = next;
    next = end;
    if (!hasQuota(ordered[index]!, selected, capacity)) continue;
    while (index < end && overlaps(ordered[index]!, selected)) {
      index++;
      if (index % 256 === 0) yield;
    }
    if (index === end) {
      // A timing conflict blocked every alternative. Allow all ancestors to
      // try their next schedule. Without a conflict, changing times cannot
      // improve the score and would lose the ID tie-break.
      for (const frame of resume) frame.next = frame.retry;
      continue;
    }
    const option = ordered[index]!;
    selected.push(option);
    resume.push({ next, retry: index + 1, matched, quality });
    quality += option.quality;
    checkBound = true;
    const people = new Set(selected.flatMap(o => o.members.map(m => m.id)));
    matched = people.size;
    const priority = [...people].filter(id => capacity.get(id)?.queuePriority).length;
    if (people.size > best.matchedParticipants ||
        (people.size === best.matchedParticipants && (priority > best.prioritizedParticipants ||
          (priority === best.prioritizedParticipants && quality > best.quality)))) {
      best = { selected: [...selected], matchedParticipants: people.size, prioritizedParticipants: priority, quality };
    }
  }
  return { ...best, solution: 'optimal' as const };
}
