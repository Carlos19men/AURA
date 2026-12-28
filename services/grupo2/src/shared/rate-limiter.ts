import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from './clock.js';
import { ProblemException } from './problem.js';

const WINDOW_MS = 60_000;

/** Provisional: calls per minute for one student in one service. The contracts leave this number open. */
export const CALLS_PER_WINDOW = 120;

/** Counts in memory, so the limit applies to each process separately. */
@Injectable()
export class RateLimiter {
  private window = 0;
  private readonly calls = new Map<string, number>();

  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  consume(caller: string) {
    const now = this.clock().getTime();
    const window = Math.floor(now / WINDOW_MS);
    if (window !== this.window) {
      this.window = window;
      this.calls.clear();
    }
    const count = (this.calls.get(caller) ?? 0) + 1;
    this.calls.set(caller, count);
    if (count > CALLS_PER_WINDOW) {
      throw new ProblemException('RATE_LIMITED', { retryAfterSeconds: Math.ceil(((window + 1) * WINDOW_MS - now) / 1000) });
    }
  }
}
