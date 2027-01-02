import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Access } from '../../src/boomerang/providers/google.js';

export const FREE_BUSY_SCOPE = 'https://www.googleapis.com/auth/calendar.freebusy';
export const EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned';
interface Answer { status: number; body?: unknown; headers?: Record<string, string> }
type Interruption = Answer | 'lose' | void;
type Received = { method: string; path: string; query: Record<string, string>; body: Record<string, unknown>; account: string };

export const googleError = (status: number, reason: string): Answer => ({ status, body: { error: { code: status, errors: [{ reason }], message: 'private detail' } } });

/**
 * Google Calendar over loopback, with its documented answers. `interrupt` runs before each request: what it returns
 * replaces the answer, a promise holds the request back, and `lose` applies the change but cuts the connection.
 */
export async function startGoogle() {
  const google = {
    requests: [] as Received[],
    events: new Map<string, Record<string, unknown>>(),
    /** What Google answers when it is asked for a link, in order. Then it always succeeds at once. */
    links: [] as ('pending' | 'failure')[],
    busy: new Map<string, { start: string; end: string }[]>(),
    interrupt: (_request: Received): Interruption | Promise<Interruption> => undefined,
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

  function answer({ method, path, body, account }: Received): Answer {
    if (path === '/calendar/v3/freeBusy') {
      const [from, to] = [String(body.timeMin), String(body.timeMax)];
      const busy = (google.busy.get(account) ?? []).filter(x => x.start < to && x.end > from);
      return { status: 200, body: { kind: 'calendar#freeBusy', timeMin: from, timeMax: to, calendars: { primary: { busy } } } };
    }
    const [, calendar, id] = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(path) ?? [];
    if (!calendar) return googleError(404, 'notFound');
    if (method === 'POST') {
      if (google.events.has(String(body.id))) return googleError(409, 'duplicate');
      const event = { status: 'confirmed', ...body, ...link(body) };
      google.events.set(String(body.id), event);
      return { status: 200, body: event };
    }
    if (!id) return { status: 200, body: { kind: 'calendar#events' } };
    const event = google.events.get(id);
    if (!event) return googleError(404, 'notFound');
    if (method === 'DELETE') {
      if (event.status === 'cancelled') return googleError(410, 'deleted');
      event.status = 'cancelled';
      return { status: 204 };
    }
    if (method === 'PATCH') Object.assign(event, link(body));
    const shown = structuredClone(event);
    // The link is ready the next time someone looks.
    if (method === 'GET' && pending(event)) Object.assign(event, { conferenceData: made(id) });
    return { status: 200, body: shown };
  }
  const made = (id: string) => ({ createRequest: { status: { statusCode: 'success' } },
    entryPoints: [{ entryPointType: 'phone', uri: 'tel:+0' }, { entryPointType: 'video', uri: 'https://meet.example.invalid/' + id.slice(0, 8) }] });
  const pending = (event: Record<string, unknown>) => JSON.stringify(event).includes('"statusCode":"pending"');
  function link(body: Record<string, unknown>) {
    if (!body.conferenceData) return {};
    const statusCode = google.links.shift();
    return { conferenceData: statusCode ? { createRequest: { status: { statusCode } } } : made(typeof body.id === 'string' ? body.id : 'patched-link') };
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
      const planned = await google.interrupt(received);
      // A lost answer still applies the change.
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
