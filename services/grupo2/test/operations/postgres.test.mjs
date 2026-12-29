import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { exercise } from './scenarios.mjs';

test('API-04: PostgreSQL aislado, dos ejecutores y reinicio', async () => {
  const url = process.env.G2_TEST_DATABASE_URL;
  assert.ok(url && new URL(url).pathname.endsWith('_test') && new URL(url).searchParams.get('schema') === 'grupo2',
    'Use una base desechable cuyo nombre termine en _test y schema=grupo2');
  const { PrismaClient } = createRequire(import.meta.url)('../../prisma/client/index.js');
  const db = new PrismaClient({datasourceUrl:url});
  try {
    const [{ count }] = await db.$queryRaw`SELECT (
      (SELECT count(*) FROM grupo2.outbox) +
      (SELECT count(*) FROM grupo2.jobs) +
      (SELECT count(*) FROM grupo2.receipts) +
      (SELECT count(*) FROM grupo2.confirmations)
    )::int AS count`;
    assert.equal(count, 0, 'La base debe estar aislada y vacía');
    await exercise(db);
  } finally {
    await db.$disconnect();
  }
});
