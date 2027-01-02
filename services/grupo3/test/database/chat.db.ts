import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ICAL from 'ical.js';
import { expect, it, onTestFinished } from 'vitest';
import { validator } from '../../src/contracts.js';
import { ReviewQueue } from '../../src/veritas/queue.js';
import type { OpenAPI } from '../contracts.js';
import { testServer } from './platform.js';

// Exercise the proposed chat tools from the published G3 descriptions, without a second route table.
const tools = ['chronostudy', 'veritas'].flatMap((name) => {
  const api: OpenAPI = JSON.parse(
    readFileSync(new URL('../../../../contracts/grupo3/' + name + '.openapi.json', import.meta.url), 'utf8'),
  );
  return Object.entries(api.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, op]) => ({
      alias: op['x-agent-alias'],
      path,
      method: method.toUpperCase(),
      op,
      schemas: api.components.schemas,
    })),
  );
});

const text = [
  'El repaso mejora la retención [1].',
  'Referencias',
  '[1] Díaz, B. (2024). Memoria. 10.5555/first',
  '[2] Pérez, A. (2024). Métodos. 10.5555/second',
  '[3] Lara, P. (2024). Redes.',
].join('\n');

async function metadata(url: URL) {
  const doi = url.pathname.slice('/works/'.length);
  if (url.hostname === 'api.openalex.org') return Response.json({ doi, related_works: [] });
  const record = { type: 'journal-article', published: { 'date-parts': [[2024]] }, title: ['Redes'] };
  if (url.searchParams.get('query.bibliographic') === 'Redes')
    return Response.json({
      message: {
        items: ['10.5555/a', '10.5555/b'].map((DOI) => ({ ...record, DOI })),
      },
    });
  const first = doi === '10.5555/first';
  return Response.json({
    message: {
      ...record,
      DOI: doi,
      title: [first ? 'Memoria' : 'Métodos'],
      author: [{ family: first ? 'Díaz' : 'Pérez', given: first ? 'Berta' : 'Ana' }],
      'updated-by': [{ type: first ? 'correction' : 'retraction' }],
    },
  });
}

it('runs all seven tools with their individual scopes and reopens the selected private downloads', async () => {
  const scopes: string[] = [];
  const server = await testServer({
    scopes,
    send: metadata,
    documents: {
      enabled: false,
      async reserve() {
        return Buffer.byteLength(text);
      },
      async read() {
        return Buffer.from(text);
      },
      async release() {},
    },
  });
  onTestFinished(server.close);
  await server.app.listen(0, '127.0.0.1');
  const origin = await server.app.getUrl();
  const directory = await mkdtemp(join(tmpdir(), 'aura-exports-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const used = new Set<string>();

  async function call(alias: string, args: Record<string, string> = {}, body?: object) {
    const { op, method, path, schemas } = tools.find((item) => item.alias === alias)!;
    const target = path.replace(/\{(\w+)\}/g, (_, key: string) => encodeURIComponent(args[key]!));
    const headers: Record<string, string> = { Authorization: server.ownerId };
    scopes.splice(0, scopes.length, op['x-permission']);
    if (op['x-confirmationPolicy'] === 'explicit') {
      Object.assign(headers, server.approve(op.operationId, body, args.planId), {
        'Content-Type': 'application/json',
      });
    }
    const response = await fetch(origin + target, {
      method,
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(op['x-timeoutSeconds'] * 1000),
      redirect: 'error',
    });
    expect(response.status, alias).toBe(method === 'GET' ? 200 : alias === 'veritas_audit' ? 202 : 201);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const sample = op.responses[response.status]!.content['application/json']!;
    const envelope = await response.json();
    const valid = validator(sample.schema, schemas);
    expect(valid(envelope), alias + ' ' + JSON.stringify(valid.errors)).toBe(true);
    used.add(alias);
    return envelope;
  }

  async function reopen(file: { filename: string; content: string }) {
    expect(file.filename).toMatch(/^[a-zA-Z0-9-]+\.(txt|ics)$/);
    const path = join(directory, file.filename);
    await writeFile(path, file.content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    return new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path));
  }

  const window = { start: '2032-01-05T08:30:00-04:00', end: '2032-01-05T10:00:00-04:00' };
  const schedule = {
    source: 'manual',
    periodId: 'term-1',
    asOf: '2032-01-04T12:00:00Z',
    minimumMinutes: 25,
    assessments: [
      {
        evaluationId: 'exam',
        topic: 'Teoría de grafos',
        difficulty: 3,
        mastery: 2,
        weightPercent: 20,
        dueAt: '2032-01-06T14:00:00Z',
      },
    ],
    windows: [window],
    busy: [],
  };
  const initial = await call('chronostudy_create', {}, { ...schedule, busy: [window] });
  expect(initial.meta.completeness).toBe('partial');
  expect(initial.data.effort[0].unscheduledMinutes).toBe(80);
  const parent = { planId: initial.data.planId };
  const updated = await call('chronostudy_revise', parent, { schedule, missedSessionIds: [] });
  expect((await call('chronostudy_read', parent)).data).toEqual(initial.data);
  const calendar = await call('chronostudy_export', { planId: updated.data.planId });
  const events = new ICAL.Component(ICAL.parse(await reopen(calendar.data))).getAllSubcomponents('vevent');
  expect(events.map((e) => new ICAL.Event(e).startDate.toJSDate().toISOString())).toEqual([
    '2032-01-05T12:30:00.000Z',
    '2032-01-05T13:20:00.000Z',
  ]);

  const job = await call('veritas_audit', {}, { documentId: 'approved-text', format: 'txt' });
  const id = { operationId: job.data.operationId };
  expect((await call('veritas_status', id)).data.status).toBe('queued');
  await server.app.get(ReviewQueue).run(id.operationId);
  const result = await call('veritas_status', id);
  expect(result.data.findings).toMatchObject([
    { notice: 'corrected' },
    { notice: 'retracted' },
    { match: 'ambiguous' },
  ]);
  const report = await reopen((await call('veritas_export', { ...id, style: 'report' })).data);
  const rule = result.meta.warnings.find((line: string) => line.startsWith('Respaldo sin determinar'));
  expect(rule).toMatch(/cita.*obra.*ubicación.*pasaje.*contexto/);
  expect(report).toContain(rule);
  for (const label of ['Corrección', 'Retiro', 'Varias candidatas', 'Respaldo sin determinar', 'retención'])
    expect(report).toContain(label);
  for (const style of ['apa7', 'ieee']) {
    const download = await call('veritas_export', { ...id, style });
    expect(download.meta.warnings.join(' ')).toMatch(/omitidas.+1/);
    const value = await reopen(download.data);
    expect(value).toContain('Díaz');
    expect(value).toContain('Pérez');
    expect(value).not.toContain('Lara');
  }
  expect(used.size).toBe(7);
});
