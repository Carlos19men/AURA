import type { ResourceSource } from '../api/chat-api.types';

/** Same limits SyncAcademia applies; its warnings are not tied to one resource. */
const REVIEW_STALE_DAYS = 30;
const MS_PER_DAY = 86_400_000;
const CARACAS_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' });

/** Tells whether one resource is expired or overdue for review, by Caracas calendar date. */
export function getResourceFreshness(
  source: Pick<ResourceSource, 'validUntil' | 'reviewedAt'>,
  now: Date = new Date(),
): { isExpired: boolean; isStale: boolean } {
  const today = CARACAS_DATE.format(now);
  const reviewed = new Date(source.reviewedAt);
  const isStale =
    !Number.isNaN(reviewed.getTime()) &&
    (Date.parse(today) - Date.parse(CARACAS_DATE.format(reviewed))) / MS_PER_DAY >
      REVIEW_STALE_DAYS;

  return { isExpired: !!source.validUntil && source.validUntil.slice(0, 10) < today, isStale };
}
