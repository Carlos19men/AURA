import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { Database } from '../../src/shared/database.js';
import { openTestDatabase } from './setup.js';

const db: Database = openTestDatabase();
const ownerId = randomUUID();
const intent = { ownerId, operation: 'chronostudy_create', key: 'one-action', digest: 'one-digest' };
afterAll(async () => {
  await db.receipt.deleteMany({ where: { ownerId } });
  await db.$disconnect();
});

it('commits one reference under concurrent retries and detects payload conflicts', async () => {
  let writes = 0;
  const attempt = () =>
    db.once(
      intent,
      async (_tx, id) => {
        writes++;
        return id;
      },
      async (_tx, id) => id,
    );
  const ids = await Promise.all(Array.from({ length: 6 }, attempt));
  expect(new Set(ids).size).toBe(1);
  expect(writes).toBe(1);
  await expect(
    db.once(
      { ...intent, digest: 'changed' },
      async () => 1,
      async () => 2,
    ),
  ).rejects.toMatchObject({ status: 409 });
  const row = await db.receipt.findFirstOrThrow({ where: { ownerId } });
  expect(row.resourceId).toBe(ids[0]);
  expect(Date.parse(row.expiresAt.toISOString()) - Date.now()).toBeGreaterThan(86_300_000);
  expect(row.requestId).toBeTruthy();
  await db.receipt.updateMany({ where: { ownerId }, data: { expiresAt: new Date(0) } });
  expect(await attempt()).not.toBe(ids[0]);
});

it('rolls back the receipt if the business write fails', async () => {
  const failed = { ...intent, key: 'interrupted' };
  await expect(
    db.once(
      failed,
      async () => {
        throw new Error('Interrupted');
      },
      async () => 0,
    ),
  ).rejects.toThrow('Interrupted');
  expect(await db.receipt.count({ where: { ownerId, key: 'interrupted' } })).toBe(0);
});

it('purges expired records and gives verified revocation immediate effect only for its owner', async () => {
  const first = randomUUID(),
    second = randomUUID();
  const old = new Date(0),
    fresh = new Date(Date.now() + 3_600_000);
  try {
    for (const ownerId of [first, second]) {
      for (const expiresAt of [old, fresh]) {
        await db.review.create({ data: { ownerId, expiresAt, format: 'txt', documentId: 'synthetic' } });
        await db.studyPlan.create({ data: { ownerId, expiresAt, plan: {}, schedule: {} } });
        await db.receipt.create({
          data: {
            ...intent,
            ownerId,
            expiresAt,
            requestId: randomUUID(),
            resourceId: randomUUID(),
            key: randomUUID(),
          },
        });
      }
    }
    const counts = (ownerId: string) =>
      Promise.all([
        db.studyPlan.count({ where: { ownerId } }),
        db.review.count({ where: { ownerId } }),
        db.receipt.count({ where: { ownerId } }),
      ]);
    await db.purgeExpired();
    expect(await counts(first)).toEqual([1, 1, 1]);
    await db.purgeOwner(first);
    expect(await counts(first)).toEqual([0, 0, 0]);
    expect(await counts(second)).toEqual([1, 1, 1]);
  } finally {
    const where = { ownerId: { in: [first, second] } };
    await db.studyPlan.deleteMany({ where });
    await db.review.deleteMany({ where });
    await db.receipt.deleteMany({ where });
  }
});
