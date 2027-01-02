import { createHash } from 'node:crypto';
import { ProblemException } from '../../shared/problem.js';

export const ratingWindow = 7 * 24 * 60 * 60 * 1000;

// The caller supplies confirmed reports with the actor from verified context.
type Report = { actorId: string; held: boolean; rating: number | null; recordedAt: string };
export type SessionSnapshot = {
  sessionId: string; teacher: { participantId: string }; learner: { participantId: string };
  startAt: string; endAt: string; state: 'completed' | 'not_held' | 'cancelled';
  reports: readonly Report[];
};
export type Rules = { rulesVersion: string; pointsPerTaughtMinute: number; pointsPerMaterialContribution: null };
type Entry = {
  entryId: string; kind: 'session_taught'; points: number; source: { kind: 'session'; id: string };
  rulesVersion: string; occurredAt: string;
};

function reportsFor(session: SessionSnapshot, now: number) {
  const reports = new Map<string, Report>();
  const end = Date.parse(session.endAt);
  for (const report of session.reports) {
    const { actorId, rating, held } = report;
    if (actorId !== session.teacher.participantId && actorId !== session.learner.participantId) {
      throw new ProblemException('ACCESS_DENIED');
    }
    const at = Date.parse(report.recordedAt);
    if (!(at >= end && at < end + ratingWindow && at <= now)) throw new ProblemException('STATE_CONFLICT');
    if (typeof held !== 'boolean' || (held
      ? rating === null || !Number.isInteger(rating) || rating < 1 || rating > 5
      : rating !== null)) throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
    const prior = reports.get(actorId);
    if (prior && (prior.held !== held || prior.rating !== rating)) throw new ProblemException('STATE_CONFLICT');
    if (!prior || at < Date.parse(prior.recordedAt)) reports.set(actorId, report);
  }
  return reports;
}

// Rebuild from current snapshots. D08 is open: never post credits or compensating entries.
export function settleFor(userId: string, sessions: readonly SessionSnapshot[], asOf: string, simulationRules?: Rules) {
  const now = Date.parse(asOf);
  if (!Number.isFinite(now) || (simulationRules && (!simulationRules.rulesVersion.trim() ||
      !Number.isSafeInteger(simulationRules.pointsPerTaughtMinute) ||
      simulationRules.pointsPerTaughtMinute < 0 || simulationRules.pointsPerMaterialContribution !== null))) {
    throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
  }
  const byId = new Map<string, SessionSnapshot>();
  for (const s of sessions) {
    const prior = byId.get(s.sessionId);
    if (!prior) { byId.set(s.sessionId, s); continue; }
    if (prior.teacher.participantId !== s.teacher.participantId || prior.learner.participantId !== s.learner.participantId ||
        prior.startAt !== s.startAt || prior.endAt !== s.endAt) throw new ProblemException('STATE_CONFLICT');
    byId.set(s.sessionId, { ...s, state: prior.state === 'completed' ? s.state : prior.state,
      reports: [...prior.reports, ...s.reports] });
  }

  let taught = 0, received = 0, completedSessions = 0, ratingsCount = 0, sum = 0;
  const entries: Entry[] = [];
  for (const s of byId.values()) {
    const teacher = s.teacher.participantId, learner = s.learner.participantId;
    if (s.state !== 'completed' || (teacher !== userId && learner !== userId)) continue;
    const end = Date.parse(s.endAt);
    const minutes = (end - Date.parse(s.startAt)) / 60_000;
    if (teacher === learner || !Number.isSafeInteger(minutes) || minutes <= 0 || end > now) {
      throw new ProblemException('STATE_CONFLICT');
    }
    const reports = reportsFor(s, now);
    if (reports.get(teacher)?.held === false || reports.get(learner)?.held === false) continue;
    completedSessions++;
    const score = reports.get(userId === teacher ? learner : teacher)?.rating;
    if (score != null) { ratingsCount++; sum += score; }
    if (userId === learner) { received += minutes; continue; }
    taught += minutes;
    const confirmed = reports.get(learner);
    if (!simulationRules || (!confirmed && now < end + ratingWindow)) continue;
    const occurredAt = new Date(confirmed ? Date.parse(confirmed.recordedAt) : end + ratingWindow).toISOString();
    const key = JSON.stringify([s.sessionId, teacher, 'session_taught']);
    entries.push({
      entryId: createHash('sha256').update(key).digest('hex'), kind: 'session_taught',
      points: minutes * simulationRules.pointsPerTaughtMinute, source: { kind: 'session', id: s.sessionId },
      rulesVersion: simulationRules.rulesVersion, occurredAt,
    });
  }

  entries.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.entryId.localeCompare(b.entryId));
  const earnedTotal = entries.reduce((total, entry) => total + entry.points, 0);
  if (!Number.isSafeInteger(earnedTotal)) throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
  return {
    balance: { hoursTaught: taught / 60, hoursReceived: received / 60, balanceHours: (taught - received) / 60,
      completedSessions, reputation: { average: ratingsCount < 3 ? null : sum / ratingsCount, ratingsCount }, asOf },
    simulation: simulationRules ? { entries, account: {
      balance: earnedTotal, earnedTotal, transferable: false, rules: { ...simulationRules }, asOf,
    } } : null,
  };
}
