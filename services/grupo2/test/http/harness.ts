import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Controller, Delete, Get, HttpCode, Inject, Post, Put, type Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { Jobs } from '../../src/operations/jobs.js';
import { AppModule } from '../../src/app.module.js';
import { CLOCK } from '../../src/shared/clock.js';
import { LOCAL_TOKEN, loadConfig } from '../../src/shared/config.js';
import { CONFIRMATIONS, LocalConfirmations } from '../../src/shared/confirmations.js';
import { fingerprint } from '../../src/shared/fingerprint.js';
import { type Call, CurrentCall, Operation } from '../../src/shared/http.js';
import { isWrite, OPERATIONS, type OperationId, policyOf, type ServiceId } from '../../src/shared/operations.js';
import { ProblemException } from '../../src/shared/problem.js';
import { RateLimiter } from '../../src/shared/rate-limiter.js';
import { configureHttp, HTTP_OPTIONS } from '../../src/shared/shared.module.js';
import { WriteExecutor } from '../../src/shared/write-executor.js';

export interface Media {
  schema: object;
  example?: unknown;
  examples?: Record<string, { value: unknown }>;
}
export interface Spec {
  operationId: string;
  parameters?: { name: string; in: string; required?: boolean; schema: { type?: string; enum?: unknown[]; format?: string; minimum?: number } }[];
  requestBody?: { content: Record<string, Media> };
  responses: Record<string, { content: Record<string, Media> }>;
  [extension: `x-${string}`]: unknown;
}

const contracts = join(import.meta.dirname, '../../../../contracts/grupo2');
const load = (file: string) => JSON.parse(readFileSync(join(contracts, file), 'utf8')) as { paths: Record<string, Record<string, Spec>> };
export const DOCUMENTS: Record<ServiceId, ReturnType<typeof load>> = {
  'g2.boomerang': load('boomerang.openapi.json'),
  'g2.refcheck': load('refcheck.openapi.json'),
};

export const OPERATION_IDS = Object.keys(OPERATIONS) as OperationId[];
export const specOf = (id: OperationId): Spec => {
  const { service, path, method } = policyOf(id);
  const spec = DOCUMENTS[service].paths[path]?.[method.toLowerCase()];
  if (!spec) throw new Error(`${id} is not in the contract`);
  return spec;
};

export const exampleOf = (media: Media | undefined): unknown => structuredClone(media?.example ?? Object.values(media?.examples ?? {})[0]?.value);
const successOf = (id: OperationId) => {
  const [status, response] = Object.entries(specOf(id).responses).find(([code]) => code.startsWith('2')) ?? [];
  return { status: Number(status), data: (exampleOf(response?.content['application/json']) as { data: unknown }).data };
};

const ajv = new Ajv2020({ strict: false });
addFormats.default(ajv);
for (const [service, document] of Object.entries(DOCUMENTS)) ajv.addSchema(document, service, undefined, false);
const escapePointer = (token: string) => encodeURIComponent(token.replaceAll('~', '~0').replaceAll('/', '~1'));

/** Returns why a response breaks its published schema, or null. */
export function contractError(id: OperationId, status: number, body: unknown): string | null {
  const { service, path, method } = policyOf(id);
  const type = status < 400 ? 'application/json' : 'application/problem+json';
  const pointer = ['paths', path, method.toLowerCase(), 'responses', String(status), 'content', type, 'schema'].map(escapePointer).join('/');
  const validate = ajv.compile({ $ref: `${service}#/${pointer}` });
  return validate(body) ? null : ajv.errorsText(validate.errors);
}

export const NOW = new Date('2026-12-28T12:00:00Z');

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function signToken(claims: Record<string, unknown> = {}, { secret = LOCAL_TOKEN.secret, header = {} as object, now = NOW } = {}) {
  const iat = Math.floor(now.getTime() / 1000);
  const payload = { iss: LOCAL_TOKEN.issuer, azp: LOCAL_TOKEN.issuer, sub: 'student-a', role: 'USER', scope: '', iat, nbf: iat, exp: iat + 120, jti: randomUUID(), ...claims };
  const input = `${encode({ alg: 'HS256', typ: 'JWT', ...header })}.${encode(payload)}`;
  return `${input}.${createHmac('sha256', secret).update(input).digest('base64url')}`;
}

export const tokenFor = (id: OperationId, claims: Record<string, unknown> = {}) =>
  signToken({ aud: policyOf(id).service, scope: policyOf(id).permission, role: 'ADMIN', ...claims });

/** What the doubles do, so tests can observe effects and move ownership. */
export class World {
  effects: string[] = [];
  visible = true;
  failNext = false;
  /** Holds a change open so that simultaneous requests really overlap. */
  delayMs = 0;
}

const METHOD_DECORATORS = { GET: Get, POST: Post, PUT: Put, DELETE: Delete };

/** One test-only route per operation. It answers with the contract example behind the real guard and executor. */
function createDoubles(): Type {
  class Doubles {
    constructor(
      readonly world: World,
      readonly writes: WriteExecutor,
    ) {}
  }
  Inject(World)(Doubles, undefined, 0);
  Inject(WriteExecutor)(Doubles, undefined, 1);
  for (const id of OPERATION_IDS) {
    const { path, method } = policyOf(id);
    const { status, data } = successOf(id);
    const assertVisible = (world: World) => {
      if (!world.visible) throw new ProblemException('RESOURCE_NOT_FOUND');
    };
    const handler = function (this: Doubles, call: Call) {
      if (!isWrite(policyOf(id))) {
        assertVisible(this.world);
        return data;
      }
      return this.writes.execute(call, {
        apply: async () => {
          assertVisible(this.world);
          await new Promise((resolve) => setTimeout(resolve, this.world.delayMs));
          if (this.world.failNext) {
            this.world.failNext = false;
            throw new Error('private detail');
          }
          this.world.effects.push(id);
          return data;
        },
        authorizeReplay: () => {
          assertVisible(this.world);
          return Promise.resolve();
        },
      });
    };
    Object.defineProperty(Doubles.prototype, id, { value: handler, writable: true, configurable: true });
    const descriptor = { value: handler };
    METHOD_DECORATORS[method](path.replace(/\{(\w+)\}/g, ':$1'))(Doubles.prototype, id, descriptor);
    HttpCode(status)(Doubles.prototype, id, descriptor);
    Operation(id)(Doubles.prototype, id, descriptor);
    CurrentCall()(Doubles.prototype, id, 0);
  }
  Controller()(Doubles);
  return Doubles;
}

class Unlisted {
  read() {
    return 'should never be reached';
  }
}
Get('unlisted')(Unlisted.prototype, 'read', Object.getOwnPropertyDescriptor(Unlisted.prototype, 'read') ?? {});
Controller()(Unlisted);

export interface Reply {
  status: number;
  headers: Headers;
  body: { data?: unknown; meta?: Record<string, unknown>; code?: string; errors?: { path: string }[]; requestId?: string };
}

export async function startApp({ env = { GRUPO2_MODE: 'local' } as NodeJS.ProcessEnv, doubles = true, limited = true, configure = (_builder: TestingModuleBuilder) => {} } = {}) {
  const world = new World();
  const clock = { now: NOW };
  const builder = Test.createTestingModule({
    imports: [AppModule.register(loadConfig(env))],
    controllers: doubles ? [createDoubles(), Unlisted] : [],
    providers: [{ provide: World, useValue: world }],
  })
    .overrideProvider(CLOCK)
    .useValue(() => clock.now);
  configure(builder);
  if (!limited) builder.overrideProvider(RateLimiter).useValue({ consume: () => undefined });
  // Keep grants scoped to this test app. Other suites and concurrent callers own their own rows.
  const digests = new Set<string>();
  if (env.GRUPO2_MODE === 'local' && env.DATABASE_URL && new URL(env.DATABASE_URL).pathname.endsWith('_test')) {
    class TrackedConfirmations extends LocalConfirmations {
      override grant(id: string, grant: Parameters<LocalConfirmations['grant']>[1]) {
        super.grant(id, grant);
        digests.add(fingerprint(id));
      }
    }
    builder.overrideProvider(CONFIRMATIONS).useValue(new TrackedConfirmations());
  }
  const module = await builder.compile();
  const app = module.createNestApplication<NestExpressApplication>({ ...HTTP_OPTIONS, logger: false });
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

  const send = async (method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<Reply> => {
    const response = await fetch(base + path, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    return { status: response.status, headers: response.headers, body: (await response.json()) as Reply['body'] };
  };

  /** Creates the grant a real platform would issue after the student confirms exactly this input. */
  const confirm = (id: OperationId, { subject = 'student-a', confirmationId = randomUUID() as string, body = validBody(id), operationId = id, expiresAt = new Date(NOW.getTime() + 60_000) } = {}) => {
    app.get<LocalConfirmations>(CONFIRMATIONS).grant(confirmationId, {
      subject,
      operationId,
      inputFingerprint: fingerprint({ path: pathParameters(id), query: queryParameters(id), body }),
      expiresAt,
    });
    return confirmationId;
  };

  const call = (id: OperationId, headers: Record<string, string> = {}, { body = validBody(id), url = validUrl(id) } = {}) =>
    send(policyOf(id).method, url, headers, body);

  /** Headers of a call that satisfies every control of the operation. */
  const validHeaders = (id: OperationId): Record<string, string> => ({
    authorization: `Bearer ${tokenFor(id)}`,
    ...(isWrite(policyOf(id)) ? { 'idempotency-key': randomUUID() } : {}),
    ...(policyOf(id).confirmation ? { 'x-confirmation-id': confirm(id) } : {}),
  });

  const close = async () => {
    try {
      if (digests.size) {
        const jobs: Jobs = app.get(Jobs);
        await jobs.transaction(db => db.$executeRaw`DELETE FROM grupo2.confirmations
          WHERE digest IN (SELECT jsonb_array_elements_text(${JSON.stringify([...digests])}::jsonb))`);
      }
    } finally {
      await app.close();
    }
  };
  return { app, world, clock, send, call, confirm, validHeaders, close };
}

export type App = Awaited<ReturnType<typeof startApp>>;

export const validBody = (id: OperationId): unknown => exampleOf(specOf(id).requestBody?.content['application/json']);

const pathParameters = (id: OperationId) => Object.fromEntries([...policyOf(id).path.matchAll(/\{(\w+)\}/g)].map((match) => [match[1] ?? '', 'example-01']));

const REQUIRED_QUERY: Record<string, unknown> = { from: '2026-12-29T08:00:00-04:00', to: '2026-12-30T08:00:00-04:00', expectedVersion: 1, style: 'apa', q: 'redes', subjectId: 'subject-01', schoolId: 'school-01' };

function queryParameters(id: OperationId): Record<string, unknown> {
  const parameters = (specOf(id).parameters ?? []).filter((parameter) => parameter.in === 'query');
  return Object.fromEntries(
    parameters.flatMap(({ name, required, schema }) => {
      const value = required ? REQUIRED_QUERY[name] : (schema as { default?: unknown }).default;
      if (required && value === undefined) throw new Error(`${id}: no sample for ${name}`);
      return value === undefined ? [] : [[name, value]];
    }),
  );
}

export function validUrl(id: OperationId) {
  const query = new URLSearchParams(Object.entries(queryParameters(id)).map(([name, value]) => [name, String(value)]));
  const path = policyOf(id).path.replace(/\{\w+\}/g, 'example-01');
  return query.size ? `${path}?${query}` : path;
}
