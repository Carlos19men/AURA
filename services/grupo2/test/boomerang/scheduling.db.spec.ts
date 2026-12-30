import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { NOW } from '../http/harness.js';
import { DEADLINE, startExchanges } from './exchange-fixture.js';

const { clock, worker, exchange, close } = await startExchanges();
afterAll(close);
beforeEach(() => { clock.now = NOW; });
const drain = async () => { while (await worker.tick()); };

describe('BM-05 · answers that never came', () => {
  it('dissolves a proposal at its deadline, once, with priority for those who had accepted', async () => {
    const x = await exchange({ answers: ['accepted', 'pending', 'accepted'] });
    clock.now = new Date(+DEADLINE - 1);
    expect(await worker.tick()).toBe(false);
    clock.now = DEADLINE;
    await Promise.all([worker.tick(), worker.tick()]);
    await drain();
    expect(await x.read(1)).toMatchObject({ state: 'cancelled', cancelReason: 'response_expired', version: 2, requeuedWithPriority: false });
    expect(await x.priority()).toEqual([0, 2]);
    expect(await x.notices()).toEqual([0, 1, 2].map(i => `2 response_expired ${i}`));
  });
});
