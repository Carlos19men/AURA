import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Jobs } from '../../src/operations/jobs.js';
import { IntakeWorker } from '../../src/refcheck/intake/worker.js';
import { LookupCache } from '../../src/refcheck/providers/cache.js';
import { connect, LOOKUPS } from '../../src/refcheck/providers/lookups.js';
import type { OperationId } from '../../src/shared/operations.js';
import { contractError, NOW, startApp, tokenFor } from '../http/harness.js';
import { FakeProviders } from './providers-fake.js';

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('G2_TEST_DATABASE_URL must name a disposable database ending in _test');

const web = new FakeProviders();
const { app, clock, send, close } = await startApp({
  env: { GRUPO2_MODE: 'local', DATABASE_URL: url, REFCHECK_PROVIDERS: 'public' }, doubles: false, limited: false,
  configure: builder => builder.overrideProvider(LOOKUPS).useFactory({ inject: [LookupCache],
    factory: (cache: LookupCache) => connect({ mailto: undefined, openAlexKey: undefined, grobidUrl: undefined }, cache, web.transport) }),
});
const jobs: Jobs = app.get(Jobs);
const worker = app.get(IntakeWorker);
const cache = app.get(LookupCache);
const run = `rc06-${randomUUID()}`;
const day = 86400_000;
const redes = 'Vega, A. M. (2022). Redes del Orinoco. Datos, 4, 10-18.';
const missing = 'Ávila, J. (2018). Colecciones emergentes.';
let student = '';

const get = async (id: OperationId, path: string) => {
  const iat = Math.floor(+clock.now / 1000);
  const reply = await send('GET', path, { authorization: `Bearer ${tokenFor(id, { sub: student, iat, nbf: iat, exp: iat + 120 })}` });
  expect([reply.status, contractError(id, 200, reply.body)]).toEqual([200, null]);
  return reply.body.data;
};
async function audit(...rows: string[]) {
  const iat = Math.floor(+clock.now / 1000);
  const started = await send('POST', '/api/v1/refcheck/auditorias', { 'idempotency-key': randomUUID(),
    authorization: `Bearer ${tokenFor('refcheck_iniciar_auditoria', { sub: student, iat, nbf: iat, exp: iat + 120 })}` },
  { label: null, styleHint: 'auto', source: { kind: 'pasted_references', text: rows.join('\n') } });
  await worker.tick().catch(() => undefined);
  // A job that ran out of time is closed by the next turn of the worker.
  await worker.tick();
  const { statusUrl } = started.body.data as { statusUrl: string };
  return await get('refcheck_consultar_operacion', statusUrl) as { status: string; error: { code: string; retryable: boolean } | null; resultRefs: { url: string }[] };
}
const saved = () => jobs.transaction(db => db.$queryRaw<{ source: string; row: string; days: number }[]>`
  SELECT source, to_jsonb(c)::text AS row, (extract(epoch FROM expires-fetched)/86400)::int AS days FROM grupo2.lookup_cache c ORDER BY source, days`);
const clear = () => jobs.transaction(db => db.$executeRaw`DELETE FROM grupo2.lookup_cache`);

beforeEach(async () => {
  vi.restoreAllMocks();
  clock.now = NOW;
  web.calls.length = 0;
  web.interrupt = () => undefined;
  student = `${run}-${randomUUID()}`;
  await clear();
});
afterAll(async () => {
  await clear();
  await jobs.transaction(async db => {
    await db.$executeRaw`DELETE FROM grupo2.outbox WHERE starts_with(recipient, ${run})`;
    await db.$executeRaw`DELETE FROM grupo2.audits WHERE starts_with(owner, ${run})`;
    await db.$executeRaw`DELETE FROM grupo2.receipts WHERE starts_with(subject, ${run})`;
    await db.$executeRaw`DELETE FROM grupo2.jobs WHERE starts_with(owner, ${run})`;
  });
  await close();
});

describe('RC-06 · audits with real lookups', () => {
  it('publishes each source with its date and reuses saved answers until they expire', async () => {
    const { resultRefs: [ref] } = await audit(redes, missing);
    const page = await get('refcheck_listar_referencias', `${ref!.url}/referencias`) as { items: { status: string; matchedRecord: { retrievedAt: string; url: string } | null }[] };
    expect(page.items.map(item => item.status)).toEqual(['verified', 'not_found']);
    expect(page.items[0]!.matchedRecord).toMatchObject({ retrievedAt: NOW.toISOString(), url: 'https://doi.org/10.9999/red' });
    expect(web.calls).toHaveLength(3);

    const rows = await saved();
    expect(rows.map(({ source, days }) => [source, days])).toEqual([['crossref', 1], ['crossref', 30], ['openalex', 1]]);
    expect(JSON.stringify(rows)).not.toMatch(/Ávila|emergentes|rc06-/);

    student = `${run}-${randomUUID()}`;
    await audit(redes, missing);
    expect(web.calls).toHaveLength(3);

    clock.now = new Date(+NOW + day);
    student = `${run}-${randomUUID()}`;
    await audit(redes, missing);
    expect(web.calls.slice(3).map(call => call.hostname).sort()).toEqual(['api.crossref.org', 'api.openalex.org']);
    clock.now = new Date(+NOW + 30 * day);
    await cache.purge();
    expect(await saved()).toEqual([]);
  });

  it('fails the audit when an index stays down, publishes nothing and says so', async () => {
    vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    web.interrupt = target => target.hostname.includes('openalex') ? new Response('', { status: 403 }) : undefined;
    const job = await audit(redes, missing);
    expect(job).toMatchObject({ status: 'failed', resultRefs: [], error: { code: 'DEPENDENCY_UNAVAILABLE', retryable: true } });
    const states = async () => {
      const { sources } = await get('refcheck_consultar_fuentes', '/api/v1/refcheck/fuentes') as { sources: { source: string; state: string }[] };
      return sources.slice(0, 2).map(({ source, state }) => [source, state]);
    };
    expect(await states()).toEqual([['crossref', 'available'], ['openalex', 'unavailable']]);
    web.interrupt = () => undefined;
    expect(await audit(redes, missing)).toMatchObject({ status: 'succeeded' });
    expect(await states()).toEqual([['crossref', 'available'], ['openalex', 'available']]);
  });

  it('closes the job after 600 seconds, however slow the providers are', async () => {
    web.interrupt = () => { clock.now = new Date(+NOW + 601_000); return undefined; };
    expect(await audit(redes)).toMatchObject({ status: 'failed', resultRefs: [], error: { code: 'PROCESSING_DEADLINE_EXCEEDED' } });
  });
});
