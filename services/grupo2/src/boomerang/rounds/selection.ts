import { ProblemException } from '../../shared/problem.js';

// BM-03 supplies complete, individually feasible options, including existing bookings.
// It assigns the weeks to charge and computes quality. All times are epoch milliseconds.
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

function fits(option: RoundOption, selected: RoundOption[], capacity: ReadonlyMap<string, Capacity>) {
  if (selected.some(other => option.exchangeKey === other.exchangeKey)) return false;
  for (const member of option.members) {
    const previous = selected.flatMap(o => o.members.filter(m => m.id === member.id));
    for (const week of member.weeks) {
      const left = capacity.get(member.id)?.remaining.get(week) ?? 0;
      if (!Number.isInteger(left) || previous.filter(m => m.weeks.includes(week)).length >= left) return false;
    }
    if (previous.some(m => m.slots.some(([a, b]) =>
      member.slots.some(([start, end]) => a < end && start < b)))) return false;
  }
  return true;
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
  const remaining = new Array<number>(ordered.length + 1);
  remaining[ordered.length] = 0;
  for (let i = ordered.length - 1; i >= 0; i--) {
    remaining[i] = remaining[i + 1]! + ordered[i]!.members.length;
  }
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
  let best = { selected: [] as T[], matchedParticipants: 0, prioritizedParticipants: 0, quality: 0 };
  const selected: T[] = [];
  const resume: { next: number; matched: number }[] = [];
  let next = 0;
  let matched = 0;
  let steps = 0;
  while (next < ordered.length || resume.length) {
    if (++steps % 128 === 0) yield;
    if (now() >= deadline) {
      if (!best.selected.length) throw new ProblemException('PROCESSING_DEADLINE_EXCEEDED');
      return { ...best, solution: 'feasible_time_limit' as const };
    }
    // Even if all remaining participants were new, this branch cannot tie coverage.
    // Explore ties because priority and quality may still improve.
    if (next === ordered.length || matched + remaining[next]! < best.matchedParticipants) {
      if (!resume.length) break;
      selected.pop();
      ({ next, matched } = resume.pop()!);
      continue;
    }
    const option = ordered[next++]!;
    if (!fits(option, selected, capacity)) continue;
    selected.push(option);
    resume.push({ next, matched });
    const people = new Set(selected.flatMap(o => o.members.map(m => m.id)));
    matched = people.size;
    const priority = [...people].filter(id => capacity.get(id)?.queuePriority).length;
    const quality = selected.reduce((sum, o) => sum + o.quality, 0);
    if (people.size > best.matchedParticipants ||
        (people.size === best.matchedParticipants && (priority > best.prioritizedParticipants ||
          (priority === best.prioritizedParticipants && quality > best.quality)))) {
      best = { selected: [...selected], matchedParticipants: people.size, prioritizedParticipants: priority, quality };
    }
  }
  return { ...best, solution: 'optimal' as const };
}
