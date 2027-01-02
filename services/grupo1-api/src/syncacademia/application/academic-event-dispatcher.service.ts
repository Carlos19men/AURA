import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import {
  AcademicEventEnv,
  AcademicEventFailureCode,
  AcademicEventLogMessage,
  DEFAULT_DISPATCH_INTERVAL_MS,
  DELIVERY_WINDOW_MS,
  DISPATCH_BATCH_SIZE,
  DISPATCH_LEASE_MS,
  EVENT_RETENTION_MS,
  MAINTENANCE_INTERVAL_MS,
} from '../academic-event.constants.js';
import {
  buildAcademicEventEnvelope,
  computeRetryDelayMs,
  InvalidAcademicEventError,
} from '../domain/academic-event.policy.js';
import {
  ACADEMIC_EVENT_OUTBOX_PORT,
  type AcademicEventOutboxPort,
  type PendingAcademicEvent,
} from './ports/academic-event-outbox.port.js';
import {
  ACADEMIC_EVENT_TRANSPORT_PORT,
  type AcademicEventTransportPort,
} from './ports/academic-event-transport.port.js';

/**
 * Delivers committed academic events outside the request that caused them.
 * Delivery is at least once: consumers deduplicate by `eventId`.
 */
@Injectable()
export class AcademicEventDispatcherService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(AcademicEventDispatcherService.name);
  private timer: NodeJS.Timeout | null = null;
  private currentRun: Promise<void> | null = null;
  private lastMaintenanceAt = 0;

  constructor(
    @Inject(ACADEMIC_EVENT_OUTBOX_PORT)
    private readonly outbox: AcademicEventOutboxPort,
    @Optional()
    @Inject(ACADEMIC_EVENT_TRANSPORT_PORT)
    private readonly transport?: AcademicEventTransportPort,
  ) {}

  onApplicationBootstrap(): void {
    const intervalMs = this.resolveIntervalMs();
    if (intervalMs <= 0) {
      return;
    }
    this.timer = setInterval(() => this.runScheduled(), intervalMs);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.currentRun;
  }

  /** Sends due events in order and returns how many the broker accepted. */
  async dispatchDueEvents(now: Date = new Date()): Promise<number> {
    if (!this.transport) {
      return 0;
    }

    let published = 0;
    const events = await this.outbox.findDueEvents(now, DISPATCH_BATCH_SIZE);
    for (const event of events) {
      // Each lease starts at its own claim, however long earlier sends took.
      const claimedAt = new Date(Math.max(now.getTime(), Date.now()));
      const isClaimed = await this.outbox.claimEvent({
        id: event.id,
        attempts: event.attempts,
        leaseUntil: new Date(claimedAt.getTime() + DISPATCH_LEASE_MS),
      });
      if (!isClaimed) {
        continue;
      }

      const outcome = await this.deliver(event, this.transport, claimedAt);
      if (outcome === AcademicEventFailureCode.TRANSPORT_ERROR) {
        // The broker is unavailable; the remaining events wait for the next run.
        break;
      }
      if (outcome === null) {
        published += 1;
      }
    }
    return published;
  }

  /** Fails events past the delivery window and purges the expired log. */
  async runMaintenance(now: Date = new Date()): Promise<void> {
    const expired = await this.outbox.expirePendingEvents(
      new Date(now.getTime() - DELIVERY_WINDOW_MS),
    );
    if (expired > 0) {
      this.logger.warn({
        message: AcademicEventLogMessage.EVENTS_EXPIRED,
        count: expired,
      });
    }
    await this.outbox.deleteEventsCreatedBefore(
      new Date(now.getTime() - EVENT_RETENTION_MS),
    );
  }

  private async deliver(
    event: PendingAcademicEvent,
    transport: AcademicEventTransportPort,
    now: Date,
  ): Promise<AcademicEventFailureCode | null> {
    try {
      await transport.publish(buildAcademicEventEnvelope(event));
    } catch (error) {
      if (error instanceof InvalidAcademicEventError) {
        this.logger.error({
          message: AcademicEventLogMessage.EVENT_REJECTED,
          eventId: event.eventId,
        });
        await this.outbox.markFailed(
          event.id,
          AcademicEventFailureCode.INVALID_EVENT,
        );
        return AcademicEventFailureCode.INVALID_EVENT;
      }

      const attempts = event.attempts + 1;
      this.logger.warn({
        message: AcademicEventLogMessage.DELIVERY_FAILED,
        eventId: event.eventId,
        attempts,
      });
      await this.outbox.scheduleRetry({
        id: event.id,
        nextAttemptAt: new Date(now.getTime() + computeRetryDelayMs(attempts)),
        failureCode: AcademicEventFailureCode.TRANSPORT_ERROR,
      });
      return AcademicEventFailureCode.TRANSPORT_ERROR;
    }

    await this.outbox.markPublished(event.id, now);
    return null;
  }

  private runScheduled(): void {
    if (this.currentRun) {
      return;
    }
    this.currentRun = this.runOnce()
      .catch((error: unknown) => {
        this.logger.error({
          message: AcademicEventLogMessage.RUN_FAILED,
          errorName: error instanceof Error ? error.name : undefined,
        });
      })
      .finally(() => {
        this.currentRun = null;
      });
  }

  private async runOnce(): Promise<void> {
    const now = new Date();
    if (now.getTime() - this.lastMaintenanceAt >= MAINTENANCE_INTERVAL_MS) {
      this.lastMaintenanceAt = now.getTime();
      await this.runMaintenance(now);
    }
    await this.dispatchDueEvents(now);
  }

  private resolveIntervalMs(): number {
    const raw = process.env[AcademicEventEnv.DISPATCH_INTERVAL_MS]?.trim();
    const parsed = raw ? Number(raw) : DEFAULT_DISPATCH_INTERVAL_MS;
    return Number.isInteger(parsed) ? parsed : DEFAULT_DISPATCH_INTERVAL_MS;
  }
}
