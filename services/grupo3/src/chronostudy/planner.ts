import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { contract } from '../contracts.js';
import { freeWindows, iso, type Interval } from './availability.js';
import { allocate, estimateMinutes, minute } from './allocation.js';

export type Assessment = {
  evaluationId: string;
  topic: string;
  dueAt: string;
  weightPercent: number;
  difficulty: number;
  mastery: number;
};
export type Schedule = {
  source: 'manual' | 'syncacademia';
  asOf: string;
  periodId: string;
  windows: Interval[];
  busy: Interval[];
  assessments: Assessment[];
  minimumMinutes: number;
};

export type Revision = { schedule: Schedule; missedSessionIds: string[] };

type Session = { sessionId: string; evaluationId: string; interval: Interval };
type Effort = { evaluationId: string; estimatedMinutes: number; unscheduledMinutes: number };
export type Plan = {
  planId: string;
  expiresAt: string;
  free: Interval[];
  effort: Effort[];
  sessions: Session[];
};
const validate = contract<Schedule>('chronostudy', 'Schedule');

@Injectable()
export class StudyPlanner {
  create(schedule: Schedule, now = Date.now()): Plan {
    return this.build(schedule, now, new Map());
  }

  revise(parent: Plan, change: Revision, now = Date.now(), prior?: Schedule): Plan {
    const missed = new Set(change.missedSessionIds);
    const work = new Map<string, { done: number; missed: number }>();
    // A revision stores outstanding work. Carry forward credit from earlier versions.
    if (prior) {
      for (const exam of prior.assessments) {
        const saved = parent.effort.find((e) => e.evaluationId === exam.evaluationId);
        if (!saved) continue;
        const completed = Math.max(0, estimateMinutes(exam, prior.minimumMinutes) - saved.estimatedMinutes);
        work.set(exam.evaluationId, { done: completed, missed: 0 });
      }
    }
    const ids = new Set(change.schedule.assessments.map((a) => a.evaluationId));
    if (missed.size !== change.missedSessionIds.length) throw new RangeError('Duplicate missed session');
    for (const session of parent.sessions) {
      const key = session.evaluationId;
      const state = work.get(key) ?? { done: 0, missed: 0 };
      const end = Date.parse(session.interval.end);
      const duration = (end - Date.parse(session.interval.start)) / minute;
      if (missed.delete(session.sessionId)) {
        if (!ids.has(key)) throw new RangeError('Missing assessment for a missed session');
        state.missed += duration;
      } else if (end <= now) state.done += duration;
      work.set(key, state);
    }
    if (missed.size) throw new RangeError('Unknown missed session');
    return this.build(change.schedule, now, work);
  }

  private build(schedule: Schedule, now: number, work: Map<string, { done: number; missed: number }>): Plan {
    if (!validate(schedule) || !schedule.periodId.trim() || !Number.isFinite(now)) {
      throw new RangeError('Invalid study schedule');
    }
    if (schedule.source !== 'manual')
      throw new Error('Linked schedules require a verified provider snapshot');
    const { windows, busy, assessments, minimumMinutes: minimum } = schedule;
    if (new Set(assessments.map((a) => a.evaluationId)).size !== assessments.length) {
      throw new RangeError('Duplicate assessment');
    }
    const free = freeWindows(windows, busy, minimum, now);
    let remaining = free.map((slot) => ({ start: Date.parse(slot.start), end: Date.parse(slot.end) }));
    const sessions: Session[] = [];
    const effort: Effort[] = [];

    for (const exam of assessments.toSorted((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt))) {
      const deadline = Date.parse(exam.dueAt);
      if (!(deadline > Date.parse(schedule.asOf)) || !exam.topic.trim() || !exam.evaluationId.trim()) {
        throw new RangeError('Invalid assessment or deadline');
      }
      const { evaluationId } = exam;
      const previous = work.get(evaluationId);
      const estimatedMinutes = Math.max(
        previous?.missed ?? 0,
        estimateMinutes(exam, minimum) - (previous?.done ?? 0),
      );
      const result = allocate(remaining, deadline, estimatedMinutes, minimum);
      remaining = result.remaining;
      for (const slot of result.sessions) {
        sessions.push({ sessionId: randomUUID(), evaluationId, interval: iso(slot) });
      }
      effort.push({ evaluationId, estimatedMinutes, unscheduledMinutes: result.pending });
    }
    sessions.sort((a, b) => Date.parse(a.interval.start) - Date.parse(b.interval.start));
    return {
      planId: randomUUID(),
      expiresAt: new Date(now + 30 * 1440 * minute).toISOString(),
      free,
      effort,
      sessions,
    };
  }
}
