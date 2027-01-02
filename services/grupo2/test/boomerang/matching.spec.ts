import { describe, expect, it } from 'vitest';
import { CycleMatcher, limits } from '../../src/boomerang/matching/matcher.js';
import { type MatchingInput, optionFor, type Profile, type Span, venueFits, weekOf } from '../../src/boomerang/rounds/candidates.js';
import { selectRound } from '../../src/boomerang/rounds/selection.js';

const hour = 3600_000;
const day = 24 * hour;
// Monday 08:00 in Caracas. Answers are due on Wednesday at 08:00, so sessions start at 10:00 that day.
const now = Date.parse('2026-12-28T12:00:00Z');
const horizon: Span = [now, now + 14 * day];
const at = (days: number, hours: number) => now + days * day + hours * hour;
const open: Span[] = [[at(3, 0), at(3, 4)]];

type Changes = Partial<Profile> & { free?: Span[] | null; at?: Record<string, Span[]>; places?: number | Record<string, number> };
const topic = (subjectId: string, topicIds: string[] = [], neededBy: string | null = null) => ({ subjectId, topicIds, neededBy });

function round(people: Record<string, Changes>, changes: Partial<MatchingInput> = {}): MatchingInput {
  const entries = Object.entries(people);
  const weeks = [0, 7, 14].map(days => weekOf(now + days * day));
  return {
    profiles: entries.map(([id, { free: _free, at: _at, places: _places, ...profile }]) => ({
      id, version: 1, role: 'exchange', modalities: ['online'], campuses: [], minutes: 60, maximum: 5, priority: false,
      offers: [], needs: [], ...profile,
    })),
    venues: new Map(entries.map(([id, { free = open, at: campuses = {} }]) =>
      [id, free && new Map<string | null, readonly Span[]>([[null, free], ...Object.entries(campuses)])])),
    windows: new Map(),
    roster: new Map(entries.map(([id, { places = 5 }]) => [id, {
      queuePriority: false, remaining: new Map(weeks.map(week => [week, typeof places === 'number' ? places : places[week] ?? 0])),
    }])),
    horizon, responseDeadline: now + 2 * day, marginMs: 2 * hour, now, renew: () => Promise.resolve(true), ...changes,
  };
}

const generate = (input: MatchingInput) => new CycleMatcher().generate(input);
const teach = (offer: string, need?: string): Changes => ({ offers: [topic(offer)], needs: need ? [topic(need)] : [] });
const tutor = (offer: string): Changes => ({ ...teach(offer), role: 'volunteer_tutor' });
const edges = (list: Awaited<ReturnType<typeof generate>>) =>
  [...new Set(list.map(c => c.kind + ' ' + c.sessions.map(s => `${s.teacherId}>${s.learnerId}:${s.subjectId}`).join(' ')))].sort();

describe('BM-03 · exchanges', () => {
  it('finds a pair once', async () => {
    expect(edges(await generate(round({ A: teach('math', 'art'), B: teach('art', 'math') })))).toEqual(['cycle A>B:math B>A:art']);
  });

  it('finds a trio once and keeps its orientation', async () => {
    const people = { C: teach('law', 'art'), A: teach('math', 'law'), B: teach('art', 'math') };
    expect(edges(await generate(round(people)))).toEqual(['cycle A>B:math B>C:art C>A:law']);
    const reversed = { A: teach('math', 'art'), B: teach('art', 'law'), C: teach('law', 'math') };
    expect(edges(await generate(round(reversed)))).toEqual(['cycle A>C:math C>B:law B>A:art']);
  });

  it('starts chains only at a volunteer, who receives nothing back', async () => {
    const people = { V: tutor('math'), A: teach('art', 'math'), B: teach('law', 'art') };
    expect(edges(await generate(round(people)))).toEqual(['chain V>A:math', 'chain V>A:math A>B:art']);
    expect(await generate(round({ ...people, V: { ...people.V, role: 'exchange' } }))).toEqual([]);
  });

  it('returns nothing without edges, for one person who matches their own need, or between volunteers', async () => {
    expect(await generate(round({}))).toEqual([]);
    expect(await generate(round({ A: teach('math', 'math') }))).toEqual([]);
    expect(await generate(round({ A: teach('math', 'art'), B: teach('law', 'math') }))).toEqual([]);
    expect(await generate(round({ V: tutor('math'), W: { ...tutor('art'), needs: [topic('math')] } }))).toEqual([]);
  });
});

describe('BM-03 · compatibility', () => {
  const pair = (a: Changes, b: Changes = a) => generate(round({ A: { ...teach('math', 'art'), ...a }, B: { ...teach('art', 'math'), ...b } }));

  it('requires equal lengths and a shared modality', async () => {
    expect(await pair({ minutes: 45 })).not.toEqual([]);
    expect(await pair({ minutes: 45 }, {})).toEqual([]);
    expect(await pair({ modalities: ['in_person'], campuses: ['x'], at: { x: open } }, {})).toEqual([]);
  });

  it('requires a shared campus that is open for both, even when online hours are free', async () => {
    const campus = (id: string, free = open): Changes => ({ modalities: ['in_person'], campuses: [id], at: { [id]: free } });
    expect(await pair(campus('x'), campus('y'))).toEqual([]);
    expect(await pair(campus('x'), campus('x', []))).toEqual([]);
    const [found] = await pair(campus('x'));
    expect(found!.sessions).toMatchObject([{ modality: 'in_person', campusId: 'x' }, { modality: 'in_person', campusId: 'x' }]);
  });

  it('matches topics, where an empty list means the whole subject', async () => {
    const topics = async (offered: string[], needed: string[]) =>
      (await generate(round({ V: { ...tutor('math'), offers: [topic('math', offered)] }, A: { needs: [topic('math', needed)] } })))
        .map(c => [c.sessions[0]!.topicIds, c.components[0]!.affinity])[0];
    expect(await topics([], [])).toEqual([[], 1]);
    expect(await topics([], ['t2', 't1'])).toEqual([['t1', 't2'], 1]);
    expect(await topics(['t1'], [])).toEqual([['t1'], 0.5]);
    expect(await topics(['t1', 't3'], ['t1', 't2'])).toEqual([['t1'], 0.5]);
    expect(await topics(['t3'], ['t1'])).toBeUndefined();
  });
});

describe('BM-03 · schedules', () => {
  const pair = (free: Span[], other: Changes = {}) =>
    generate(round({ A: { ...teach('math', 'art'), free }, B: { ...teach('art', 'math'), free, ...other } }));

  it('rejects two simultaneous sessions for one person even if every couple is available', async () => {
    expect(await pair([[at(3, 0), at(3, 1)]])).toEqual([]);
    const [found] = await pair([[at(3, 0), at(3, 2)]]);
    expect(found!.sessions.map(s => s.start).sort((a, b) => a - b)).toEqual([at(3, 0), at(3, 1)]);
    const trio = (hours: number) => {
      const free: Span[] = [[at(3, 0), at(3, hours)]];
      return generate(round({ A: { ...teach('math', 'law'), free }, B: { ...teach('art', 'math'), free }, C: { ...teach('law', 'art'), free } }));
    };
    expect(await trio(2)).toEqual([]);
    expect(await trio(3)).not.toEqual([]);
  });

  it('leaves the margin after the answer deadline and stays inside the horizon', async () => {
    const tutored = (free: Span[]) => generate(round({ V: { ...tutor('math'), free }, A: { needs: [topic('math')], free } }));
    expect(await tutored([[at(2, 0), at(2, 2.9)]])).toEqual([]);
    expect((await tutored([[at(2, 0), at(2, 3)]]))[0]!.sessions[0]!.start).toBe(at(2, 2));
    expect(await tutored([[at(13, 23.5), at(15, 0)]])).toEqual([]);
    expect(await tutored([[at(13, 23), at(15, 0)]])).toHaveLength(1);
  });

  it('skips people whose calendar could not be read and never treats them as free', async () => {
    expect(await pair(open, { free: null })).toEqual([]);
    expect(await pair(open, { free: [] })).toEqual([]);
  });

  it('charges the Caracas week in which each session starts', async () => {
    const [first, second] = [weekOf(now), weekOf(now + 7 * day)];
    // Sunday 23:00 to Monday 02:00 in Caracas.
    const free: Span[] = [[at(6, 15), at(6, 18)]];
    const starts = async (places: Record<string, number>) =>
      (await generate(round({ V: { ...tutor('math'), free }, A: { needs: [topic('math')], free, places } }))).map(c => c.sessions[0]!.start).sort((a, b) => a - b);
    const midnight = at(6, 16);
    const both = await starts({ [first]: 1, [second]: 1 });
    expect([both[0], both.at(-1)]).toEqual([at(6, 15), at(6, 17)]);
    const sunday = await starts({ [first]: 1 });
    expect([sunday[0], sunday.at(-1)]).toEqual([at(6, 15), midnight - hour / 4]);
    const monday = await starts({ [second]: 1 });
    expect([monday[0], monday.at(-1)]).toEqual([midnight, at(6, 17)]);
    expect(await starts({})).toEqual([]);
  });

  it('orders the sessions so that the exchange ends as early as possible', async () => {
    const day5 = [at(5, 0), at(5, 4)] as const;
    const [found] = await generate(round({
      V: { ...tutor('math'), free: [[at(3, 3), at(3, 4)], day5] }, A: { ...teach('art', 'math'), free: [[at(3, 0), at(3, 4)], day5] },
      B: { ...teach('law', 'art'), free: [[at(3, 0), at(3, 1)], day5] },
    })).then(list => list.filter(c => c.sessions.length === 2));
    expect(found!.sessions.map(s => s.start)).toEqual([at(3, 3), at(3, 0)]);
  });

  it('offers alternatives on different days under one key', async () => {
    const free = [3, 4, 5].map(days => [at(days, 0), at(days, 3)] as const);
    const found = await generate(round({ V: { ...tutor('math'), free }, A: { needs: [topic('math')], free } }));
    expect(new Set(found.map(c => c.exchangeKey)).size).toBe(1);
    expect(found.map(c => c.sessions[0]!.start)).toEqual([at(3, 0), at(4, 0), at(5, 0), at(3, 2), at(4, 2), at(5, 2)]);
  });
});

describe('BM-03 · order', () => {
  const quality = async (needed: string | null, reputation?: number | null, free = open) =>
    (await generate(round({ V: { ...tutor('math'), reputation, free }, A: { needs: [topic('math', [], needed)], free } })))[0]!;

  it('raises a closer evaluation, but not one that is over before the session', async () => {
    const [none, far, near, past] = await Promise.all([null, '2027-01-09', '2027-01-01', '2026-12-30'].map(date => quality(date)));
    expect(near!.quality).toBeGreaterThan(far!.quality);
    expect(far!.quality).toBeGreaterThan(none!.quality);
    expect(past!.quality).toBe(none!.quality);
    expect(past!.components[0]!.urgency).toBe(0);
    // The first available session is on December 31.
    expect((await quality('2026-12-31')).components[0]!.urgency).toBeGreaterThan(near!.components[0]!.urgency);
  });

  it('picks the most useful subject between two people, whatever their order', async () => {
    const needs = [topic('art', [], '2027-01-02'), topic('law', [], '2026-12-20'), topic('math')];
    for (const list of [needs, needs.toReversed()]) {
      const found = await generate(round({ V: { ...tutor('math'), offers: ['law', 'math', 'art'].map(s => topic(s)) }, A: { needs: list } }));
      expect(new Set(found.map(c => c.sessions[0]!.subjectId))).toEqual(new Set(['art']));
    }
  });

  it('keeps missing reputation as missing data and not as the lowest rating', async () => {
    const [missing, worst, top] = await Promise.all([undefined, 1, 5].map(value => quality('2027-01-01', value)));
    expect(missing!.components[0]!.reputation).toBeNull();
    expect(worst!.components[0]!.reputation).toBe(0);
    expect(worst!.quality).toBeLessThan(missing!.quality);
    expect(top!.quality).toBeGreaterThan(missing!.quality);
  });

  it('gives the same IDs in the same order whatever the order of the profiles', async () => {
    const input = round({
      A: teach('math', 'art'), B: { ...teach('art', 'math'), needs: [topic('math', [], '2027-01-01')] }, C: teach('art', 'math'), V: tutor('math'),
    });
    const found = await generate(input);
    expect(found.map(c => c.id)).toEqual(found.map(c => c.id).toSorted());
    expect(new Set(found.map(c => c.id)).size).toBe(found.length);
    expect(found[0]!.sessions.some(s => s.learnerId === 'B')).toBe(true);
    expect(await generate({ ...input, profiles: input.profiles.toReversed() })).toEqual(found);
  });
});

describe('BM-03 · review of PR 46', () => {
  const matched = async (input: MatchingInput) => {
    const byId = new Map(input.profiles.map(p => [p.id, p]));
    return selectRound((await generate(input)).map(c => optionFor(c, byId)), input.roster).matchedParticipants;
  };

  it('offers the last start of a window, so that two learners fit with one tutor', async () => {
    const math = { needs: [topic('math')], places: 2 };
    const input = round({
      V: { ...tutor('math'), free: [[at(3, 3), at(3, 5)]], places: 2 },
      A: { ...math, free: [[at(3, 3.5), at(3, 5)]] }, B: { ...math, free: [[at(3, 3), at(3, 4)]] },
    });
    expect(await matched(input)).toBe(3);
  });

  it('does not spend the limit of edges on couples without a common hour', async () => {
    const [thursday, friday, saturday] = [3, 4, 5].map(days => [[at(days, 3), at(days, 6)]] as Span[]);
    for (const size of [23, 24, 40]) {
      const crowd = Array.from({ length: size }, (_, i) => [
        ['L' + i, { needs: [topic('math', [], '2027-01-01')], free: friday }],
        ['T' + i, { ...tutor('math'), free: saturday }],
      ] as const).flat();
      const input = round({
        A: { offers: [topic('math', ['t1'])], needs: [topic('law')], free: thursday },
        B: { ...teach('art', 'math'), free: thursday }, C: { ...teach('law', 'art'), free: thursday }, ...Object.fromEntries(crowd),
      });
      expect(edges(await generate(input))).toEqual(['cycle A>B:math B>C:art C>A:law']);
    }
  });

  it('chooses the subject that is still useful at the hour of the session', async () => {
    const needs = [topic('art', [], '2026-12-29'), topic('math', [], '2027-01-02')];
    for (const list of [needs, needs.toReversed()]) {
      const [found] = await generate(round({ V: { ...tutor('art'), offers: [topic('art'), topic('math')] }, A: { needs: list } }));
      expect(found!.sessions[0]!.subjectId).toBe('math');
      expect(found!.quality).toBe(764);
    }
  });

  it('breaks a tie between subjects without looking at the order of the profile', async () => {
    const needs = [topic('law'), topic('art')];
    for (const list of [needs, needs.toReversed()]) {
      const [found] = await generate(round({ V: { ...tutor('art'), offers: [topic('law'), topic('art')] }, A: { needs: list } }));
      expect(found!.sessions[0]!.subjectId).toBe('art');
    }
  });

  it('ranks a need by the hours that remain, not by a date that no session can meet', async () => {
    const learner = (neededBy: string) => ({ needs: [topic('math', [], neededBy)] });
    for (const people of [{ A: learner('2026-12-29'), B: learner('2027-01-02') }, { B: learner('2026-12-29'), A: learner('2027-01-02') }]) {
      const [first] = await generate(round({ V: tutor('math'), ...people }));
      expect(first!.components[0]!.urgency).toBeGreaterThan(0);
    }
  });

  it('prefers finishing earlier and uses quality only to break a tie', async () => {
    const gap = (days: number): Span => [at(days, 3), at(days, 4)];
    const found = await generate(round({
      V: { ...tutor('math'), free: [gap(2), gap(4)] }, A: { ...teach('art', 'math'), free: [gap(2), gap(3), gap(4)] },
      B: { needs: [topic('art', [], '2026-12-30')], free: [gap(2), gap(3)] },
    }));
    expect(found.find(c => c.sessions.length === 2)!.sessions.map(s => s.start)).toEqual([at(2, 3), at(3, 3)]);
  });

  it('gives the earlier hour to the need that expires first, whatever the IDs', async () => {
    const free: Span[] = [[at(2, 3), at(2, 4)], [at(3, 3), at(3, 4)]];
    const urgent = { offers: [topic('math')], needs: [topic('art', [], '2026-12-30')], free };
    const other = { offers: [topic('art')], needs: [topic('math')], free };
    const found = await Promise.all([{ A: urgent, B: other }, { A: other, B: urgent }].map(people => generate(round(people))));
    for (const [first] of found) {
      expect(first!.sessions.find(s => s.subjectId === 'art')!.start).toBe(at(2, 3));
      expect(first!.quality).toBe(found[0]![0]!.quality);
    }
  });

  // Everyone shares one window. Each session needs its own hour of the tutor.
  const shared = (minutes: number, free: Span[], learners: number) => {
    const common = { minutes, free, places: learners };
    return round({
      V: { ...tutor('math'), ...common },
      ...Object.fromEntries(Array.from({ length: learners }, (_, i) => ['L' + i, { needs: [topic('math')], ...common }])),
    });
  };

  it.each([
    [60, 7, [3, 4, 5, 6]],
    [45, 6, [3, 3.75, 4.5, 5.25]],
  ])('offers consecutive sessions of %i minutes, so that four learners fit with one tutor', async (minutes, end, starts) => {
    const input = shared(minutes, [[at(3, 3), at(3, end)]], 4);
    const byId = new Map(input.profiles.map(p => [p.id, p]));
    const round4 = selectRound((await generate(input)).map(c => optionFor(c, byId)), input.roster);
    expect(round4).toMatchObject({ solution: 'optimal', matchedParticipants: 5 });
    expect(round4.selected).toHaveLength(4);
    // One slot of the tutor per learner, and none of them overlap.
    const taught = round4.selected.map(o => o.members.find(m => m.id === 'V')!.slots[0]![0]).sort((a, b) => a - b);
    expect(taught).toEqual(starts.map(hours => at(3, hours)));
  });

  it.each([
    [60, 6.5, [3.25, 4.25], [5.25, 6.25], [3.25, 4.25, 5.25]],
    [45, 6, [3.25, 4], [4.75, 5.5], [3.25, 4, 4.75]],
  ])('keeps the only start of %i minutes that fits between two learners with less time', async (minutes, end, b, c, starts) => {
    const hours = ([from, to]: number[]): Span[] => [[at(3, from!), at(3, to!)]];
    const learner = (free: Span[]) => ({ needs: [topic('math')], minutes, places: 3, free });
    const input = round({
      V: { ...tutor('math'), minutes, places: 3, free: hours([3, end]) }, A: learner(hours([3, end])), B: learner(hours(b)), C: learner(hours(c)),
    });
    const byId = new Map(input.profiles.map(p => [p.id, p]));
    const { selected } = selectRound((await generate(input)).map(x => optionFor(x, byId)), input.roster);
    const taught = selected.map(o => o.members.find(m => m.id === 'V')!.slots[0]![0]).sort((x, y) => x - y);
    expect(taught).toEqual(starts.map(hour => at(3, hour)));
  });

  it('continues without gaps after the learner with the least time', async () => {
    const wide: Span[] = [[at(3, 3), at(3, 7.25)]];
    const learner = { needs: [topic('math')], places: 4, free: wide };
    // Only 11:15, 12:15, 13:15 and 14:15 fit everybody.
    expect(await matched(round({
      V: { ...tutor('math'), places: 4, free: wide }, A: learner, B: learner, C: learner, D: { ...learner, free: [[at(3, 3.25), at(3, 4.25)]] },
    }))).toBe(5);
  });

  it('offers consecutive pairs too, so that one person fits four exchanges of two sessions', async () => {
    const common = { free: [[at(3, 3), at(3, 11)]] as Span[], places: 4 };
    const input = round({
      H: { ...teach('math', 'art'), ...common },
      ...Object.fromEntries(['A', 'B', 'C', 'D'].map(id => [id, { ...teach('art', 'math'), ...common }])),
    });
    expect(await matched(input)).toBe(5);
  });

  it('keeps both ends of a window that is not a whole number of sessions, and fills up to the limit', async () => {
    const found = await generate(shared(60, [[at(3, 3), at(3, 7.5)]], 1));
    const starts = found.map(c => c.sessions[0]!.start).sort((a, b) => a - b);
    expect(starts).toHaveLength(limits.schedules);
    for (const hours of [3, 4, 5, 6, 6.5]) expect(starts).toContain(at(3, hours));
  });

  it('keeps the last start when more sessions fit than the limit allows', async () => {
    const found = await generate(shared(60, [[at(3, 3), at(3, 11)]], 1));
    expect(found.map(c => c.sessions[0]!.start).sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 10].map(hours => at(3, hours)));
  });
});

describe('BM-03 · against an independent search', () => {
  // Small deterministic generator, so a failure can be repeated.
  const random = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };

  it('returns exactly the exchanges that have some valid schedule', async () => {
    let feasible = 0;
    let impossible = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const next = random(seed);
      const pick = <T,>(list: T[]) => list[Math.floor(next() * list.length)]!;
      const span = (): Span => {
        const start = at(pick([3, 4]), pick([0, 0.5, 1, 1.25]));
        return [start, start + pick([1, 1.5, 2, 3]) * hour];
      };
      const names = ['A', 'B', 'C', 'D', 'V'];
      const input = round(Object.fromEntries(names.map(id => [id, {
        ...(id === 'V' ? tutor(pick(['m', 'n'])) : teach(pick(['m', 'n', 'o']), pick(['m', 'n', 'o']))),
        modalities: pick([['online'], ['in_person'], ['online', 'in_person']]), campuses: ['x'], free: [span()], at: { x: [span()] },
      }])));
      const byId = new Map(input.profiles.map(p => [p.id, p]));
      const linked = (a: string, b: string) => b !== 'V' && a !== b &&
        byId.get(a)!.offers[0]!.subjectId === byId.get(b)!.needs[0]!.subjectId;
      const possible = (a: string, b: string, start: number) => [null, 'x'].some(campus =>
        [a, b].every(id => byId.get(id)!.modalities.includes(campus ? 'in_person' : 'online') &&
          input.venues.get(id)!.get(campus)!.some(([from, to]) => from <= start && start + hour <= to)));
      const grid = [3, 4].flatMap(days => Array.from({ length: 20 }, (_, i) => at(days, i / 4)));
      const schedulable = (legs: [string, string][], used: number[] = []): boolean => !legs.length || grid.some(start =>
        used.every(other => Math.abs(other - start) >= hour) && possible(...legs[0]!, start) && schedulable(legs.slice(1), [...used, start]));
      const expected: string[] = [];
      const consider = (kind: string, legs: [string, string][]) => {
        if (!legs.every(([a, b]) => linked(a, b))) return;
        if (schedulable(legs)) expected.push(kind + legs.map(leg => leg.join('>')).join(' '));
        else impossible++;
      };
      for (const a of names) {
        for (const b of names) {
          if (a === b) continue;
          if (a === 'V') consider('chain', [[a, b]]);
          else if (a < b && b !== 'V') consider('cycle', [[a, b], [b, a]]);
          for (const c of names) {
            if (c === a || c === b) continue;
            if (a === 'V') consider('chain', [[a, b], [b, c]]);
            else if (a < b && a < c && b !== 'V' && c !== 'V') consider('cycle', [[a, b], [b, c], [c, a]]);
          }
        }
      }
      const found = await generate(input);
      for (const candidate of found) {
        expect(venueFits(optionFor(candidate, byId), input.venues)).toBe(true);
        const slots = candidate.sessions.map(s => s.start).sort((a, b) => a - b);
        expect(slots.every((start, i) => !i || start - slots[i - 1]! >= hour)).toBe(true);
      }
      expect([...new Set(found.map(c => c.kind + c.sessions.map(s => s.teacherId + '>' + s.learnerId).join(' ')))].sort()).toEqual(expected.sort());
      feasible += expected.length;
    }
    // Both answers must appear often enough for the comparison to mean something.
    expect(feasible).toBeGreaterThan(30);
    expect(impossible).toBeGreaterThan(30);
  });
});

describe('BM-03 · large rounds', () => {
  const crowd = (size: number) => round(Object.fromEntries(Array.from({ length: size }, (_, i) => ['p' + String(i).padStart(3, '0'),
    teach('s' + (i % 3), 's' + ((i + 1) % 3))])));

  it('keeps some exchange for everyone when it has to leave exchanges out', async () => {
    const found = await generate(crowd(90));
    const keys = new Map(found.map(c => [c.exchangeKey, c]));
    expect(keys.size).toBeLessThanOrEqual(90 * limits.exchangesPerPerson);
    expect(new Set(found.flatMap(c => c.sessions.map(s => s.teacherId))).size).toBe(90);
  });

  it('gives an option to every learner of a tutor who is over the limit', async () => {
    const learners = Array.from({ length: 30 }, (_, i) => 'L' + i);
    const found = await generate(round({ V: tutor('math'), ...Object.fromEntries(learners.map(id => [id, { needs: [topic('math')] }])) }));
    expect(new Set(found.map(c => c.sessions[0]!.learnerId))).toEqual(new Set(learners));
  });

  it('keeps the best tutors of a learner even if those tutors have more urgent learners', async () => {
    const urgent = Array.from({ length: 30 }, (_, i) => ['L' + i, { needs: [topic('math', [], '2027-01-01')] }] as const);
    const found = await generate(round({ V: tutor('math'), ...Object.fromEntries(urgent), A: teach('art', 'math'), B: { needs: [topic('art')] } }));
    expect(edges(found)).toContain('chain V>A:math A>B:art');
  });

  it('puts first the exchanges that share nobody, so a search cut short still covers people', async () => {
    const covered = new Set<string>();
    for (const { sessions } of await generate(crowd(90))) {
      const members = new Set(sessions.flatMap(s => [s.teacherId, s.learnerId]));
      if ([...members].some(id => covered.has(id))) break;
      for (const id of members) covered.add(id);
    }
    expect(covered.size).toBeGreaterThan(60);
  });

  it('stops when the lease is lost', async () => {
    const clock = performance.now.bind(performance);
    let shift = 0;
    performance.now = () => clock() + (shift += 11_000);
    try {
      await expect(generate({ ...crowd(30), renew: () => Promise.resolve(false) })).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    } finally {
      performance.now = clock;
    }
  });
});
