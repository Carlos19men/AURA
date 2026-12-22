import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { SyncAcademia } from '../../src/chronostudy/academic-reader.js';
import { AppModule } from '../../src/app.module.js';
import { Platform, type Confirmation } from '../../src/shared/access.js';
import { Database } from '../../src/shared/database.js';
import { openTestDatabase } from './setup.js';
import { Documents, METADATA } from '../../src/veritas/documents.js';
import type { Send } from '../../src/veritas/providers.js';

export async function testServer(options?: {
  documents?: Documents;
  send?: Send;
  academics?: SyncAcademia;
  academicRead?: boolean;
}) {
  const ownerId: string = randomUUID(),
    other: string = randomUUID();
  const db = openTestDatabase();
  const approvals = new Map<string, Confirmation>();
  const revoked = new Set<string>();
  let purge: (id: string) => Promise<void>;
  const platform: Platform = {
    onRevocation(handler) {
      purge = handler;
      return () => {};
    },
    async verify(token) {
      if (![ownerId, other].includes(token)) return null;
      return {
        ownerId: token,
        expiresAt: Date.now() + 60_000,
        revoked: revoked.has(token),
        scopes: [
          ...(options?.academicRead ? ['syncacademia:read'] : []),
          'chronostudy:create',
          'chronostudy:read',
          'chronostudy:revise',
          'veritas:audit',
          'veritas:read',
        ],
      };
    },
    async confirmation(id) {
      return approvals.get(id) ?? null;
    },
  };
  const builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Platform)
    .useValue(platform)
    .overrideProvider(Database)
    .useValue(db);
  if (options?.academics) builder.overrideProvider(SyncAcademia).useValue(options.academics);
  if (options?.documents && options.send)
    builder
      .overrideProvider(Documents)
      .useValue(options.documents)
      .overrideProvider(METADATA)
      .useValue(options.send);
  const module = await builder.compile();
  const app = module.createNestApplication({ logger: false });
  await app.init();
  function approve(
    operation: string,
    body: unknown,
    target = '',
    key: string = randomUUID(),
    academicStamp?: string,
  ) {
    const id = randomUUID();
    approvals.set(id, { ownerId, operation, body, target, academicStamp, expiresAt: Date.now() + 60_000 });
    return { Authorization: ownerId, 'Idempotency-Key': key, 'X-Confirmation-Id': id };
  }
  async function revoke(id: string) {
    revoked.add(id);
    await purge(id);
  }
  async function close() {
    const where = { ownerId: { in: [ownerId, other] } };
    await db.receipt.deleteMany({ where });
    await db.studyPlan.deleteMany({ where });
    await db.review.deleteMany({ where });
    await app.close();
    await db.$disconnect();
  }
  return { db, app, documents: options?.documents, ownerId, other, approve, revoke, close };
}
