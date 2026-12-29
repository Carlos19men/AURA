import { describe, expect, it } from 'vitest';
import { type Candidate, eligibilityOf } from '../../src/boomerang/profiles/eligibility.js';

const ready: Candidate = { state: 'active', role: 'exchange', calendarConnected: true, usableOffers: 1, usableNeeds: 1, exchangesThisWeek: 0, maxExchangesPerWeek: 2 };

describe('eligibility for the next round', () => {
  it.each<[string, Partial<Candidate>, string[]]>([
    ['a complete exchange profile', {}, []],
    ['a volunteer without needs', { role: 'volunteer_tutor', usableNeeds: 0 }, []],
    ['an exchange profile without needs', { usableNeeds: 0 }, ['no_needs']],
    ['a volunteer without offers', { role: 'volunteer_tutor', usableNeeds: 0, usableOffers: 0 }, ['no_offers']],
    ['no calendar', { calendarConnected: false }, ['calendar_not_connected']],
    ['a paused profile', { state: 'paused' }, ['paused']],
    ['one exchange left this week', { exchangesThisWeek: 1 }, []],
    ['the weekly limit reached', { exchangesThisWeek: 2 }, ['weekly_limit_reached']],
    ['every reason at once', { state: 'paused', calendarConnected: false, usableOffers: 0, usableNeeds: 0, exchangesThisWeek: 3 },
      ['calendar_not_connected', 'no_offers', 'no_needs', 'paused', 'weekly_limit_reached']],
  ])('%s', (_, change, reasons) => {
    expect(eligibilityOf({ ...ready, ...change })).toEqual({ eligible: reasons.length === 0, reasons });
  });
});
