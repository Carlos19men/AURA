import { Logger } from '@nestjs/common';
import { ProblemException } from '../../shared/problem.js';

const timeoutMs = 10_000;
const longestWaitMs = 60_000;
// A daily quota is back by then, whatever the header says.
const longestRestMs = 24 * 3600_000;

export interface Limits { perSecond: number; concurrency: number; attempts: number }
type Reply<T> = { found: true; value: T } | { found: false };

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(signal.reason as Error); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

/** Milliseconds from a Retry-After header, which carries seconds or a date. */
function retryAfter(header: string | null) {
  if (!header) return 0;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isNaN(ms) ? 0 : Math.min(longestRestMs, Math.max(0, ms));
}

/** Calls one provider within its limits. Every caller in the process must share the same instance. */
export class ProviderClient {
  /** False after a call that used up its attempts, until the next one that succeeds. */
  reachable = true;
  private active = 0;
  private nextTurn = 0;
  private restUntil = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(readonly name: string, private readonly limits: Limits,
    private readonly transport: typeof fetch = fetch) {}

  /** With `byId`, a 404 means that the record does not exist. Anything else that is not a valid answer is an outage. */
  async call<T>(url: URL, init: RequestInit & { byId?: boolean }, read: (response: Response) => Promise<T>, signal: AbortSignal): Promise<T | null> {
    await this.enter();
    try {
      const reply = await this.persist(url, init, read, signal);
      this.reachable = true;
      return reply.found ? reply.value : null;
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }

  private async enter() {
    while (this.active >= this.limits.concurrency) await new Promise<void>(resolve => this.waiting.push(resolve));
    this.active++;
  }

  /** False when the provider asked for a longer rest than an audit can wait. */
  private async turn(signal: AbortSignal) {
    // Another call can learn of a limit while this one waits, and then it queues again.
    do {
      if (this.restUntil - Date.now() > longestWaitMs) return false;
      const now = Date.now();
      const at = Math.max(now, this.nextTurn);
      this.nextTurn = at + 1000 / this.limits.perSecond;
      if (at > now) await pause(at - now, signal);
    } while (Date.now() < this.restUntil);
    return true;
  }

  private async persist<T>(url: URL, { byId = false, ...init }: RequestInit & { byId?: boolean }, read: (response: Response) => Promise<T>, signal: AbortSignal): Promise<Reply<T>> {
    const { attempts } = this.limits;
    let reason = '';
    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (!await this.turn(signal)) {
        reason = 'RESTING';
        break;
      }
      let wait = 1000 * 2 ** (attempt - 1);
      const limit = new AbortController();
      const timer = setTimeout(() => limit.abort(new DOMException('Too slow', 'TimeoutError')), timeoutMs);
      try {
        const response = await this.transport(url, { ...init, signal: AbortSignal.any([signal, limit.signal]) });
        if (response.ok) return { found: true, value: await read(response) };
        await response.body?.cancel();
        if (response.status === 404 && byId) return { found: false };
        reason = `HTTP_${response.status}`;
        if (response.status !== 429 && response.status < 500) break;
        const asked = retryAfter(response.headers.get('retry-after'));
        wait = Math.max(wait, asked);
        if (response.status === 429 || asked) {
          // The limit belongs to the whole client, not to this call.
          this.restUntil = Math.max(this.restUntil, Date.now() + wait);
          this.nextTurn = Math.max(this.nextTurn, this.restUntil);
        }
        // A daily quota can take hours to come back.
        if (wait > longestWaitMs) break;
      } catch (error) {
        signal.throwIfAborted();
        reason = error instanceof Error ? error.name : 'UNKNOWN';
      } finally {
        clearTimeout(timer);
      }
      if (attempt < attempts) await pause(wait, signal);
    }
    this.reachable = false;
    // The URL can carry a key and the text of the reference.
    Logger.warn(`provider=${this.name} unavailable reason=${reason}`, ProviderClient.name);
    throw new ProblemException('DEPENDENCY_UNAVAILABLE');
  }
}
