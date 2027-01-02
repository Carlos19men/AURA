import { describe, expect, it } from 'vitest';
import { getResourceFreshness } from './resource-freshness';

// 03:00Z on the 31st is still the 30th in Caracas.
const NOW = new Date('2026-12-31T03:00:00.000Z');
const source = (validUntil: string | null, reviewedAt: string) => ({ validUntil, reviewedAt });

describe('getResourceFreshness', () => {
  it('should expire a resource when its last valid day is before today in Caracas', () => {
    const reviewed = '2026-12-20T12:00:00.000Z';

    expect(getResourceFreshness(source('2026-12-30', reviewed), NOW).isExpired).toBe(false);
    expect(getResourceFreshness(source('2026-12-29', reviewed), NOW).isExpired).toBe(true);
    expect(getResourceFreshness(source(null, reviewed), NOW).isExpired).toBe(false);
  });

  it('should mark a review as stale when it is older than 30 days', () => {
    expect(getResourceFreshness(source(null, '2026-11-30T12:00:00.000Z'), NOW).isStale).toBe(false);
    expect(getResourceFreshness(source(null, '2026-11-29T12:00:00.000Z'), NOW).isStale).toBe(true);
  });
});
