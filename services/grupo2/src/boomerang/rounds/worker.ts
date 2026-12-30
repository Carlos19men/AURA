import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { type Sql, unavailable } from '../../operations/database.js';
import { Jobs, type Lease } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import type { Call } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';
import { ACADEMIC_CATALOG, type AcademicCatalog } from '../academic-catalog.js';
import { AvailabilityReader } from '../availability/reader.js';
import { CALENDAR_CONNECTIONS, type CalendarConnections } from '../calendar.js';
import { enqueueManualRound } from './admission.js';
import { optionFor, RoundMatcher, venueFits, type Profile, type Span, type Venues } from './candidates.js';
import { planRoundForJob } from './plan.js';
import { bookings, candidates, capture, conflict, freeOfBookings, type Input, marginMs, persist } from './repository.js';
import { fits, type RoundOption } from './selection.js';

@Injectable()
export class ManualRounds implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly stop = new AbortController();
  private running?: Promise<void>;

  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(ACADEMIC_CATALOG) private readonly catalog: AcademicCatalog | null,
    @Inject(AvailabilityReader) private readonly calendar: AvailabilityReader,
    @Inject(CALENDAR_CONNECTIONS) private readonly connections: CalendarConnections,
    @Inject(RoundMatcher) private readonly matcher: RoundMatcher,
  ) {}

  start(call: Call) {
    return enqueueManualRound(this.jobs, call, this.clock, async (db, jobId, note) => {
      // Never turn an absent BM-03 implementation into a successful empty round.
      if (!this.matcher.generate || !this.catalog || !this.connections.roundSubjects) throw conflict();
      await capture(db, jobId, note, this.clock(), this.connections.roundSubjects(), this.catalog);
    });
  }

  onApplicationBootstrap() {
    if (this.matcher.generate && this.config.databaseUrl && this.catalog) this.running = this.loop();
  }

  async onModuleDestroy() {
    this.stop.abort();
    await this.running;
  }

  private async loop() {
    const { signal } = this.stop;
    while (!signal.aborted) {
      try {
        if (await this.tick()) continue;
      } catch {
        Logger.error('Round worker could not access the queue', ManualRounds.name);
      }
      await sleep(1000, undefined, { signal }).catch(() => undefined);
    }
  }

  private async profiles(db: Sql, input: Input) {
    const catalog = this.catalog;
    if (!catalog) return unavailable();
    const rows = await candidates(db, input);
    return rows.filter(p => {
      p.offers = p.offers.filter(e => catalog.hasSubject(e.subjectId));
      p.needs = p.needs.filter(e => catalog.hasSubject(e.subjectId));
      p.campuses = p.campuses.filter(id => catalog.hasCampus(id));
      return p.offers.length && (p.role === 'volunteer_tutor' || p.needs.length);
    });
  }

  private async windows(input: Input, owners: Map<string, string>, renew: () => Promise<boolean>, busy = new Map<string, Span[]>()) {
    const range = { from: this.clock().toISOString(), to: input.horizon_to.toISOString() };
    const result = new Map<string, Venues | null>();
    const entries = [...owners];
    // Bound concurrent Calendar reads. No database lock spans a network call.
    for (let offset = 0; offset < entries.length; offset += 8) {
      if (!await renew()) throw conflict();
      await Promise.all(entries.slice(offset, offset + 8).map(async ([id, owner]) => {
        try {
          const reserved = (busy.get(id) ?? []).map(([a, b]) => ({
            startAt: new Date(a).toISOString(), endAt: new Date(b).toISOString(),
          }));
          const data = await this.calendar.forRound(owner, range, reserved);
          const locations = new Map<string | null, Span[]>();
          for (const [campus, spans] of data) {
            locations.set(campus, spans.map(w => [Date.parse(w.startAt), Date.parse(w.endAt)]));
          }
          result.set(id, locations);
        } catch (error) {
          if (!(error instanceof ProblemException)) throw error;
          if (error.code !== 'EXTERNAL_AUTHORIZATION_REQUIRED' && error.code !== 'RESOURCE_NOT_FOUND') result.set(id, null);
        }
      }));
    }
    return result;
  }

  tick() {
    return this.jobs.runOne('boomerang_iniciar_ronda', job => this.execute(job));
  }

  private async execute(job: Lease) {
    const started = this.clock();
    const { input, rows, previous } = await this.jobs.transaction(async db => {
      const [input] = await db.$queryRaw<Input[]>`SELECT * FROM grupo2.round_inputs WHERE job_id=${job.id}`;
      if (!input) throw conflict();
      const rows = await this.profiles(db, input);
      return { input, rows, previous: await bookings(db, input, rows) };
    });
    const owners = new Map(rows.map(p => [p.id, p.owner]));
    const renew = () => this.jobs.renew(job, 0, input.roster.length);
    const venues = await this.windows(input, owners, renew, previous.busy);
    const windows = new Map<string, Span[] | null>();
    const people = new Map<string, Profile>();
    for (const { owner: _owner, ...p } of rows) {
      const locations = venues.get(p.id);
      if (locations === undefined) {
        previous.roster.delete(p.id);
        continue;
      }
      people.set(p.id, p);
      windows.set(p.id, locations ? [...locations.values()].flat().sort((a, b) => a[0] - b[0]) : null);
    }
    const snapshot = {
      profiles: [...people.values()], roster: previous.roster, windows, venues, horizon: [+input.requested_at, +input.horizon_to] as const,
      responseDeadline: +input.response_deadline, marginMs, now: +this.clock(),
    };
    if (people.size && ![...windows.values()].some(Boolean)) return unavailable();
    if (!this.matcher.generate) return unavailable();
    if (!await renew()) throw conflict();
    const proposals = await this.matcher.generate({ ...structuredClone(snapshot), renew });
    const options = proposals.map(p => optionFor(p, people)).filter(o =>
      venueFits(o, venues) && freeOfBookings(o, previous.busy));
    const plan = await planRoundForJob(options, snapshot, { now: () => +this.clock(), renew });
    const participants = new Set(plan.selected.flatMap(o => o.members.map(m => m.id)));
    const latest = await this.windows(input, new Map([...owners].filter(([id]) => participants.has(id))), renew);
    for (const option of plan.selected) {
      if (option.members.some(m => !latest.get(m.id))) return unavailable();
      if (!venueFits(option, latest)) throw conflict();
    }
    if (!await renew()) throw conflict();

    // Jobs.finish fences this transaction with the current lease and commits
    // the operation result together with the entire proposal set and outbox.
    return async (db: Sql) => {
      const ids = JSON.stringify([...participants]);
      await db.$queryRaw`SELECT participant_id FROM grupo2.profiles
        WHERE participant_id IN (SELECT jsonb_array_elements_text(${ids}::jsonb)) ORDER BY participant_id FOR UPDATE`;
      const current = await this.profiles(db, input);
      const allowed = new Map(current.map(p => [p.id, p]));
      const { roster, busy } = await bookings(db, input, current);
      const checked: RoundOption[] = [];
      for (const option of plan.selected) {
        if (option.members.some(m => !allowed.has(m.id)) || !freeOfBookings(option, busy) ||
          !fits(option, checked, roster)) throw conflict();
        optionFor(option, allowed);
        checked.push(option);
      }
      const now = this.clock();
      if (now >= input.response_deadline) throw conflict();
      const { eligibleParticipants, matchedParticipants, skippedCalendarUnavailable, solution } = plan;
      return persist(db, input, started, now, owners, plan.selected,
        { eligibleParticipants, matchedParticipants, skippedCalendarUnavailable, solution });
    };
  }
}
