import { Database } from '../../src/shared/database.js';

export function openTestDatabase() {
  const url = process.env.AURA_G3_TEST_DATABASE_URL;
  if (
    !url ||
    new URL(url).pathname !== '/aura_g3_test' ||
    new URL(url).searchParams.get('schema') !== 'grupo3'
  ) {
    throw new Error('Set AURA_G3_TEST_DATABASE_URL to a dedicated aura_g3_test database with schema=grupo3');
  }
  return new Database({ datasourceUrl: url });
}
