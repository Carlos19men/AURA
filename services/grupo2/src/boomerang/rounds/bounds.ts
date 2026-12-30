import type { Capacity, RoundOption } from './selection.js';

type Slot = readonly [number, number];

interface Participant {
  neighbours: Set<string>;
  weeks: Map<string, Slot[]>;
  sessions: Slot[];
  costs: number[];
}

// A gap can be used by another exchange. Only join adjacent sessions.
function firstBlock(slots: readonly Slot[]): Slot {
  const sorted = slots.toSorted((a, b) => a[0] - b[0]);
  const [start, end] = sorted[0]!;
  let finish = end;
  for (let i = 1; i < sorted.length && sorted[i]![0] === finish; i++) finish = sorted[i]![1];
  return [start, finish];
}

// Earliest finish maximises the number of disjoint intervals. Ignoring which
// intervals belong together can only overestimate the number we can pack.
function pack(slots: Slot[]) {
  let count = 0;
  let end = -Infinity;
  for (const [a, b] of slots.sort((x, y) => x[1] - y[1])) {
    if (a < end) continue;
    end = b;
    count++;
  }
  return count;
}

function deficit(person: Participant, capacity?: Capacity) {
  let room = 0;
  for (const [week, blocks] of person.weeks) {
    const quota = capacity?.remaining.get(week) ?? 0;
    if (Number.isInteger(quota) && quota > 0) room += Math.min(quota, pack(blocks));
  }
  // A volunteer can teach one lesson, while a middle participant needs two.
  // Spend the available sessions on the cheapest mandatory exchanges first.
  let sessions = pack(person.sessions);
  let taken = 0;
  for (const cost of person.costs.sort((a, b) => a - b)) {
    if (taken >= room || cost > sessions) break;
    sessions -= cost;
    taken++;
  }
  return person.costs.length - taken;
}

export interface Bounds {
  exchanges: number;
  groups: { ids: string[]; missed: number }[];
}

export function* roundBounds(
  options: readonly RoundOption[], capacity: ReadonlyMap<string, Capacity>,
): Generator<void, Bounds> {
  const required = new Map<string, Map<string, number>>();
  const people = new Map<string, Participant>();
  for (const [i, { exchangeKey, members }] of options.entries()) {
    if (i && i % 256 === 0) yield;
    // A key may have different rosters. Only common members are mandatory.
    const common = required.get(exchangeKey);
    if (common) {
      for (const [id, cost] of common) {
        const member = members.find(m => m.id === id);
        if (!member) common.delete(id);
        else common.set(id, Math.min(cost, member.slots.length));
      }
    } else {
      required.set(exchangeKey, new Map(members.map(m => [m.id, m.slots.length])));
    }
    for (const { id, weeks, slots } of members) {
      let person = people.get(id);
      if (!person) {
        person = { neighbours: new Set(), weeks: new Map(), sessions: [], costs: [] };
        people.set(id, person);
      }
      for (const other of members) person.neighbours.add(other.id);
      for (const slot of slots) person.sessions.push(slot);
      // Each exchange consumes at least its first listed week and first block.
      const blocks = person.weeks.get(weeks[0]!) ?? [];
      blocks.push(firstBlock(slots));
      person.weeks.set(weeks[0]!, blocks);
    }
  }
  let processed = 0;
  for (const members of required.values()) {
    if (++processed % 256 === 0) yield;
    for (const [id, cost] of members) people.get(id)!.costs.push(cost);
  }

  // Group people who never occur together. Each exchange can cover at most
  // one member of a group, so their mandatory omitted keys are disjoint.
  const groups: Bounds['groups'] = [];
  let missed = 0;
  for (const [id, person] of [...people].sort((a, b) => a[1].neighbours.size - b[1].neighbours.size)) {
    if (++processed % 128 === 0) yield;
    let group = groups.find(g => g.ids.every(other => !person.neighbours.has(other)));
    if (!group) {
      group = { ids: [], missed: 0 };
      groups.push(group);
    }
    group.ids.push(id);
    group.missed += deficit(person, capacity.get(id));
    missed = Math.max(missed, group.missed);
  }
  return { exchanges: required.size - missed, groups };
}

// Compare the two coverage objectives before asking whether quality can improve.
export function compareCoverage(
  bounds: Bounds, selected: RoundOption[], capacity: ReadonlyMap<string, Capacity>,
  best: { matchedParticipants: number; prioritizedParticipants: number },
) {
  const matched = new Set(selected.flatMap(o => o.members.map(m => m.id)));
  const left = bounds.exchanges - selected.length;
  let people = 0;
  let priority = 0;
  for (const { ids } of bounds.groups) {
    let unseen = 0;
    let unseenPriority = 0;
    for (const id of ids) {
      const queued = capacity.get(id)?.queuePriority;
      if (matched.has(id)) {
        people++;
        if (queued) priority++;
      } else {
        unseen++;
        if (queued) unseenPriority++;
      }
    }
    people += Math.min(left, unseen);
    priority += Math.min(left, unseenPriority);
  }
  return people - best.matchedParticipants || priority - best.prioritizedParticipants;
}

// When every option needs a member of one group, even the independent
// best schedules for those people cap how much quality the round can earn.
function scheduleQuality(options: readonly RoundOption[], groups: Bounds['groups']) {
  let upper = Infinity;
  for (const { ids } of groups) {
    const jobs = new Map<string, { slot: Slot; score: number }[]>();
    for (const id of ids) jobs.set(id, []);
    const covered = options.every(option => {
      const member = option.members.find(m => jobs.has(m.id));
      if (!member) return false;
      jobs.get(member.id)!.push({ slot: firstBlock(member.slots), score: option.quality });
      return true;
    });
    if (!covered) continue;
    let total = 0;
    for (const list of jobs.values()) {
      // Either skip the job or add it to the best prefix ending by its start.
      const best = [0];
      for (const [i, job] of list.sort((a, b) => a.slot[1] - b.slot[1]).entries()) {
        let j = i;
        while (j > 0 && list[j - 1]!.slot[1] > job.slot[0]) j--;
        best.push(Math.max(best[i]!, best[j]! + job.score));
      }
      total += best[list.length]!;
    }
    upper = Math.min(upper, total);
  }
  return upper;
}

// At most k options can score at or above a threshold if those options
// have room for k exchanges. Capping the number of thresholds only loosens
// this estimate. Never reorder fractional sums or risk integer overflow.
export function* qualityCeiling(
  options: readonly RoundOption[], capacity: ReadonlyMap<string, Capacity>, count: number, quality: number,
  cover?: { groups: Bounds['groups']; selected: RoundOption[] },
) {
  if (!Number.isSafeInteger(quality) || options.some(o => !Number.isSafeInteger(o.quality))) return Infinity;
  const scores = [...new Set(options.map(o => o.quality).filter(q => q > 0))].sort((a, b) => b - a);
  if (Math.abs(quality) + count * (scores[0] ?? 0) > Number.MAX_SAFE_INTEGER) return Infinity;
  let upper = quality;
  for (const [i, score] of scores.entries()) {
    const next = scores[i + 1];
    if (!next || i === 4) {
      const byScore = upper + count * score;
      return scores.length > 1 && cover
        ? Math.min(byScore, quality + scheduleQuality(options, cover.groups))
        : byScore;
    }
    const higher = options.filter(o => o.quality >= score);
    const bound = yield* roundBounds(higher, capacity);
    let highCount = Math.min(count, bound.exchanges);
    if (cover) {
      // At full coverage, every group member missing from the high scores
      // needs a separate lower-scoring exchange, unless already selected.
      const seen = new Set([...cover.selected, ...higher].flatMap(o => o.members.map(m => m.id)));
      for (const { ids } of cover.groups) {
        const missing = ids.filter(id => !seen.has(id)).length;
        if (missing > count) return -Infinity;
        highCount = Math.min(highCount, count - missing);
      }
    }
    upper += highCount * (score - next);
  }
  return upper;
}
