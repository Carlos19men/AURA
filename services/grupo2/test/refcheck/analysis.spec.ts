import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalAnalyzer } from '../../src/refcheck/analysis/analysis.js';
import { catalog, type Search } from '../../src/refcheck/analysis/catalog.js';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const entries = Array.from({ length: 20 }, (_, i) => ({ id: `r${i + 1}`, position: i + 1, rawText: `Autor, A. (2020). Obra ${i + 1}.` }));
const none = { find: () => [] };
const analyzer = (crossref: Search) => new LocalAnalyzer(() => new Date(), { ...catalog, crossref, openalex: none });

describe('RC-06 · slow sources', () => {
  it('searches several references at once and keeps their order', async () => {
    let active = 0;
    let most = 0;
    const slow: Search = { find: async ({ title }) => {
      most = Math.max(most, ++active);
      // The first ones take the longest.
      await new Promise(resolve => setTimeout(resolve, 2000 - 90 * Number(title?.split(' ')[1])));
      active--;
      return [];
    } };
    const progress: number[] = [];
    const running = analyzer(slow).analyze(entries, 'auto', n => { progress.push(n); return Promise.resolve(); });
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await running).results.map(result => result.referenceId)).toEqual(entries.map(entry => entry.id));
    expect(most).toBe(6);
    expect(progress).toEqual([10, 20]);
  });

  it('keeps the job alive during a slow call and stops searching once the job is lost', async () => {
    const signals: AbortSignal[] = [];
    const stuck: Search = { find: (_, signal) => new Promise((_resolve, reject) => {
      signals.push(signal);
      signal.addEventListener('abort', () => reject(signal.reason as Error));
    }) };
    let turns = 0;
    const running = analyzer(stuck).analyze(entries, 'auto', () => ++turns < 3 ? Promise.resolve() : Promise.reject(new Error('Another worker has this job')));
    const lost = expect(running).rejects.toThrow('Another worker has this job');
    await vi.advanceTimersByTimeAsync(29_000);
    expect([turns, signals.some(signal => signal.aborted)]).toEqual([2, false]);
    await vi.advanceTimersByTimeAsync(1000);
    await lost;
    await vi.advanceTimersByTimeAsync(60_000);
    expect([turns, signals.length]).toEqual([3, 6]);
  });
});
