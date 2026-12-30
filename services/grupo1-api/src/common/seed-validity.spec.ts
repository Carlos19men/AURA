import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SEED_PATH = resolve(import.meta.dirname, '../../prisma/seed.mjs');
const COMPOSE_PATH = resolve(import.meta.dirname, '../../../../infra/docker/compose.yaml');
const TARGET_TEST_DATE = new Date('2027-01-07T12:00:00.000Z');

describe('AUR-81 seed and compose startup contract', () => {
  it('should run prisma seed after migrations in docker compose startup', () => {
    const compose = readFileSync(COMPOSE_PATH, 'utf8');
    const migrateIndex = compose.indexOf('prisma:migrate:deploy --workspace grupo1-api');
    const seedIndex = compose.indexOf('prisma:seed --workspace grupo1-api');
    const startIndex = compose.indexOf('start:prod --workspace grupo1-api');

    expect(migrateIndex).toBeGreaterThan(-1);
    expect(seedIndex).toBeGreaterThan(migrateIndex);
    expect(startIndex).toBeGreaterThan(seedIndex);
  });

  it('should be idempotent with no deletions and include expired plus valid resources for 2027-01-07', () => {
    const seed = readFileSync(SEED_PATH, 'utf8');

    expect(seed).not.toContain('.delete(');
    expect(seed).not.toContain('.deleteMany(');
    expect(seed).toContain("status: 'INACTIVE'");
    expect(seed).toContain("'period-2026-1'");
    expect(seed).toContain("'subject-calculo-1'");
    expect(seed).toContain("'LIBRARY'");
    expect(seed).toContain("'LABORATORY'");
    expect(seed).toContain("'STUDY_ROOM'");

    const periodEndMatch = /TEST_PERIOD_END = new Date\('([^']+)'\)/.exec(seed);
    const renewedUntilMatch = /RENEWED_VALID_UNTIL = new Date\('([^']+)'\)/.exec(seed);
    expect(periodEndMatch).not.toBeNull();
    expect(renewedUntilMatch).not.toBeNull();
    expect(new Date(periodEndMatch![1]).getTime()).toBeGreaterThan(TARGET_TEST_DATE.getTime());
    expect(new Date(renewedUntilMatch![1]).getTime()).toBeGreaterThan(TARGET_TEST_DATE.getTime());
  });
});
