import { Body, Controller, Get, Headers, Inject, Param, Post } from '@nestjs/common';
import type { IncomingHttpHeaders } from 'node:http';
import ical from 'ical-generator';
import { contract } from '../contracts.js';
import { Access } from '../shared/access.js';
import { Database, type Transaction } from '../shared/database.js';
import { Fault, success, validId } from '../shared/http.js';
import { StudyPlanner, type Plan, type Revision, type Schedule } from './planner.js';

const revision = contract<Revision>('chronostudy', 'Revision');

async function owned(tx: Transaction, ownerId: string, id: string) {
  if (!validId(id)) throw new Fault(404, 'PLAN_NOT_FOUND');
  const row = await tx.studyPlan.findFirst({ where: { id, ownerId, expiresAt: { gt: new Date() } } });
  if (!row) throw new Fault(404, 'PLAN_NOT_FOUND');
  return { schedule: row.schedule as Schedule, plan: row.plan as Plan };
}

function response(plan: Plan, requestId?: string) {
  const partial = plan.effort.some((e) => e.unscheduledMinutes > 0);
  return success(
    plan,
    partial ? ['Queda tiempo de estudio sin asignar.'] : [],
    partial ? ['sessions'] : [],
    requestId,
  );
}

@Controller('api/v1/chronostudy/planes')
export class PlansController {
  constructor(
    @Inject(Access) private readonly access: Access,
    @Inject(Database) private readonly db: Database,
    @Inject(StudyPlanner) private readonly planner: StudyPlanner,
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

  private async save(
    intent: Awaited<ReturnType<Access['write']>>,
    schedule: Schedule,
    change?: { parentId: string; body: Revision },
  ) {
    const { ownerId, requestId } = intent;
    const result = await this.db.once(
      intent,
      async (tx, id) => {
        if (schedule?.source === 'syncacademia') throw new Fault(503, 'LINKED_SCHEDULE_PENDING');
        const original = change ? await owned(tx, ownerId, change.parentId) : null;
        if (original && original.schedule.periodId !== schedule.periodId)
          throw new Fault(422, 'PERIOD_CHANGED');
        const plan =
          original && change
            ? this.planner.revise(original.plan, change.body, Date.now(), original.schedule)
            : this.planner.create(schedule);
        plan.planId = id;
        await tx.studyPlan.create({
          data: { id, ownerId, parentId: change?.parentId, schedule, plan, expiresAt: plan.expiresAt },
        });
        return plan;
      },
      async (tx, id) => (await owned(tx, ownerId, id)).plan,
    );
    return response(result, requestId);
  }

  @Get(':planId')
  async read(@Headers() headers: IncomingHttpHeaders, @Param('planId') id: string) {
    const ownerId = await this.access.read(headers, 'chronostudy:read');
    return response((await owned(this.db, ownerId, id)).plan);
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
      ['La copia no se actualiza sola. Vuelva a importar el archivo si cambia de plan.'],
    );
  }
}
