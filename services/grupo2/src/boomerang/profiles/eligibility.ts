export interface Candidate {
  state: 'active' | 'paused';
  role: 'exchange' | 'volunteer_tutor';
  calendarConnected: boolean;
  usableOffers: number;
  usableNeeds: number;
  exchangesThisWeek: number;
  maxExchangesPerWeek: number;
}

type Reason = 'calendar_not_connected' | 'no_offers' | 'no_needs' | 'paused' | 'weekly_limit_reached';

/** Says whether a profile enters the next round and, if not, every reason why. */
export function eligibilityOf(candidate: Candidate) {
  const checks: [Reason, boolean][] = [
    ['calendar_not_connected', !candidate.calendarConnected],
    ['no_offers', candidate.usableOffers === 0],
    ['no_needs', candidate.role === 'exchange' && candidate.usableNeeds === 0],
    ['paused', candidate.state === 'paused'],
    ['weekly_limit_reached', candidate.exchangesThisWeek >= candidate.maxExchangesPerWeek],
  ];
  const reasons = checks.filter(([, applies]) => applies).map(([reason]) => reason);
  return { eligible: reasons.length === 0, reasons };
}
