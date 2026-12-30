import { type MatchingInput, type Span, weekOf } from '../rounds/candidates.js';
import type { Edge } from './edges.js';

const day = 86_400_000;
const step = 15 * 60_000;
const caracas = 4 * 3600_000;

/** First and last possible start of a session in one venue. */
interface Starts {
  first: number;
  last: number;
  campusId: string | null;
}
export interface Slot {
  start: number;
  end: number;
  campusId: string | null;
}

const ceil = (time: number) => Math.ceil(time / step) * step;
// Monday 00:00 in Caracas. The epoch was a Thursday.
const nextWeek = (time: number) => Math.floor((time - caracas + 3 * day) / (7 * day) + 1) * 7 * day - 3 * day + caracas;

/** Every start that suits both people, leaves time to answer and has a place left in that week. */
export function startsFor(edge: Pick<Edge, 'teacherId' | 'learnerId' | 'venues'>, minutes: number, input: MatchingInput): Starts[] {
  const { venues, roster, horizon, responseDeadline, marginMs } = input;
  const length = minutes * 60_000;
  const people = [edge.teacherId, edge.learnerId];
  const [mine, theirs] = people.map(id => venues.get(id));
  if (!mine || !theirs) return [];
  // Naming a week is slow, and a couple has many windows in the same two or three.
  const places = new Map<number, boolean>();
  const free = (monday: number, start: number) => {
    let known = places.get(monday);
    if (known === undefined) {
      const week = weekOf(start);
      known = people.every(id => (roster.get(id)?.remaining.get(week) ?? 0) > 0);
      places.set(monday, known);
    }
    return known;
  };
  const starts: Starts[] = [];
  for (const campusId of edge.venues) {
    const others: readonly Span[] = theirs.get(campusId) ?? [];
    for (const [a, b] of mine.get(campusId) ?? []) {
      for (const [c, d] of others) {
        const last = Math.min(b, d, horizon[1]) - length;
        let first = ceil(Math.max(a, c, horizon[0], responseDeadline + marginMs));
        while (first <= last) {
          const monday = nextWeek(first);
          if (free(monday, first)) starts.push({ first, last: Math.min(last, monday - step), campusId });
          first = monday;
        }
      }
    }
  }
  return starts;
}

function earliest(starts: Starts[], from: number, length: number): Slot | null {
  let best: Slot | null = null;
  for (const { first, last, campusId } of starts) {
    const start = Math.max(first, ceil(from));
    if (start <= last && (!best || start < best.start)) best = { start, end: start + length, campusId };
  }
  return best;
}

function* orders(count: number, used: number[] = []): Generator<number[]> {
  if (used.length === count) yield used;
  for (let i = 0; i < count; i++) if (!used.includes(i)) yield* orders(count, [...used, i]);
}

/** One complete schedule of an exchange, with a slot per leg in the same order. */
export interface Option {
  slots: Slot[];
  start: number;
  finish: number;
}

/** Consecutive starts of one exchange. `slack` is how far it can move, so zero means a single possible hour. */
export interface Run {
  finish: number;
  lastStart: number;
  slack: number;
}

const dayOf = (time: number) => Math.floor((time - caracas) / day);

/**
 * Every schedule on the 15-minute grid, by start.
 * In a pair, a trio or a chain of three, any two legs share a person. No two legs can overlap,
 * so placing each one as early as possible, in every order, finds a schedule whenever one exists.
 */
export function optionsFor(legs: Starts[][], minutes: number, quality: (slots: Slot[]) => number): Option[] {
  const length = minutes * 60_000;
  const options: Option[] = [];
  let from = 0;
  while (legs.every(starts => starts.length)) {
    let best: Slot[] | null = null;
    let finish = Infinity;
    for (const order of orders(legs.length)) {
      const slots: Slot[] = [];
      let end = from;
      for (const leg of order) {
        const slot = earliest(legs[leg]!, end, length);
        if (!slot) break;
        slots[leg] = slot;
        end = slot.end;
      }
      if (slots.filter(Boolean).length !== legs.length || end > finish) continue;
      // Orders that finish together may still help more or less with an evaluation.
      if (!best || end < finish || quality(slots) > quality(best)) {
        best = slots;
        finish = end;
      }
    }
    if (!best) break;
    const start = Math.min(...best.map(slot => slot.start));
    options.push({ slots: best, start, finish });
    from = start + step;
  }
  return options;
}

export function runsOf(options: Option[]): Run[] {
  const runs: Run[] = [];
  let first = 0;
  for (const [i, { start }] of options.entries()) {
    const next = options[i + 1];
    if (next && next.start === start + step && dayOf(next.start) === dayOf(start)) continue;
    runs.push({ finish: options[first]!.finish, lastStart: start, slack: start - options[first]!.start });
    first = i + 1;
  }
  return runs;
}

/** Schedules that follow each other without wasting time, from a given hour on. */
function after(options: Option[], time: number): Option[] {
  const chain: Option[] = [];
  for (const option of options) {
    if (option.start < time) continue;
    chain.push(option);
    time = option.finish;
  }
  return chain;
}

/** The same towards the past, nearest first. */
function before(options: Option[], time: number): Option[] {
  const chain: Option[] = [];
  for (const option of options.toReversed()) {
    if (option.finish > time) continue;
    chain.push(option);
    time = option.start;
  }
  return chain;
}

/**
 * The first start, the last one, and then those that waste no time: first around the exchanges with less room to
 * move, tightest first, and then from the first start on. Any place left goes to whichever is farthest from those taken.
 */
function pick(options: Option[], limit: number, neighbours: Run[]): Option[] {
  const [first, last] = [options[0]!, options.at(-1)!];
  const tighter = neighbours.filter(run => run.slack < last.start - first.start).sort((a, b) => a.slack - b.slack || a.finish - b.finish);
  const around = tighter.flatMap(run => {
    const [next, ...later] = after(options, run.finish);
    const [previous, ...earlier] = before(options, run.lastStart);
    return [next, previous, ...later, ...earlier].filter(option => option !== undefined);
  });
  const taken = [...new Set([first, last, ...around, ...after(options, first.start)])].slice(0, limit);
  while (taken.length < Math.min(limit, options.length)) {
    const gap = (option: Option) => Math.min(...taken.map(other => Math.abs(other.start - option.start)));
    taken.push(options.reduce((best, option) => (gap(option) > gap(best) ? option : best)));
  }
  return taken;
}

/** Up to `limit` options. `neighbours` are the runs of other exchanges that share a person with this one. */
export function trim(options: Option[], limit: number, neighbours: Run[]): Slot[][] {
  const days = new Map<number, { options: Option[]; near: Run[] }>();
  for (const option of options) {
    const date = dayOf(option.start);
    const known = days.get(date);
    if (known) known.options.push(option);
    else days.set(date, { options: [option], near: [] });
  }
  for (const run of neighbours) days.get(dayOf(run.lastStart))?.near.push(run);
  // Spread the alternatives over different days before offering a second one on the same day.
  return [...days].sort(([a], [b]) => a - b)
    .flatMap(([, { options: list, near }]) => pick(list, limit, near).map(({ slots }, turn) => ({ slots, turn })))
    .sort((a, b) => a.turn - b.turn).slice(0, limit).map(({ slots }) => slots);
}
