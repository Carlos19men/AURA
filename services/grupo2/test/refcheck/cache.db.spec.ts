import { afterAll, beforeEach, expect, it } from 'vitest';
import { Jobs } from '../../src/operations/jobs.js';
import { LookupCache } from '../../src/refcheck/providers/cache.js';
import { NOW, startApp } from '../http/harness.js';

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('G2_TEST_DATABASE_URL must name a disposable database ending in _test');

const { app, clock, close } = await startApp({ env: { GRUPO2_MODE: 'local', DATABASE_URL: url }, doubles: false });
const jobs: Jobs = app.get(Jobs);
const cache = app.get(LookupCache);
const clear = () => jobs.transaction(db => db.$executeRaw`DELETE FROM grupo2.lookup_cache`);
const work = { id: '10.9999/a', url: 'https://doi.org/10.9999/a', titles: ['Obra'], authors: [], years: [2020], container: null, volume: null, pages: null, doi: '10.9999/a', isbns: [] };
const some = (works: unknown[]) => works.length > 0;
const after = (days: number) => new Date(+NOW + days * 86400_000);

beforeEach(async () => { clock.now = NOW; await clear(); });
afterAll(async () => { await clear(); await close(); });

it('RC-06 · keeps a found work for 30 days and an empty answer for one', async () => {
  await cache.put('crossref', 'found', [work]);
  await cache.put('crossref', 'missing', []);
  expect(await cache.get('openalex', 'found', some)).toBeNull();
  clock.now = new Date(+after(1) - 1);
  expect(await cache.get('crossref', 'missing', some)).toEqual({ works: [], fetched: NOW });
  clock.now = after(1);
  expect(await cache.get('crossref', 'missing', some)).toBeNull();
  expect(await cache.get('crossref', 'found', some)).toEqual({ works: [work], fetched: NOW });
  expect(await cache.purge()).toBe(1);
  await cache.put('crossref', 'found', [work]);
  clock.now = after(30);
  expect(await cache.get('crossref', 'found', some)).toMatchObject({ fetched: after(1) });
  // Results that resemble nothing are an absence too, and a new work can appear.
  expect(await cache.get('crossref', 'found', () => false)).toBeNull();
  clock.now = new Date(+after(2) - 1);
  expect(await cache.get('crossref', 'found', () => false)).toMatchObject({ fetched: after(1) });
  clock.now = after(31);
  expect(await cache.get('crossref', 'found', some)).toBeNull();
});
