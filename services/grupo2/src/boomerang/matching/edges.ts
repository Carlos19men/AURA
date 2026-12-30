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

/** Teacher can help learner with this subject at some common hour. Schedules are resolved later. */
export interface Edge extends Pick<Leg, 'teacherId' | 'learnerId' | 'subjectId' | 'topicIds'> {
  /** Shared places, online (null) first. */
  venues: (string | null)[];
  neededBy: string | null;
  components: Components;
  score: number;
}

// Provisional until D08 is settled: declared urgency, then affinity, then reputation.
const weights = { urgency: 0.5, affinity: 0.3, reputation: 0.2 };

/** Integer from 0 to 1000, so that adding qualities never depends on rounding. */
export function scoreOf({ affinity, urgency, reputation }: Components) {
  const known = weights.urgency * urgency + weights.affinity * affinity;
  const score = reputation === null
    ? known / (weights.urgency + weights.affinity)
    : known + weights.reputation * reputation;
  return Math.round(score * 1000);
}

/** End of the declared day in Caracas. */
export const endOfDay = (date: string) => Date.parse(date + 'T00:00:00Z') + caracas + day;

function urgencyOf(neededBy: string | null, { now, horizon }: MatchingInput) {
  if (!neededBy) return 0;
  const left = endOfDay(neededBy) - now;
  return left <= 0 ? 0 : Math.max(0, 1 - left / (horizon[1] - horizon[0] + day));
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

/** The best subject that teacher can explain to learner, or null when they are not compatible. */
export function edgeBetween(teacher: Profile, learner: Profile, input: MatchingInput): Edge | null {
  // Different session lengths are not combined until D08 says how.
  if (teacher.id === learner.id || learner.role !== 'exchange' || teacher.minutes !== learner.minutes) return null;
  let best: Edge | null = null;
  let venues: Edge['venues'] | undefined;
  for (const need of learner.needs) {
    for (const offer of teacher.offers) {
      if (offer.subjectId !== need.subjectId) continue;
      const topics = sharedTopics(offer.topicIds, need.topicIds);
      if (!topics) continue;
      if (!venues) {
        venues = sharedVenues(teacher, learner);
        // A couple without a common hour must not take the place of one that has it.
        if (!startsFor({ teacherId: teacher.id, learnerId: learner.id, venues }, teacher.minutes, input).length) return null;
      }
      const neededBy = need.neededBy ?? null;
      const components = {
        affinity: topics.affinity,
        urgency: urgencyOf(neededBy, input),
        reputation: teacher.reputation == null ? null : (teacher.reputation - 1) / 4,
      };
      const score = scoreOf(components);
      if (best && (score < best.score || (score === best.score && best.subjectId <= need.subjectId))) continue;
      best = {
        teacherId: teacher.id, learnerId: learner.id, subjectId: need.subjectId,
        topicIds: [...new Set(topics.topicIds)].sort().slice(0, maxTopics), venues, neededBy, components, score,
      };
    }
  }
  return best;
}
