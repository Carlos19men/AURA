import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { openLocalServices } from './local.mjs';
import { tutoringPreview } from './examples-g2.mjs';
import { captured, sampleText } from './sample.js';
import { contract } from '../../dist/contracts.js';
import { Fault, validId } from '../../dist/shared/http.js';

const revision = contract('chronostudy', 'Revision');
const plans = 'chronostudy/planes';
const reviews = 'veritas/operaciones';
const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/sample.js', ['sample.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/aura.svg', ['aura.svg', 'image/svg+xml']],
  ['/landscape.svg', ['landscape.svg', 'image/svg+xml']],
]);

async function bytes(req, max) {
  const size = Number(req.headers['content-length']);
  if (!Number.isSafeInteger(size) || size < 1 || size > max) throw new Fault(422, 'INVALID_SIZE');
  const parts = [];
  for await (const chunk of req) parts.push(chunk);
  return Buffer.concat(parts);
}

async function preview({ planner, db }, ownerId, req, tickets) {
  const { schedule, missedSessionIds = [], parentId, tutoring } = JSON.parse(await bytes(req, 64 * 1024));
  const change = { schedule, missedSessionIds };
  if (schedule?.source !== 'manual' || !revision(change)) throw new Fault(422, 'INVALID_SCHEDULE');
  let parent;
  if (parentId !== undefined) {
    parent =
      validId(parentId) &&
      (await db.studyPlan.findFirst({
        where: { id: parentId, ownerId, expiresAt: { gt: new Date() } },
      }));
    if (!parent) throw new Fault(404, 'PLAN_NOT_FOUND');
    if (schedule.periodId !== parent.schedule.periodId) throw new Fault(422, 'PERIOD_CHANGED');
  }
  const booking = tutoring === true ? await tutoringPreview(ownerId, schedule) : null;
  const effective = booking ? { ...schedule, busy: booking.busy } : schedule;
  const data = parent
    ? planner.revise(parent.plan, { ...change, schedule: effective }, Date.now(), parent.schedule)
    : planner.create(effective);
  const key = randomUUID();
  tickets.set(key, {
    ownerId,
    key,
    expiresAt: Date.now() + 10 * 60_000,
    operation: parentId ? 'chronostudy_revise' : 'chronostudy_create',
    body: parentId ? change : schedule,
    target: parentId,
    tutoringStamp: booking?.stamp,
  });
  return { ticket: key, data: { effort: data.effort, sessions: data.sessions, free: data.free } };
}

async function history(db, ownerId) {
  const where = { ownerId, expiresAt: { gt: new Date() } };
  const [plans, reviews] = await Promise.all([
    db.studyPlan.findMany({ where, select: { id: true, createdAt: true, parentId: true, schedule: true } }),
    db.review.findMany({ where, select: { id: true, createdAt: true, format: true, state: true } }),
  ]);
  return [
    ...plans.map(({ schedule, ...row }) => ({ ...row, topic: schedule.assessments[0].topic })),
    ...reviews,
  ].sort((a, b) => b.createdAt - a.createdAt);
}

export async function start(port) {
  const services = await openLocalServices();
  const { db, call } = services;
  const tickets = new Map(),
    owners = new Map();
  const cleanup = setInterval(() => {
    for (const [id, value] of tickets) if (value.expiresAt <= Date.now()) tickets.delete(id);
  }, 60_000).unref();
  const server = createServer(async (req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    function json(body, status = 200) {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    }
    const send = ({ body, status }) => json(body, status);
    try {
      const host = '127.0.0.1:' + server.address().port;
      const { url, headers, method } = req;
      const read = method === 'GET';
      if (
        headers.host !== host ||
        (!read && (method !== 'POST' || headers.origin !== 'http://' + host)) ||
        (headers['sec-fetch-site'] === 'cross-site' && url !== '/')
      )
        throw new Fault(403, 'LOCAL_ONLY');
      const cookie = 'aura_demo_' + server.address().port;
      const session = headers.cookie
        ?.split('; ')
        .find((value) => value.startsWith(cookie + '='))
        ?.split('=')[1];
      const owner = owners.get(session);
      if (read && files.has(url)) {
        if (url === '/' && !owner) {
          const id = randomUUID();
          owners.set(id, randomUUID());
          res.setHeader('Set-Cookie', cookie + '=' + id + '; Path=/; HttpOnly; SameSite=Strict');
        }
        const [file, type] = files.get(url);
        const content = await readFile(new URL(file, import.meta.url));
        res.writeHead(200, { 'content-type': type + '; charset=utf-8' });
        return res.end(content);
      }
      if (read && url === '/health') return json({ service: 'aura-g3-demo', snapshot: captured });
      if (!owner) throw new Fault(401, 'SESSION_ENDED');
      if (read && url === '/history') return json(await history(db, owner));
      if (!read && url === '/preview') return json(await preview(services, owner, req, tickets));
      const [, route, id, suffix] = url.split('/');
      if (!read && route === 'review' && /^\/review\/(pdf|docx|txt)$/.test(url)) {
        const key = headers['x-review-key'];
        if (!validId(key)) throw new Fault(400, 'MISSING_APPROVAL');
        const file = await bytes(req, 10 * 1024 * 1024);
        const reuse = headers['x-example-audit'] === 'yes';
        if (reuse && (id !== 'txt' || !file.equals(Buffer.from(sampleText)))) {
          file.fill(0);
          throw new Fault(403, 'EXAMPLE_ONLY');
        }
        const documentId = createHash('sha256')
          .update(owner + key)
          .update(file)
          .digest('hex');
        return send(
          await call(owner, 'veritas/auditorias', {
            operation: 'veritas_audit',
            key,
            body: { documentId, format: id },
            bytes: file,
            reuse,
          }),
        );
      }
      if (!validId(id) || url.split('/').length > 4) throw new Fault(404, 'NOT_FOUND');
      if (!read && route === 'confirm' && !suffix) {
        const ticket = tickets.get(id);
        if (ticket?.ownerId !== owner || ticket.expiresAt <= Date.now())
          throw new Fault(403, 'EXPIRED_APPROVAL');
        return send(
          await call(owner, plans + (ticket.target ? '/' + ticket.target + '/reajustes' : ''), ticket),
        );
      }
      if (read && route === 'plan' && (!suffix || suffix === 'calendar')) {
        const result = await call(owner, plans + '/' + id + (suffix ? '/calendario' : ''));
        if (!suffix && result.status === 200) {
          const record = await db.studyPlan.findFirstOrThrow({
            where: { id, ownerId: owner },
            select: { schedule: true, parentId: true },
          });
          Object.assign(result.body, record, { tutoring: services.linked.has(id) });
        }
        return send(result);
      }
      if (read && route === 'review' && (!suffix || ['report', 'apa7', 'ieee'].includes(suffix))) {
        const result = await call(owner, reviews + '/' + id + (suffix ? '/exportaciones/' + suffix : ''));
        if (result.status === 200) result.body.refCheck = services.linked.has(id);
        return send(result);
      }
      throw new Fault(404, 'NOT_FOUND');
    } catch (error) {
      if (error instanceof Fault) return json({ code: error.code }, error.status);
      if (error instanceof RangeError || error instanceof SyntaxError)
        return json({ code: 'INVALID_REQUEST' }, 422);
      json({ code: 'SERVICE_UNAVAILABLE' }, 503);
    }
  });
  async function close() {
    clearInterval(cleanup);
    server.close();
    await services.close();
  }
  server.listen(port, '127.0.0.1');
  try {
    await once(server, 'listening');
  } catch (error) {
    await close();
    throw error;
  }
  return { origin: 'http://127.0.0.1:' + server.address().port, close };
}

if (import.meta.main) {
  const { origin, close } = await start(Number(process.env.AURA_DEMO_PORT || 4313));
  console.log('AURA G3 · ' + origin + ' · Ctrl+C to stop');
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, close);
}
