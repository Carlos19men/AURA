import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { selectRound } from '../../dist/boomerang/rounds/selection.js';
import { planRound, planRoundForJob } from '../../dist/boomerang/rounds/plan.js';
import { checkedSelection, optimizeRound, solverInput } from '../../dist/boomerang/rounds/optimizer.js';

const capacity = (ids, n = 1, priority = '') => new Map([...ids].map(id => [id, {
  queuePriority: priority.includes(id), remaining: new Map([['a', n], ['b', 1]]),
}]));
const option = (id, ids, start, quality = 1, exchangeKey = id, week = 'a') => ({
  id, quality, exchangeKey,
  members: [...ids].map(id => ({ id, slots: [[start, start + 60]], weeks: [week] })),
});
const ids = result => result.selected.map(o => o.id);

test('BM-06 · pass only local ordinals, capacity, quality and time to the solver', () => {
  const people = capacity('BA', 2, 'A');
  const candidate = { ...option('private', 'AB', 120, 10), sessions: [{ campusId: 'private' }] };
  candidate.members[0].weeks.push('b', 'a');
  assert.deepEqual(solverInput([candidate], people), {
    people: [{ priority: true, remaining: [2, 1] }, { priority: false, remaining: [2, 1] }],
    options: [{ key: 0, quality: 10, members: [
      { person: 0, weeks: [0, 1], slots: [[120, 180]] }, { person: 1, weeks: [0], slots: [[120, 180]] },
    ] }],
  });
});

test('BM-06 · a solver reply must fit the original indivisible exchanges and weekly limits', () => {
  const people = capacity('ABC', 2, 'C');
  const options = [
    option('a', 'AB', 120, 3, 'same'), option('b', 'AB', 180, 2, 'same'),
    option('c', 'AC', 179), option('d', 'AC', 180), option('e', 'AB', 240),
  ];
  const check = (selected, solution = 'optimal') => checkedSelection({ selected, solution }, options, people);
  for (const invalid of [[], [-1], [7], [0.5], ['0'], [0, 0], [3, 0], [0, 1], [0, 2], [0, 3, 4]]) {
    assert.throws(() => check(invalid), /DEPENDENCY_UNAVAILABLE/);
  }
  assert.throws(() => check([0], 'unknown'), /DEPENDENCY_UNAVAILABLE/);
  assert.throws(() => check([], 'feasible_time_limit'), /PROCESSING_DEADLINE_EXCEEDED/);
  assert.deepEqual(check([0, 3], 'feasible_time_limit'), {
    selected: [options[0], options[3]], matchedParticipants: 3, prioritizedParticipants: 1,
    solution: 'feasible_time_limit', quality: 4,
  });
});

test('BM-06 · distinguish no candidates, loss of lease, timeout and missing CP-SAT', async () => {
  const roster = capacity('AB');
  const windows = new Map([...roster.keys()].map(id => [id, [[0, 450]]]));
  const input = { roster, windows, horizon: [0, 450], responseDeadline: 100, marginMs: 20, now: 10 };
  const lease = { now: () => 10, renew: async () => true };
  const python = process.execPath + '.missing';
  const options = [option('a', 'AB', 120)];
  const empty = await planRoundForJob([], input, lease, python);
  assert.equal(empty.solution, 'optimal');
  assert.deepEqual(empty.selected, []);
  await assert.rejects(planRoundForJob(options, input, lease, python), /DEPENDENCY_UNAVAILABLE/);
  await assert.rejects(planRoundForJob(options, input, { ...lease, renew: async () => false }, python), /STATE_CONFLICT/);
  await assert.rejects(optimizeRound(python, options, roster, async () => {}, 0), /PROCESSING_DEADLINE_EXCEEDED/);
});

const python = process.env.GRUPO2_BENCHMARK_PYTHON;
test('BM-06 · give each independent group a chance when one times out', { skip: !python }, async () => {
  const suite = fileURLToPath(new URL('./solver_test.py', import.meta.url));
  await promisify(execFile)(python, ['-I', '-B', suite], { windowsHide: true, timeout: 60_000 });
});

test('BM-06 · compare CP-SAT to the reference including ties, two weeks and priority', { skip: !python }, async () => {
  const roster = capacity('ABCDEFGH', 1, 'B');
  const windows = new Map([...roster.keys()].map(id => [id, [[0, 500]]]));
  const input = { roster, windows, horizon: [0, 500], responseDeadline: 100, marginMs: 20, now: 10 };
  const options = [
    option('b', 'AC', 120, 1000), option('c', 'AB', 120, 8, 'ab'), option('a', 'AB', 180, 8, 'ab'),
    option('d', 'DEF', 180, 11), option('e', 'DE', 120, 10), option('f', 'GH', 120, 7),
    option('g', 'FG', 240, 3, 'fg', 'b'), option('h', 'FH', 240, 4, 'fh', 'b'),
  ];
  options[3].members[0].slots.push([240, 300]);
  const reference = planRound(options, input);
  assert.deepEqual(ids(reference), ['a', 'd', 'f', 'h']);
  const lease = { now: () => 10, renew: async () => true };
  for (const choices of [options, options.toReversed()]) {
    assert.deepEqual(await planRoundForJob(choices, input, lease, python), reference);
  }
  let calls = 0;
  await assert.rejects(planRoundForJob(options, input, { ...lease, renew: async () => ++calls === 1 }, python), /STATE_CONFLICT/);
});

test('BM-06 · reproduce 528 alternatives per group and certify the capacity bound', { skip: !python }, async () => {
  const { CycleMatcher } = await import('../../dist/boomerang/matching/matcher.js');
  const { optionFor, weekOf } = await import('../../dist/boomerang/rounds/candidates.js');
  const hour = 3600_000, day = 24 * hour, now = Date.parse('2026-12-28T12:00:00Z');
  const subject = (subjectId, topicIds = []) => ({ subjectId, topicIds, neededBy: null });
  const weeks = [0, 7, 14].map(d => weekOf(now + d * day));
  for (const groups of [1, 25]) {
    const profiles = Array.from({ length: 20 * groups }, (_, i) => {
      const group = Math.floor(i / 20), n = i % 20;
      const math = 'm' + group, art = 'a' + group;
      return {
        id: 'p' + String(i).padStart(3, '0'), version: 1, minutes: 60, maximum: 3, role: 'exchange',
        modalities: ['online'], campuses: [], priority: false,
        offers: [n < 10 ? subject(math, n < 4 ? ['a'] : []) : subject(art)],
        needs: [n < 10 ? subject(art) : subject(math, n < 13 ? ['b'] : ['a'])],
      };
    });
    const people = new Map(profiles.map(p => [p.id, p]));
    const windows = new Map(profiles.map(p => [p.id, Array.from({ length: 6 }, (_, i) =>
      [now + (3 + i) * day + 2 * hour, now + (3 + i) * day + 8 * hour])]));
    const input = {
      profiles, windows, venues: new Map(profiles.map(p => [p.id, new Map([[null, windows.get(p.id)]])])),
      roster: new Map(profiles.map(p => [p.id, { queuePriority: false, remaining: new Map(weeks.map(w => [w, 3])) }])),
      horizon: [now, now + 14 * day], responseDeadline: now + 2 * day, marginMs: 2 * hour, now, renew: async () => true,
    };
    const start = performance.now();
    const options = (await new CycleMatcher().generate(input)).map(p => optionFor(p, people));
    const ready = performance.now();
    const result = await planRoundForJob(options, input, { now: () => now, renew: input.renew }, python);
    const optimizationMs = performance.now() - ready;
    // 10 x 10 possible pairs minus 4 x 3 topic mismatches, six days each.
    // Each person has at most three places in week one and two starts in week two.
    assert.equal(options.length, groups * 528);
    assert.equal(result.solution, 'optimal');
    assert.equal(result.matchedParticipants, profiles.length);
    assert.equal(result.selected.length, groups * 50);
    assert.equal(result.quality, groups * 50 * 375);
    assert.ok(optimizationMs < 600_000);
    console.info('BM-06', { seed: 0, people: profiles.length, options: options.length, generationMs: ready - start, optimizationMs });
  }
});

test('BM-04 · use the latest windows and leave time to confirm every session in a proposal', () => {
  const roster = capacity('ABCDE', 2);
  const windows = new Map([...roster.keys()].map(id => [id, [[0, 500]]]));
  windows.set('C', [[300, 500]]);
  windows.set('D', []);
  windows.set('E', null);
  const input = { roster, windows, horizon: [0, 450], responseDeadline: 100, marginMs: 20, now: 10 };
  const options = [
    option('early', 'AB', 119), option('ok', 'AB', 120), option('outside', 'AB', 391),
    option('busy', 'AC', 120), option('closed', 'BD', 250), option('failed', 'AE', 260),
    option('paused', 'AF', 270), option('last', 'BC', 390),
  ];
  const result = planRound(options, input);
  assert.deepEqual(ids(planRound([option('outside', 'AB', 391)], input)), []);
  assert.deepEqual(ids(planRound([option('edge', 'AB', 390)], input)), ['edge']);
  assert.deepEqual(ids(result), ['last', 'ok']);
  assert.equal(result.matchedParticipants, 3);
  assert.equal(result.skippedCalendarUnavailable, 1);
  assert.equal(result.eligibleParticipants, 5);
  assert.throws(() => planRound(options, { ...input, now: 100 }), /STATE_CONFLICT/);
  assert.throws(() => planRound(options, { ...input, marginMs: -1 }), /INVALID_OR_INSUFFICIENT_INPUT/);
  assert.throws(() => planRound(options, { ...input, windows: null }), /DEPENDENCY_UNAVAILABLE/);
  assert.throws(() => planRound([], { ...input, windows: new Map() }), /DEPENDENCY_UNAVAILABLE/);
  assert.deepEqual(ids(planRound([], { ...input, roster: new Map(), windows: new Map() })), []);
  assert.deepEqual(ids(planRound(options, { ...input, windows: new Map([['A', []]]) })), []);
});

test('BM-04 · prune independent choices without losing coverage or reporting a timeout', () => {
  const members = Array.from({ length: 48 }, (_, i) => 'user-' + i);
  const options = Array.from({ length: 24 }, (_, i) => option('pair-' + i, members.slice(i * 2, i * 2 + 2), 120));
  let ticks = 0;
  const result = selectRound(options, capacity(members), { now: () => ticks++, budgetMs: 200 });
  assert.equal(result.matchedParticipants, 48);
  assert.equal(result.solution, 'optimal');
});

test('BM-04 · prove the optimum for 120 schedules of eight people within a fixed search budget', () => {
  // Four exchanges, each with 30 equivalent schedules. A time budget measured
  // in clock reads makes this a deterministic regression test on slow machines.
  const options = ['AB', 'CD', 'EF', 'GH'].flatMap((pair, i) =>
    Array.from({ length: 30 }, (_, n) => option(pair + '-' + String(n).padStart(2, '0'), pair, n * 60, i + 1, pair)));
  let ticks = 0;
  const result = selectRound(options.toReversed(), capacity('ABCDEFGH', 2, 'ACE'), {
    now: () => ticks++, budgetMs: 1500,
  });
  assert.equal(result.solution, 'optimal');
  assert.equal(result.matchedParticipants, 8);
  assert.equal(result.prioritizedParticipants, 3);
  assert.equal(result.quality, 10);
  assert.deepEqual(ids(result), ['AB-00', 'CD-00', 'EF-00', 'GH-00']);
});

test('BM-04 · certify 120 interleaved schedules with three places per person and week', () => {
  // BM-03 order, reduced to one overlapping slot per day. People 0 and 1
  // each appear in eight exchanges but can use only three days plus two.
  const groups = [
    ['14', '35', '26', '07'], ['04', '16', '37', '25'], ['014', '27', '36'],
    ['016', '34'], ['17', '06', '24'], ['05'], ['017'], ['15'], ['015'],
  ];
  const people = capacity('01234567', 3);
  for (const person of people.values()) person.remaining.set('b', 3);
  const options = [];
  for (const group of groups) {
    for (let day = 0; day < 6; day++) {
      for (const key of group) {
        options.push(option(String(options.length).padStart(3, '0'), key, day * 60, 375, key, day < 4 ? 'a' : 'b'));
      }
    }
  }
  let ticks = 0;
  const result = selectRound(options, people, { now: () => ticks++, budgetMs: 5000 });
  assert.equal(options.length, 120);
  assert.equal(result.solution, 'optimal');
  assert.equal(result.matchedParticipants, 8);
  assert.equal(result.selected.length, 17);
  assert.equal(result.quality, 6375);
});

// Chains from BM-03. A pair needs one lesson, a trio needs two consecutive
// lessons. The middle person is busy for both. Each key has six schedules.
function chains(layers, sixDays = false) {
  const choices = [];
  for (const layer of layers) {
    for (let turn = 0; turn < 6; turn++) {
      for (const key of layer) {
        const starts = key.length === 2 ? [0, 300, 150, 75, 225, 30] : [0, 240, 120, 60, 180, 30];
        const start = sixDays ? turn * 1440 : starts[turn];
        const id = String(choices.length).padStart(3, '0');
        const choice = option(id, key, start, 375, key, sixDays && turn >= 4 ? 'b' : 'a');
        if (key.length === 3) {
          const second = [start + 60, start + 120];
          choice.members[1].slots.push(second);
          choice.members[2].slots = [second];
        }
        choices.push(choice);
      }
    }
  }
  return choices;
}

const twoTutors = [
  ['136', '02'], ['035', '127'], ['03', '124'], ['026', '134'], ['036', '12'],
  ['034', '126'], ['027', '13'], ['137', '025'], ['037', '125'], ['135', '024'],
];

function checkChains(choices, limit, covered, exchanges, quality = 375 * exchanges) {
  const people = capacity('01234567', limit);
  for (const person of people.values()) person.remaining.set('b', limit);
  let ticks = 0;
  const result = selectRound(choices, people, { now: () => ticks++, budgetMs: 6000 });
  assert.equal(choices.length, 120);
  assert.equal(result.solution, 'optimal');
  assert.equal(result.matchedParticipants, covered);
  assert.equal(result.selected.length, exchanges);
  assert.equal(result.quality, quality);
}

test('BM-04 · two tutors each have three weekly places and two days in the next week', () => {
  checkChains(chains(twoTutors, true), 3, 8, 10);
});

test('BM-04 · schedule both legs of a chain and reconsider overlapping alternatives', () => {
  checkChains(chains(twoTutors), 5, 8, 8);
});

test('BM-04 · covering every learner permits only one urgent lesson in four chains', () => {
  const choices = chains(twoTutors);
  for (const choice of choices) {
    if (choice.exchangeKey.endsWith('4')) choice.quality = 611;
  }
  checkChains(choices, 2, 8, 4, 611 + 3 * 375);
});

test('BM-04 · five tutors competing for four places cannot all be matched', () => {
  const layers = [
    ['16', '45'], ['35', '06'], ['257', '46'], ['467', '05'], ['267', '15'], ['367', '25'],
    ['057', '26'], ['457', '36'], ['067'], ['157'], ['167'], ['357'],
  ];
  checkChains(chains(layers), 2, 7, 4);
  checkChains(chains(layers), 5, 8, 9);
});

test('BM-04 · an exchange can avoid a full participant through another schedule', () => {
  const people = capacity('ABCD', 2);
  people.get('A').remaining.set('a', 1);
  const choices = [
    option('1', 'AB', 0), option('2', 'CD', 0),
    option('3', 'AC', 60, 1, 'shared'), option('4', 'BD', 60, 1, 'shared'),
  ];
  assert.deepEqual(ids(selectRound(choices, people)), ['1', '2', '4']);
});

test('BM-04 · a complete matching can still improve on quality or add another week', () => {
  const people = capacity('ABCD', 1, 'AD');
  const choices = [
    option('a', 'AB', 0, 1, 'pair'), option('b', 'CD', 0, 2), option('c', 'BC', 60, -1),
    option('d', 'AB', 60, 2.5, 'pair'), option('e', 'AD', 120, 0.75, 'extra', 'b'),
    option('f', 'AD', 180, 0.75, 'extra', 'b'),
  ];
  const result = selectRound(choices, people);
  assert.deepEqual(ids(result), ['b', 'd', 'e']);
  assert.equal(result.quality, 5.25);
});

test('BM-04 · revisit earlier schedules when the only slot for a later exchange is blocked', () => {
  const choices = [
    option('a1', 'AB', 0, 1, 'AB'), option('a2', 'AB', 60, 1, 'AB'),
    option('b1', 'CD', 0, 1, 'CD'), option('b2', 'CD', 60, 1, 'CD'),
    option('c', 'AE', 0, 1), option('d', 'CF', 0, 1),
  ];
  assert.deepEqual(ids(selectRound(choices, capacity('ABCDEF', 2))), ['a2', 'b2', 'c', 'd']);
});

test('BM-04 · cap quality by the available places even for distinct exchanges', () => {
  const pairs = ['AB', 'CD', 'EF', 'GH', 'AC', 'BD', 'EG', 'FH'];
  const options = Array.from({ length: 120 }, (_, i) =>
    option(String(i).padStart(3, '0'), pairs[i % pairs.length], 60 * i, 0.5));
  let ticks = 0;
  const result = selectRound(options, capacity('ABCDEFGH'), { now: () => ticks++, budgetMs: 200 });
  assert.equal(result.solution, 'optimal');
  assert.deepEqual(ids(result), ['000', '001', '002', '003']);
});

test('BM-04 · do not merge schedules that charge different weeks or cover different people', () => {
  const choices = [
    option('a', 'AB', 0, 2, 'pair'), option('b', 'AB', 60, 2, 'pair', 'b'),
    option('c', 'AC', 120, 2, 'chain'), option('d', 'ACD', 180, 2, 'chain'),
  ];
  assert.deepEqual(ids(selectRound(choices, capacity('ABCD'))), ['b', 'd']);
});

test('BM-04 · a long search yields, renews the lease, and stops when the reservation is lost', async () => {
  const roster = capacity('AB');
  const windows = new Map([...roster.keys()].map(id => [id, [[0, 50000]]]));
  const input = { roster, windows, horizon: [0, 50000], responseDeadline: 20000, marginMs: 20, now: 0 };
  const options = Array.from({ length: 300 }, (_, i) => option(String(i), 'AB', 20100, i));
  let time = 0;
  let renewals = 0;
  const lease = { now: () => time, renew: async () => { renewals++; return true; } };
  setImmediate(() => { time = 10000; });
  const result = await planRoundForJob(options, input, lease);
  assert.deepEqual(ids(result), ['299']);
  assert.ok(renewals >= 2);
  await assert.rejects(planRoundForJob(options, input, { ...lease, renew: async () => false }), /STATE_CONFLICT/);
  setImmediate(() => { time = input.responseDeadline; });
  await assert.rejects(planRoundForJob(options, input, lease), /STATE_CONFLICT/);
});

test('BM-04 · a proposal with overlapping slots for one member is invalid even when considered alone', () => {
  const bad = option('bad', 'ABC', 0);
  bad.members[0].slots.push([45, 105]);
  assert.throws(() => selectRound([bad], capacity('ABC')), /INVALID_ROUND_OPTION/);
  bad.members[0].slots[1] = [60, 120];
  assert.deepEqual(ids(selectRound([bad], capacity('ABC'))), ['bad']);
});

test('BM-04 · coverage beats priority, priority beats quality, stable ID breaks ties', () => {
  const people = capacity('ABCDEF', 1, 'D');
  const options = [
    option('best-quality', 'ABC', 0, 99), option('priority', 'ABD', 0, 3),
    option('alt', 'ACD', 0, 4), option('tie', 'ACD', 0, 4),
  ];
  assert.deepEqual(ids(selectRound(options, people)), ['alt']);
  assert.deepEqual(ids(selectRound(options.toReversed(), people)), ['alt']);
  options.push(option('other', 'EF', 0));
  assert.deepEqual(ids(selectRound(options, people)), ['alt', 'other']);
  const pairs = [option('AC', 'AC', 0), option('BF', 'BF', 0), options[1]];
  assert.deepEqual(ids(selectRound(pairs, people)), ['AC', 'BF']);
});

test('BM-06 · personal overlap, weekly quotas, alternatives and distinct people', () => {
  const people = capacity('ABCDE', 2, 'A');
  const choices = [
    option('1', 'AB', 0, 2), option('2', 'AC', 60), option('3', 'AD', 30, 50),
    option('4', 'AE', 500, 1, '4', 'b'), option('5', 'AB', 60, 1, '1'),
  ];
  const result = selectRound(choices, people);
  assert.deepEqual(ids(result), ['1', '2', '4']);
  assert.equal(result.matchedParticipants, 4);
  assert.equal(result.prioritizedParticipants, 1);
  assert.equal(result.quality, 4);
  assert.equal(result.solution, 'optimal');
  assert.deepEqual(ids(selectRound([choices[0], choices[4]], people)), ['1']);
  assert.deepEqual(ids(selectRound(choices, capacity('ABCDE'))), ['3', '4']);
});

test('BM-06 · empty is optimal, incomplete proof is feasible, timeout without an incumbent fails', () => {
  const people = capacity('ABC');
  assert.deepEqual(selectRound([], people), {
    solution: 'optimal', matchedParticipants: 0, prioritizedParticipants: 0, quality: 0, selected: [],
  });
  const options = [option('1', 'AB', 0), option('2', 'ABC', 60)];
  let tick = 0;
  const result = selectRound(options, people, { now: () => tick++, budgetMs: 2 });
  assert.deepEqual(ids(result), ['1']);
  assert.equal(result.solution, 'feasible_time_limit');
  assert.throws(() => selectRound(options, people, { now: () => tick++, budgetMs: 1 }), /PROCESSING_DEADLINE_EXCEEDED/);
  assert.throws(() => selectRound([options[0], options[0]], people), /INVALID_ROUND_OPTION/);
  assert.throws(() => selectRound(options, people, { budgetMs: 600_001 }), /ROUND_LIMIT/);
  assert.deepEqual(ids(selectRound(options, capacity('ABC', 0))), []);
});

test('BM-06 · compare the small selector with independent subset enumeration', () => {
  // All sessions are synchronous or disjoint in this fixture, so (person, start) captures every collision.
  const options = [
    option('a', 'AB', 0, 11), option('b', 'CD', 0, 1), option('c', 'ABC', 60, 5),
    option('d', 'AE', 60, 7), option('e', 'CE', 0, 3), option('f', 'DE', 60, 9),
    option('g1', 'BC', 0, 2.5, 'BC'), option('g2', 'BC', 60, 2.5, 'BC'),
    option('h1', 'DE', 0, -1, 'DE'), option('h2', 'DE', 120, -1, 'DE'),
  ];
  for (const limit of [1, 2]) {
    const people = capacity('ABCDE', limit, 'AC');
    const feasible = [];
    for (let mask = 0; mask < 2 ** options.length; mask++) {
      const picked = options.filter((_, i) => mask & (1 << i));
      if (new Set(picked.map(o => o.exchangeKey)).size !== picked.length) continue;
      const members = picked.flatMap(o => o.members);
      if (new Set(members.map(m => m.id + m.slots[0][0])).size !== members.length) continue;
      const names = [...new Set(members.map(m => m.id))];
      if (names.some(id => members.filter(m => m.id === id).length > limit)) continue;
      feasible.push({
        count: names.length, priority: names.filter(id => 'AC'.includes(id)).length,
        quality: picked.reduce((sum, o) => sum + o.quality, 0), ids: picked.map(o => o.id).join(''),
      });
    }
    feasible.sort((a, b) => b.count - a.count || b.priority - a.priority || b.quality - a.quality || a.ids.localeCompare(b.ids));
    assert.equal(ids(selectRound(options.toReversed(), people)).join(''), feasible[0].ids);
  }
});
