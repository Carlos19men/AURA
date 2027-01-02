import { execFile } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { setImmediate, setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ProblemException } from '../../shared/problem.js';
import { fits, validatedOptions, type Capacity, type RoundOption } from './selection.js';

const execute = promisify(execFile);
// Keep one copy for the source and compiled Node entry points.
const script = fileURLToPath(new URL('../../../src/boomerang/rounds/solve.py', import.meta.url));
const unavailable = () => new ProblemException('DEPENDENCY_UNAVAILABLE');
const expired = () => new ProblemException('PROCESSING_DEADLINE_EXCEEDED');

// Pass only integer indices, capacities and occupied intervals to a local process.
// Never serialize proposals (which also carry subjects, venues and other details).
export function solverInput(options: readonly RoundOption[], roster: ReadonlyMap<string, Capacity>) {
  const persons = new Map([...roster.keys()].sort().map((id, i) => [id, i]));
  const weeks = [...new Set(options.flatMap(o => o.members.flatMap(m => m.weeks)))].sort();
  const keys = new Map<string, number>();
  const people = [...persons.keys()].map(id => {
    const p = roster.get(id)!;
    return { priority: p.queuePriority, remaining: weeks.map(w => p.remaining.get(w) ?? 0) };
  });
  const choices = options.map(({ exchangeKey, quality, members }) => {
    if (!keys.has(exchangeKey)) keys.set(exchangeKey, keys.size);
    if (!Number.isInteger(quality) || quality < 0 || quality > 1000) throw new Error('INVALID_ROUND_OPTION');
    return { key: keys.get(exchangeKey)!, quality, members: members.map(m => ({
      person: persons.get(m.id)!, weeks: [...new Set(m.weeks.map(w => weeks.indexOf(w)))],
      slots: m.slots.map(([start, end]) => [start, end]),
    })) };
  });
  return { people, options: choices };
}

export function checkedSelection<T extends RoundOption>(
  response: unknown, options: readonly T[], roster: ReadonlyMap<string, Capacity>,
) {
  if (!response || typeof response !== 'object' || !('solution' in response) ||
      !('selected' in response) || !Array.isArray(response.selected)) throw unavailable();
  const { solution, selected: indices } = response;
  if (solution !== 'optimal' && solution !== 'feasible_time_limit') throw unavailable();
  if (!indices.length && solution === 'feasible_time_limit') throw expired();
  // Every option sent to the solver fits individually, so an empty optimum would be invalid.
  if (!indices.length && options.length) throw unavailable();
  const selected: T[] = [];
  const matched = new Set<string>();
  let quality = 0;
  let last = -1;
  for (const index of indices) {
    if (typeof index !== 'number' || !Number.isSafeInteger(index) || index <= last) throw unavailable();
    const option = options[index];
    if (!option || !fits(option, selected, roster)) throw unavailable();
    selected.push(option);
    last = index;
    quality += option.quality;
    for (const { id } of option.members) matched.add(id);
  }
  const prioritizedParticipants = [...matched].filter(id => roster.get(id)?.queuePriority).length;
  return { selected, solution, quality, matchedParticipants: matched.size, prioritizedParticipants };
}

async function runPython(python: string, data: string, deadline: number, guard: () => Promise<void>) {
  if (!isAbsolute(python)) throw unavailable();
  const stop = new AbortController();
  const timeout = AbortSignal.timeout(Math.max(1, Math.floor(deadline - performance.now())));
  const signal = AbortSignal.any([stop.signal, timeout]);
  // No shell, inherited database credentials or Python user packages.
  const task = execute(python, ['-I', script], {
    env: { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP },
    windowsHide: true, signal, maxBuffer: 256 * 1024, encoding: 'utf8',
  });
  task.child.stdin?.on('error', () => stop.abort()).end(data);
  const result = task.then(({ stdout }) => ({ stdout }), () => ({ stdout: '' }));
  try {
    // One renewal at a time. A lost lease also stops the child process.
    while (true) {
      const finished = await Promise.race([result, sleep(10_000, null, { signal, ref: false }).catch(() => null)]);
      if (timeout.aborted || performance.now() >= deadline) throw expired();
      if (stop.signal.aborted) throw unavailable();
      await guard();
      if (finished) {
        try {
          return JSON.parse(finished.stdout) as unknown;
        } catch {
          throw unavailable();
        }
      }
    }
  } finally {
    stop.abort();
  }
}

export async function optimizeRound<T extends RoundOption>(
  python: string, options: readonly T[], roster: ReadonlyMap<string, Capacity>,
  guard: () => Promise<void>, deadline: number,
) {
  await guard();
  const validation = validatedOptions(options);
  let step = validation.next();
  while (!step.done) {
    await setImmediate();
    step = validation.next();
  }
  const candidates = step.value.filter(o => fits(o, [], roster));
  if (!candidates.length) return checkedSelection({ selected: [], solution: 'optimal' }, candidates, roster);
  const input = solverInput(candidates, roster);
  // Leave room for interpreter startup, input parsing and returning the incumbent.
  const budgetMs = Math.floor(deadline - performance.now()) - 5000;
  if (budgetMs <= 0) throw expired();
  const response = await runPython(python, JSON.stringify({ ...input, budgetMs }), deadline, guard);
  return checkedSelection(response, candidates, roster);
}
