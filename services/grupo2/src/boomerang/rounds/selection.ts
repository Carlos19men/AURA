import { ProblemException } from '../../shared/problem.js';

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

// A person required by d exchanges with room for only c must miss at least
// d - c keys. Take the largest deficit: one omitted key can help several people.
function* exchangeBound(ordered: readonly RoundOption[], capacity: ReadonlyMap<string, Capacity>) {
  const required = new Map<string, Set<string>>();
  const starts = new Map<string, Map<string, Set<number>>>();
  for (const [i, { exchangeKey, members }] of ordered.entries()) {
    if (i && i % 256 === 0) yield;
    // Only people common to every schedule of this key are mandatory.
    const common = required.get(exchangeKey);
    if (common) {
      for (const id of common) {
        if (!members.some(member => member.id === id)) common.delete(id);
      }
    } else {
      required.set(exchangeKey, new Set(members.map(member => member.id)));
    }
    for (const { id, weeks, slots } of members) {
      // Each selection charges at least its first week. Two occupied slots
      // with the same start always overlap, even if their durations differ.
      const week = weeks[0]!;
      const limit = capacity.get(id)?.remaining.get(week) ?? 0;
      if (!Number.isInteger(limit) || limit <= 0) continue;
      let byWeek = starts.get(id);
      if (!byWeek) {
        byWeek = new Map();
        starts.set(id, byWeek);
      }
      let times = byWeek.get(week);
      if (!times) {
        times = new Set();
        byWeek.set(week, times);
      }
      if (times.size < limit) times.add(slots[0]![0]);
    }
  }
  const demand = new Map<string, number>();
  let keys = 0;
  for (const common of required.values()) {
    if (++keys % 256 === 0) yield;
    for (const id of common) demand.set(id, (demand.get(id) ?? 0) + 1);
  }
  let deficit = 0;
  for (const [id, count] of demand) {
    let room = 0;
    for (const times of starts.get(id)?.values() ?? []) room += times.size;
    deficit = Math.max(deficit, count - room);
  }
  return required.size - deficit;
}

// Once everyone reachable has been matched, priority is also maximal. Bound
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
  const ordered = [...options].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const remaining = Array.from({ length: ordered.length + 1 }, () => 0);
  const afterChoice = Array.from({ length: ordered.length }, (_, i) => i + 1);
  const reachable = new Set<string>();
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
  for (let i = ordered.length - 1; i >= 0; i--) {
    if (i && i % 256 === 0) yield;
    for (const member of ordered[i]!.members) reachable.add(member.id);
    remaining[i] = reachable.size;
    const following = ordered[i + 1];
    if (following && sameChoice(ordered[i]!, following)) afterChoice[i] = afterChoice[i + 1]!;
  }
  const exchangeLimit = yield* exchangeBound(ordered, capacity);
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
    if (next === ordered.length || matched + remaining[next]! < best.matchedParticipants ||
        (checkBound && best.matchedParticipants === reachable.size &&
          !(yield* canImproveQuality(ordered, next, selected, capacity, quality, best.quality, exchangeLimit)))) {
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
