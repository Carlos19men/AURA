import { afterEach, expect, it, vi } from 'vitest';
import { IntakeWorker } from '../../src/refcheck/intake/worker.js';

type Parts = ConstructorParameters<typeof IntakeWorker>;
afterEach(() => { vi.restoreAllMocks(); });

it('RC-06 · audits go on without the table of the cache while lookups are off', async () => {
  const processNext = vi.fn(() => Promise.resolve(false));
  const purge = vi.fn(() => Promise.reject(new Error('relation does not exist')));
  const worker = new IntakeWorker({ processNext } as unknown as Parts[0], { purge: () => Promise.resolve() } as unknown as Parts[1],
    { purge } as unknown as Parts[2], { purge: () => Promise.resolve() } as unknown as Parts[3], { databaseUrl: 'postgresql://unused', lookups: undefined } as Parts[4]);
  worker.start();
  await expect.poll(() => processNext.mock.calls.length).toBeGreaterThan(0);
  await worker.onModuleDestroy();
  expect(purge).not.toHaveBeenCalled();
});
