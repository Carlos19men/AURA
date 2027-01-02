import { randomUUID } from 'node:crypto';
import type { TestingModuleBuilder } from '@nestjs/testing';
import { expect } from 'vitest';
import { Jobs } from '../../src/operations/jobs.js';
import { IntakeWorker } from '../../src/refcheck/intake/worker.js';
import { type LocalEmails, VERIFIED_EMAILS } from '../../src/refcheck/shares/access.js';
import type { Share } from '../../src/refcheck/shares/share.js';
import { CONFIRMATIONS, type LocalConfirmations } from '../../src/shared/confirmations.js';
import { fingerprint } from '../../src/shared/fingerprint.js';
import { type OperationId, policyOf } from '../../src/shared/operations.js';
import { contractError, startApp, tokenFor } from '../http/harness.js';

export const DAY = 24 * 60 * 60 * 1000;
export const ROOT = '/api/v1/refcheck/auditorias';
/** The synthetic sources leave it in doubt, so a student can resolve it. */
export const DOUBTFUL = 'Ríos, P. (2019). Datos en redes.';
export const SHARE = 'refcheck_compartir_reporte';
export const REVOKE = 'refcheck_revocar_comparticion';
export const DELETE_ONE = 'refcheck_eliminar_auditoria';
export const DELETE_ALL = 'refcheck_eliminar_datos';

interface Options { sub?: string; key?: string; confirmed?: boolean }

export async function startSharing(prefix: string, configure?: (builder: TestingModuleBuilder) => void) {
  const url = process.env.G2_TEST_DATABASE_URL;
  if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('G2_TEST_DATABASE_URL must name a disposable database ending in _test');
  const started = await startApp({ env: { GRUPO2_MODE: 'local', DATABASE_URL: url }, doubles: false, limited: false, ...(configure ? { configure } : {}) });
  const { app, clock, send } = started;
  const jobs: Jobs = app.get(Jobs);
  const worker = app.get(IntakeWorker);
  const emails = app.get<LocalEmails>(VERIFIED_EMAILS);
  const run = `${prefix}-${randomUUID()}`;

  const person = (email?: string) => {
    const subject = `${run}-${randomUUID()}`;
    if (email) emails.set(subject, email);
    return subject;
  };
  const headersOf = (id: OperationId, sub: string) => {
    const iat = Math.floor(clock.now.getTime() / 1000);
    return { authorization: `Bearer ${tokenFor(id, { sub, role: 'USER', iat, nbf: iat, exp: iat + 120 })}`, 'x-request-id': `${run}-${randomUUID()}` };
  };
  const get = async (id: OperationId, path: string, sub: string) => {
    const reply = await send('GET', path.startsWith('/api') ? path : ROOT + path, headersOf(id, sub));
    if ([200, 404].includes(reply.status)) expect(contractError(id, reply.status, reply.body)).toBeNull();
    return reply;
  };

  /** One confirmed write. Reuse `key` to repeat a call. */
  async function write(id: OperationId, sub: string, path: Record<string, string>, { body, query = {}, key = randomUUID(), confirmed = true }:
    { body?: unknown; query?: Record<string, unknown> } & Options = {}) {
    const confirmationId = randomUUID();
    if (confirmed) {
      app.get<LocalConfirmations>(CONFIRMATIONS).grant(confirmationId, {
        subject: sub, operationId: id, expiresAt: new Date(clock.now.getTime() + 60_000), inputFingerprint: fingerprint({ path, query, body }),
      });
    }
    const { method, path: template } = policyOf(id);
    const search = new URLSearchParams(Object.entries(query).map(([name, value]) => [name, String(value)]));
    const reply = await send(method, template.replace(/\{(\w+)\}/g, (_, name: string) => path[name] ?? '') + (search.size ? `?${search}` : ''),
      { ...headersOf(id, sub), 'idempotency-key': key, 'x-confirmation-id': confirmationId }, body);
    if (String(reply.status) in { 200: 1, 201: 1, 403: 1, 404: 1, 409: 1, 429: 1 }) expect(contractError(id, reply.status, reply.body)).toBeNull();
    return { status: reply.status, code: reply.body.code, data: reply.body.data, headers: reply.headers };
  }

  const start = async (sub: string, text = DOUBTFUL, key: string = randomUUID()) => {
    const reply = await send('POST', ROOT, { ...headersOf('refcheck_iniciar_auditoria', sub), 'idempotency-key': key },
      { label: null, styleHint: 'auto', source: { kind: 'pasted_references', text } });
    expect(reply.status).toBe(202);
    return (reply.body.data as { statusUrl: string }).statusUrl;
  };
  const poll = async (statusUrl: string, sub: string) => (await get('refcheck_consultar_operacion', statusUrl, sub)).body.data as
    { status: string; resultRefs: { resourceId: string }[]; error: { code: string; retryable: boolean } | null };
  const audit = async (sub: string, text?: string) => {
    const statusUrl = await start(sub, text);
    await worker.tick();
    const id = (await poll(statusUrl, sub)).resultRefs[0]?.resourceId;
    if (!id) throw new Error('The audit was not published');
    return id;
  };

  const share = async (sub: string, auditId: string, recipientEmail: string, { expiresInDays = 30, expectedVersion = 1, ...options }:
    { expiresInDays?: number; expectedVersion?: number } & Options = {}) => {
    const reply = await write(SHARE, sub, { auditId }, { body: { expectedVersion, recipientEmail, expiresInDays }, ...options });
    return { ...reply, data: reply.data as Share };
  };

  async function close() {
    try {
      await jobs.transaction(async (db) => {
        await db.$executeRaw`DELETE FROM grupo2.audits WHERE starts_with(owner, ${run})`;
        await db.$executeRaw`DELETE FROM grupo2.receipts WHERE starts_with(subject, ${run})`;
        await db.$executeRaw`DELETE FROM grupo2.jobs WHERE starts_with(owner, ${run})`;
        await db.$executeRaw`DELETE FROM grupo2.outbox WHERE starts_with(recipient, ${run})`;
        await db.$executeRaw`DELETE FROM grupo2.deletion_log WHERE starts_with(request_id, ${run})`;
      });
    } finally {
      await started.close();
    }
  }
  return { app, clock, jobs, worker, emails, run, person, get, write, start, poll, audit, share, close };
}
