import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Access } from '../../src/boomerang/providers/google.js';

export const FREE_BUSY_SCOPE = 'https://www.googleapis.com/auth/calendar.freebusy';
interface Answer { status: number; body?: unknown; headers?: Record<string, string> }
type Received = { method: string; path: string; query: Record<string, string>; body: Record<string, unknown>; account: string };

export const googleError = (status: number, reason: string): Answer => ({ status, body: { error: { code: status, errors: [{ reason }], message: 'private detail' } } });

/**
 * Google Calendar over loopback, with its documented answers. `interrupt` runs before each request: what it returns
 * replaces the answer, and `lose` applies the change but cuts the connection.
 */
export async function startGoogle() {
  const google = {
    requests: [] as Received[],
    busy: new Map<string, { start: string; end: string }[]>(),
    interrupt: (_request: Received): Answer | 'lose' | void => undefined,
    /** A lent account whose transport can only reach this server. */
    access(account: string, scope: string) {
      const consent = new AbortController();
      const access = {
        scope, expiresAt: Date.now() + 60_000, signal: consent.signal,
        send: (url: string, init: RequestInit) => {
          const target = new URL(url);
          if (target.origin !== 'https://www.googleapis.com') throw new Error('Unexpected host');
          return fetch(origin + target.pathname + target.search, { ...init, headers: { ...init.headers as object, 'x-account': account } });
        },
      } satisfies Access;
      return Object.assign(access, { revoke: () => consent.abort() });
    },
    close: () => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }),
  };

  function answer({ path, body, account }: Received): Answer {
    if (path === '/calendar/v3/freeBusy') {
      const [from, to] = [String(body.timeMin), String(body.timeMax)];
      const busy = (google.busy.get(account) ?? []).filter(x => x.start < to && x.end > from);
      return { status: 200, body: { kind: 'calendar#freeBusy', timeMin: from, timeMax: to, calendars: { primary: { busy } } } };
    }
    return googleError(404, 'notFound');
  }

  const read = async (request: IncomingMessage) => {
    let text = '';
    for await (const chunk of request) text += String(chunk);
    return text ? JSON.parse(text) as Record<string, unknown> : {};
  };
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url!, 'http://localhost');
      const received = { method: request.method!, path: url.pathname, query: Object.fromEntries(url.searchParams),
        body: await read(request), account: String(request.headers['x-account']) };
      google.requests.push(received);
      const planned = google.interrupt(received);
      const { status, body, headers } = typeof planned === 'object' ? planned : answer(received);
      if (planned === 'lose') return response.destroy();
      response.writeHead(status, { 'content-type': 'application/json', ...headers });
      response.end(body === undefined ? undefined : JSON.stringify(body));
    })();
  });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return google;
}
