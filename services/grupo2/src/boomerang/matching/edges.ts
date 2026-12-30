import type { Leg, MatchingInput, Profile } from '../rounds/candidates.js';
import { startsFor } from './schedule.js';

const day = 86_400_000;
const caracas = 4 * 3600_000;
const maxTopics = 10;

/** Each component goes from 0 to 1. A null reputation is missing data, not a bad reputation. */
export interface Components {
  affinity: number;
  urgency: number;
  reputation: number | null;
}

export interface Subject extends Pick<Leg, 'subjectId' | 'topicIds'> {
  neededBy: string | null;
  components: Components;
}

/** Teacher can help learner at some common hour. The hour decides which subject is best. */
export interface Edge extends Pick<Leg, 'teacherId' | 'learnerId'> {
  /** Shared places, online (null) first. */
  venues: (string | null)[];
  subjects: Subject[];
  /** Best score at the earliest common hour. No later hour can improve it. */
  score: number;
}

// Provisional until D08 is settled: declared urgency, then affinity, then reputation.
const weights = { urgency: 0.5, affinity: 0.3, reputation: 0.2 };

/** Integer from 0 to 1000, so that adding qualities never depends on rounding. */
function scoreOf({ affinity, urgency, reputation }: Components) {
  const known = weights.urgency * urgency + weights.affinity * affinity;
  const score = reputation === null
    ? known / (weights.urgency + weights.affinity)
    : known + weights.reputation * reputation;
  return Math.round(score * 1000);
}

/** End of the declared day in Caracas. */
const endOfDay = (date: string) => Date.parse(date + 'T00:00:00Z') + caracas + day;

function urgencyOf(neededBy: string | null, { now, horizon }: MatchingInput) {
  if (!neededBy) return 0;
  // A date already past is discarded in componentsAt, like any session after it.
  return Math.max(0, 1 - (endOfDay(neededBy) - now) / (horizon[1] - horizon[0] + day));
}

// An empty list means the whole subject.
function sharedTopics(offered: string[], needed: string[]) {
  if (!offered.length || !needed.length) return { topicIds: offered.length ? offered : needed, affinity: offered.length ? 0.5 : 1 };
  const topicIds = needed.filter(id => offered.includes(id));
  return topicIds.length ? { topicIds, affinity: topicIds.length / needed.length } : null;
}

function sharedVenues(a: Profile, b: Profile) {
  const both = (modality: string) => a.modalities.includes(modality) && b.modalities.includes(modality);
  return [
    ...(both('online') ? [null] : []),
    ...(both('in_person') ? a.campuses.filter(id => b.campuses.includes(id)).sort() : []),
  ];
}

/** A session after the declared date no longer helps with that evaluation. */
function componentsAt({ neededBy, components }: Subject, end: number): Components {
  return neededBy && end > endOfDay(neededBy) ? { ...components, urgency: 0 } : components;
}

/** The subject with the best score for a session that finishes at `end`. */
export function bestSubject({ subjects }: Pick<Edge, 'subjects'>, end: number) {
  return subjects
    .map(({ subjectId, topicIds, ...rest }) => {
      const components = componentsAt({ subjectId, topicIds, ...rest }, end);
      return { subjectId, topicIds, components, score: scoreOf(components) };
    })
    .reduce((best, next) => (next.score > best.score || (next.score === best.score && next.subjectId < best.subjectId) ? next : best));
}

/** What teacher can explain to learner, or null when they are not compatible. */
export function edgeBetween(teacher: Profile, learner: Profile, input: MatchingInput): Edge | null {
  // Different session lengths are not combined until D08 says how.
  if (teacher.id === learner.id || learner.role !== 'exchange' || teacher.minutes !== learner.minutes) return null;
  const subjects: Subject[] = [];
  for (const need of learner.needs) {
    for (const offer of teacher.offers) {
      const topics = offer.subjectId === need.subjectId && sharedTopics(offer.topicIds, need.topicIds);
      if (!topics) continue;
      const neededBy = need.neededBy ?? null;
      subjects.push({
        subjectId: need.subjectId, topicIds: [...new Set(topics.topicIds)].sort().slice(0, maxTopics), neededBy,
        components: {
          affinity: topics.affinity, urgency: urgencyOf(neededBy, input),
          reputation: teacher.reputation == null ? null : (teacher.reputation - 1) / 4,
        },
      });
    }
  }
  if (!subjects.length) return null;
  const couple = { teacherId: teacher.id, learnerId: learner.id, venues: sharedVenues(teacher, learner) };
  // A couple without a common hour must not take the place of one that has it.
  const starts = startsFor(couple, teacher.minutes, input);
  if (!starts.length) return null;
  const earliest = Math.min(...starts.map(({ first }) => first)) + teacher.minutes * 60_000;
  return { ...couple, subjects, score: bestSubject({ subjects }, earliest).score };
}
