import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { contract, validator } from '../contracts.js';
import { Fault } from '../shared/http.js';
import { readJson, type ScopedGet } from '../shared/provider-read.js';
import { intersect, type Interval } from './availability.js';
import type { ReadTutoring, Tutoring } from './boomerang.js';

type Grant = { ownerId: string; scope: 'boomerang:read'; expiresAt: number; signal: AbortSignal };

// AURA binds a separate Boomerang credential to the verified student and a fixed destination.
@Injectable()
export class Boomerang {
  forStudent?(ownerId: string, scope: 'boomerang:read'): (Grant & { get: ScopedGet }) | null;
}

const root = '/api/v1/boomerang/';
const zone = 'America/Caracas';
const validRange = contract<Interval>('chronostudy', 'Interval');
const timestamp = validator<string>({ type: 'string', format: 'date-time' }, {});
function fail(status = 503) {
  if (status === 401 || status === 403) return new Fault(403, 'TUTORING_ACCESS_DENIED');
  return new Fault(status === 429 ? 429 : 503, 'MANUAL_ENTRY_AVAILABLE');
}

export function checkTutoringGrant(grant: Grant, ownerId: string) {
  if (
    grant.ownerId !== ownerId ||
    grant.scope !== 'boomerang:read' ||
    grant.signal.aborted ||
    !Number.isFinite(grant.expiresAt) ||
    grant.expiresAt <= Date.now()
  )
    throw fail(403);
}

// Validate the consumed fields only. Boomerang's full schema is on G2's branch.
function object(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail();
  return value as Record<string, unknown>;
}
function id(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 128) throw fail();
  return value;
}
function interval(value: unknown) {
  const { startAt: start, endAt: end } = object(value);
  if (typeof start !== 'string' || typeof end !== 'string') throw fail();
  const span = { start, end };
  if (!validRange(span) || Date.parse(span.end) <= Date.parse(span.start)) throw fail();
  return span;
}

// The transport supplies a fixed origin and a delegated credential. No participant IDs go into URLs.
export function boomerangReader(grant: Grant, get: ScopedGet): ReadTutoring {
  return async (owner, scope, range, abort) => {
    if (scope !== 'boomerang:read') throw fail(403);
    const signal = AbortSignal.any([abort, grant.signal]);
    const check = () => checkTutoringGrant(grant, owner);
    async function read(path: string) {
      check();
      const result = object(await readJson(get, root + path, signal, fail).finally(check));
      const meta = object(result.meta);
      if (meta.completeness !== 'complete' || !Array.isArray(meta.missingFields) || meta.missingFields.length)
        throw fail();
      return object(result.data);
    }
    const slots = await read('disponibilidad?' + new URLSearchParams(range));
    const actual = interval({ startAt: slots.from, endAt: slots.to });
    const basis = object(slots.basis);
    if (
      Date.parse(actual.start) !== Date.parse(range.from) ||
      Date.parse(actual.end) !== Date.parse(range.to) ||
      slots.timeZone !== zone ||
      !Array.isArray(slots.windows) ||
      (slots.minMinutes !== 45 && slots.minMinutes !== 60) ||
      basis.source !== 'google_calendar_freebusy' ||
      !timestamp(basis.readAt)
    )
      throw fail();
    const windows = slots.windows.map(interval);
    for (const window of windows) {
      if (
        Date.parse(window.start) < Date.parse(actual.start) ||
        Date.parse(window.end) > Date.parse(actual.end) ||
        Date.parse(window.end) - Date.parse(window.start) < slots.minMinutes * 60000
      )
        throw fail();
    }

    const sessions: Tutoring['sessions'] = [];
    const versions: string[] = [];
    const exchanges = new Map<string, string>();
    const seenSessions = new Set<string>();
    function addExchange(raw: unknown, state: 'confirmed' | 'scheduled') {
      const x = object(raw);
      const exchangeId = id(x.exchangeId);
      if (
        x.state !== state ||
        typeof x.version !== 'number' ||
        !Number.isSafeInteger(x.version) ||
        x.version < 1 ||
        !Array.isArray(x.sessions) ||
        !x.sessions.length ||
        x.sessions.length > 2
      )
        throw fail();
      const entries = x.sessions.map((entry) => {
        const session = object(entry);
        if (session.timeZone !== zone || typeof session.state !== 'string') throw fail();
        return { key: id(session.sessionId), status: session.state, span: interval(session) };
      });
      // Pages can overlap. Conflicting copies cannot establish a consistent snapshot.
      const revision = JSON.stringify([state, x.version, entries.map((item) => JSON.stringify(item)).sort()]);
      if (exchanges.has(exchangeId)) {
        if (exchanges.get(exchangeId) !== revision) throw fail();
        return;
      }
      exchanges.set(exchangeId, revision);
      for (const { key, status, span } of entries) {
        if (seenSessions.has(key)) throw fail();
        seenSessions.add(key);
        if (['cancelled', 'not_held', 'completed'].includes(status)) continue;
        if (status !== 'scheduled' && status !== 'proposed') throw fail();
        const [clipped] = intersect([actual], [span]);
        if (!clipped) continue;
        versions.push(JSON.stringify([key, exchangeId, x.version, state, status, clipped]));
        sessions.push({ state, interval: clipped });
      }
    }
    for (const state of ['confirmed', 'scheduled'] as const) {
      const seen = new Set<string>();
      let cursor: string | null = null;
      do {
        const query = new URLSearchParams({ state, limit: '50' });
        if (cursor) query.set('cursor', cursor);
        const page = await read('intercambios?' + query);
        if (!Array.isArray(page.items) || page.items.length > 50) throw fail();
        for (const item of page.items) addExchange(item, state);
        const next = object(page.page).nextCursor;
        if (next === null) break;
        if (typeof next !== 'string' || !next.trim() || seen.has(next) || !page.items.length) throw fail();
        seen.add(next);
        cursor = next;
      } while (cursor);
    }
    check();
    // Exclude read timestamps, names and meeting details. Page order must not affect confirmation.
    const stamp = createHash('sha256')
      .update(JSON.stringify([owner, range, intersect([actual], windows), versions.sort()]))
      .digest('hex');
    return { windows, sessions, stamp };
  };
}
