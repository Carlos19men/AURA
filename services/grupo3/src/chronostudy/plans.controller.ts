import { Body, Controller, Get, Headers, Inject, Param, Post } from '@nestjs/common';
import type { IncomingHttpHeaders } from 'node:http';
import ical from 'ical-generator';
import { contract } from '../contracts.js';
import { Access } from '../shared/access.js';
import { Database, type Transaction } from '../shared/database.js';
import { Fault, success, validId } from '../shared/http.js';
import { SyncAcademia, academicReader } from './academic-reader.js';
import {
  ChangeTracker,
  validSchedule,
  readSnapshot,
  type AcademicSnapshot,
  type AcademicReference,
} from './syncacademia.js';
import { StudyPlanner, type Plan, type Revision, type Schedule } from './planner.js';

type Intent = Awaited<ReturnType<Access['write']>>;
type Change = { parentId: string; body: Revision };
type SavedSchedule = Schedule & { academic?: AcademicReference };
const revision = contract<Revision>('chronostudy', 'Revision');

async function owned(tx: Transaction, ownerId: string, id: string) {
  if (!validId(id)) throw new Fault(404, 'PLAN_NOT_FOUND');
  const row = await tx.studyPlan.findFirst({ where: { id, ownerId, expiresAt: { gt: new Date() } } });
  if (!row) throw new Fault(404, 'PLAN_NOT_FOUND');
  return { schedule: row.schedule as SavedSchedule, plan: row.plan as Plan };
}

async function parent(tx: Transaction, ownerId: string, periodId: string, id: string) {
  const original = await owned(tx, ownerId, id);
  if (original.schedule.periodId !== periodId) throw new Fault(422, 'PERIOD_CHANGED');
  return original;
}

@Controller('api/v1/chronostudy/planes')
export class PlansController {
  constructor(
    @Inject(Access) private readonly access: Access,
    @Inject(Database) private readonly db: Database,
    @Inject(StudyPlanner) private readonly planner: StudyPlanner,
    @Inject(SyncAcademia) private readonly academics: SyncAcademia,
    @Inject(ChangeTracker) private readonly changes: ChangeTracker,
  ) {}

  @Post()
  async create(@Headers() headers: IncomingHttpHeaders, @Body() schedule: Schedule) {
    const intent = await this.access.write(headers, 'chronostudy_create', schedule);
    return this.save(intent, schedule);
  }

  @Post(':planId/reajustes')
  async revise(
    @Headers() headers: IncomingHttpHeaders,
    @Param('planId') parentId: string,
    @Body() body: Revision,
  ) {
    const intent = await this.access.write(headers, 'chronostudy_revise', body, parentId);
    if (!revision(body)) throw new Fault(422, 'INVALID_REVISION');
    return this.save(intent, body.schedule, { parentId, body });
  }

  private async save(intent: Intent, schedule: Schedule, change?: Change) {
    if (schedule?.source !== 'syncacademia') return this.persist(intent, schedule, change);
    if (!this.academics.forStudent) throw new Fault(503, 'LINKED_SCHEDULE_PENDING');
    if (!validSchedule(schedule)) throw new Fault(422, 'INVALID_SCHEDULE');
    if (!intent.scopes.includes('syncacademia:read') || !intent.academicStamp)
      throw new Fault(403, 'MISSING_ACADEMIC_APPROVAL');

    const { ownerId, requestId, expiresAt } = intent;
    const task = new AbortController();
    const release = this.access.track(ownerId, task);
    const expiry = setTimeout(
      () => task.abort(new Fault(403, 'EXPIRED_APPROVAL')),
      Math.max(0, expiresAt - Date.now()),
    );
    try {
      const prior = await this.db.replayId(intent);
      if (prior) {
        const saved = await owned(this.db, ownerId, prior);
        task.signal.throwIfAborted();
        return this.response(ownerId, saved, requestId);
      }
      // Verify ownership before opening an academic reader. Recheck inside the transaction.
      if (change) await parent(this.db, ownerId, schedule.periodId, change.parentId);
      task.signal.throwIfAborted();
      const get = this.academics.forStudent(ownerId, schedule.periodId, 'syncacademia:read');
      if (!get) throw new Fault(403, 'ACADEMIC_ACCESS_DENIED');
      const snapshot = await readSnapshot(schedule, academicReader(get, task.signal));
      if (snapshot.stamp !== intent.academicStamp) throw new Fault(409, 'RECONFIRM_ASSESSMENT');
      return await this.persist(intent, schedule, change, snapshot, task.signal);
    } finally {
      clearTimeout(expiry);
      release();
    }
  }

  private async persist(
    intent: Intent,
    schedule: Schedule,
    change?: Change,
    snapshot?: AcademicSnapshot,
    signal?: AbortSignal,
  ) {
    const { ownerId, requestId } = intent;
    const result = await this.db.once(
      intent,
      async (tx, id) => {
        const original = change ? await parent(tx, ownerId, schedule.periodId, change.parentId) : null;
        signal?.throwIfAborted();
        if (intent.expiresAt <= Date.now()) throw new Fault(403, 'EXPIRED_APPROVAL');
        if (this.changes.stale(ownerId, schedule?.periodId, snapshot))
          throw new Fault(409, 'REFRESH_SCHEDULE');
        const plan =
          original && change
            ? this.planner.revise(original.plan, change.body, Date.now(), original.schedule, snapshot)
            : this.planner.create(schedule, Date.now(), snapshot);
        plan.planId = id;
        const saved: SavedSchedule = snapshot
          ? {
              ...schedule,
              academic: {
                generatedAt: snapshot.generatedAt,
                exams: snapshot.exams.map(({ evaluationId, version }) => ({ evaluationId, version })),
              },
            }
          : schedule;
        await tx.studyPlan.create({
          data: { id, ownerId, parentId: change?.parentId, schedule: saved, plan, expiresAt: plan.expiresAt },
        });
        signal?.throwIfAborted();
        return { plan, schedule: saved };
      },
      (tx, id) => owned(tx, ownerId, id),
    );
    return this.response(ownerId, result, requestId);
  }

  private warnings(ownerId: string, schedule: SavedSchedule) {
    return this.changes.stale(ownerId, schedule.periodId, schedule.academic)
      ? ['La agenda cambió. Revise los datos antes de reajustar el plan.']
      : [];
  }

  private response(
    ownerId: string,
    { plan, schedule }: Awaited<ReturnType<typeof owned>>,
    requestId?: string,
  ) {
    const partial = plan.effort.some((e) => e.unscheduledMinutes > 0);
    const warnings = this.warnings(ownerId, schedule);
    if (partial) warnings.push('Queda tiempo de estudio sin asignar.');
    return success(plan, warnings, partial ? ['sessions'] : [], requestId);
  }

  @Get(':planId')
  async read(@Headers() headers: IncomingHttpHeaders, @Param('planId') id: string) {
    const ownerId = await this.access.read(headers, 'chronostudy:read');
    return this.response(ownerId, await owned(this.db, ownerId, id));
  }

  @Get(':planId/calendario')
  async calendar(@Headers() headers: IncomingHttpHeaders, @Param('planId') id: string) {
    const ownerId = await this.access.read(headers, 'chronostudy:read');
    const { plan, schedule } = await owned(this.db, ownerId, id);
    const titles = new Map(schedule.assessments.map((item) => [item.evaluationId, item.topic]));
    const calendar = ical({ name: 'ChronoStudy' });
    for (const { sessionId, evaluationId, interval } of plan.sessions) {
      calendar.createEvent({
        id: sessionId,
        summary: titles.get(evaluationId)!,
        start: new Date(interval.start),
        end: new Date(interval.end),
      });
    }
    return success(
      { filename: plan.planId + '.ics', mediaType: 'text/calendar', content: calendar.toString() },
      [
        ...this.warnings(ownerId, schedule),
        'La copia no se actualiza sola. Vuelva a importar el archivo si cambia de plan.',
      ],
    );
  }
}
