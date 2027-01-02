import { Injectable } from '@nestjs/common';
import { ProblemException } from '../../shared/problem.js';
import type { Capacity, RoundOption } from './selection.js';

export type Span = readonly [number, number];
// A null venue is online. A null calendar means a failed read, never a free day.
export type Venues = ReadonlyMap<string | null, readonly Span[]>;
type Subject = { subjectId: string; topicIds: string[]; neededBy?: string | null };
export interface Profile {
  id: string;
  version: number;
  role: 'exchange' | 'volunteer_tutor';
  modalities: string[];
  campuses: string[];
  minutes: number;
  maximum: number;
  priority: boolean;
  reputation?: number | null; // Average rating, 1 to 5, only after three reviews.
  offers: Subject[];
  needs: Subject[];
}
export interface Leg {
  teacherId: string;
  learnerId: string;
  subjectId: string;
  topicIds: string[];
  modality: 'online' | 'in_person';
  campusId: string | null;
  start: number;
  end: number;
}
export interface Proposal {
  id: string;
  exchangeKey: string;
  quality: number;
  kind: 'cycle' | 'chain';
  sessions: Leg[];
}
export interface MatchingInput {
  profiles: readonly Profile[];
  windows: ReadonlyMap<string, readonly Span[] | null>;
  venues: ReadonlyMap<string, Venues | null>;
  roster: ReadonlyMap<string, Capacity>;
  horizon: Span;
  responseDeadline: number;
  marginMs: number;
  now: number;
  renew: () => Promise<boolean>;
}

// BM-03 implements this port. It receives no owner IDs, tokens or private calendar events.
@Injectable()
export class RoundMatcher {
  generate?(input: MatchingInput): Promise<readonly Proposal[]>;
}

// Monday in Caracas. The same exchange consumes one place per participant and local week.
export function weekOf(start: number) {
  const date = new Date(start - 4 * 3600_000);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

const invalid = () => new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');

function supports(list: Subject[], leg: Leg) {
  return list.some(entry => entry.subjectId === leg.subjectId &&
    (!entry.topicIds.length || (leg.topicIds.length && leg.topicIds.every(id => entry.topicIds.includes(id)))));
}

// Derive all quotas and occupied slots from the same sessions we will persist.
// A cycle has one incoming and one outgoing leg per person. A chain has one source.
export function optionFor(proposal: Proposal, profiles: ReadonlyMap<string, Profile>): RoundOption & Proposal {
  const { sessions, kind } = proposal;
  const teachers = new Set(sessions.map(s => s.teacherId));
  const learners = new Set(sessions.map(s => s.learnerId));
  const ids = new Set([...teachers, ...learners]);
  if (ids.size < 2 || ids.size > 3 || teachers.size !== sessions.length || learners.size !== sessions.length ||
      (kind !== 'cycle' && kind !== 'chain') || sessions.length !== ids.size - (kind === 'chain' ? 1 : 0)) throw invalid();
  for (const leg of sessions) {
    const teacher = profiles.get(leg.teacherId);
    const learner = profiles.get(leg.learnerId);
    if (!teacher || !learner || teacher === learner || learner.role !== 'exchange' ||
        (teacher.role === 'volunteer_tutor') !== !learners.has(teacher.id) ||
        !Number.isSafeInteger(leg.start) || !Number.isSafeInteger(leg.end) ||
        teacher.minutes !== learner.minutes || leg.end - leg.start !== teacher.minutes * 60_000 ||
        (leg.modality === 'online' ? leg.campusId !== null : !leg.campusId) ||
        ![teacher, learner].every(p => p.modalities.includes(leg.modality) &&
          (!leg.campusId || p.campuses.includes(leg.campusId))) ||
        !supports(teacher.offers, leg) || !supports(learner.needs, leg) ||
        leg.topicIds.some(id => ![...teacher.offers, ...learner.needs].some(e =>
          e.subjectId === leg.subjectId && e.topicIds.includes(id))) ||
        new Set(leg.topicIds).size !== leg.topicIds.length || leg.topicIds.length > 10) throw invalid();
  }
  const members = [...ids].map(id => {
    const slots = sessions.filter(s => s.teacherId === id || s.learnerId === id).map(s => [s.start, s.end] as const);
    return { id, slots, weeks: [...new Set(slots.map(([start]) => weekOf(start)))] };
  });
  return { ...proposal, members };
}

export function venueFits(option: Proposal, venues: MatchingInput['venues']) {
  return option.sessions.every(leg => [leg.teacherId, leg.learnerId].every(id =>
    venues.get(id)?.get(leg.campusId)?.some(([a, b]) => a <= leg.start && leg.end <= b)));
}
