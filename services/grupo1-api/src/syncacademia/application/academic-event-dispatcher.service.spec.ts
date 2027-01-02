import { Logger } from '@nestjs/common';
import { vi } from 'vitest';
import {
  AcademicEventFailureCode,
  AcademicEventIdPrefix,
  AcademicEventType,
  DELIVERY_WINDOW_MS,
  EVENT_RETENTION_MS,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
} from '../academic-event.constants.js';
import {
  buildAcademicEventEnvelope,
  computeRetryDelayMs,
  InvalidAcademicEventError,
  resolveEventCorrelationId,
} from '../domain/academic-event.policy.js';
import type { AcademicEventEnvelope } from '../domain/academic-event.types.js';
import { AcademicEventDispatcherService } from './academic-event-dispatcher.service.js';
import type {
  AcademicEventOutboxPort,
  PendingAcademicEvent,
} from './ports/academic-event-outbox.port.js';

// Later than the wall clock, so lease and retry times are deterministic.
const NOW = new Date('2100-01-01T12:00:00.000Z');
const SYNTHETIC_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzeW50aCJ9.c2lnbmF0dXJl';

function buildPendingEvent(
  overrides: Partial<PendingAcademicEvent> = {},
): PendingAcademicEvent {
  return {
    id: 'row-1',
    attempts: 0,
    eventId: 'evt-sa-1',
    eventType: AcademicEventType.EVALUATION_UPDATED,
    resourceId: 'eval-001',
    resourceVersion: 3,
    correlationId: 'req-001',
    ownerExternalId: null,
    operationId: null,
    occurredAt: NOW,
    ...overrides,
  };
}

function createOutbox(events: PendingAcademicEvent[]) {
  return {
    findDueEvents: vi.fn(async () => events),
    claimEvent: vi.fn(async () => true),
    markPublished: vi.fn(async () => undefined),
    scheduleRetry: vi.fn(async () => undefined),
    markFailed: vi.fn(async () => undefined),
    expirePendingEvents: vi.fn(async () => 0),
    deleteEventsCreatedBefore: vi.fn(async () => 0),
  } satisfies AcademicEventOutboxPort;
}

function createTransport() {
  return {
    publish: vi.fn(async (_envelope: AcademicEventEnvelope) => undefined),
  };
}

describe('Academic event policy (SA-16)', () => {
  it.each([
    { eventType: 'syncacademia.desconocido.v1' },
    { resourceVersion: 0 },
    { resourceId: 'free text title' },
    { ownerExternalId: SYNTHETIC_JWT },
    { occurredAt: new Date(Number.NaN) },
  ])('should reject the envelope when the record has %o', (overrides) => {
    expect(() => buildAcademicEventEnvelope(buildPendingEvent(overrides))).toThrow(
      InvalidAcademicEventError,
    );
  });

  it('should replace the correlation id when it carries a token', () => {
    expect(resolveEventCorrelationId('req-001')).toBe('req-001');

    const replaced = resolveEventCorrelationId(SYNTHETIC_JWT);

    expect(replaced).not.toContain(SYNTHETIC_JWT);
    expect(replaced.startsWith(AcademicEventIdPrefix.CORRELATION)).toBe(true);
  });

  it('should grow the retry delay up to its maximum when attempts increase', () => {
    expect(computeRetryDelayMs(1)).toBe(RETRY_BASE_DELAY_MS);
    expect(computeRetryDelayMs(2)).toBe(RETRY_BASE_DELAY_MS * 2);
    expect(computeRetryDelayMs(5_000)).toBe(RETRY_MAX_DELAY_MS);
  });
});

describe('AcademicEventDispatcherService (SA-16)', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should leave events pending when no transport is configured', async () => {
    const outbox = createOutbox([buildPendingEvent()]);

    const published = await new AcademicEventDispatcherService(
      outbox,
    ).dispatchDueEvents(NOW);

    expect(published).toBe(0);
    expect(outbox.claimEvent).not.toHaveBeenCalled();
  });

  it('should not send an event when another instance already claimed it', async () => {
    const outbox = createOutbox([buildPendingEvent()]);
    outbox.claimEvent.mockResolvedValue(false);
    const transport = createTransport();

    await new AcademicEventDispatcherService(outbox, transport).dispatchDueEvents(NOW);

    expect(transport.publish).not.toHaveBeenCalled();
  });

  it('should schedule a retry and stop the run when the transport fails', async () => {
    const outbox = createOutbox([
      buildPendingEvent(),
      buildPendingEvent({ id: 'row-2', eventId: 'evt-sa-2' }),
    ]);
    const transport = createTransport();
    transport.publish.mockRejectedValue(new Error('broker down'));

    const published = await new AcademicEventDispatcherService(
      outbox,
      transport,
    ).dispatchDueEvents(NOW);

    expect(published).toBe(0);
    expect(transport.publish).toHaveBeenCalledTimes(1);
    expect(outbox.scheduleRetry).toHaveBeenCalledWith({
      id: 'row-1',
      nextAttemptAt: new Date(NOW.getTime() + RETRY_BASE_DELAY_MS),
      failureCode: AcademicEventFailureCode.TRANSPORT_ERROR,
    });
    expect(outbox.markPublished).not.toHaveBeenCalled();
  });

  it('should discard an invalid event without blocking the following ones', async () => {
    const outbox = createOutbox([
      buildPendingEvent({ resourceId: 'free text title' }),
      buildPendingEvent({ id: 'row-2', eventId: 'evt-sa-2' }),
    ]);
    const transport = createTransport();

    const published = await new AcademicEventDispatcherService(
      outbox,
      transport,
    ).dispatchDueEvents(NOW);

    expect(published).toBe(1);
    expect(outbox.markFailed).toHaveBeenCalledWith(
      'row-1',
      AcademicEventFailureCode.INVALID_EVENT,
    );
    expect(outbox.markPublished).toHaveBeenCalledWith('row-2', NOW);
  });

  it('should apply the delivery window and retention when maintenance runs', async () => {
    const outbox = createOutbox([]);

    await new AcademicEventDispatcherService(outbox).runMaintenance(NOW);

    expect(outbox.expirePendingEvents).toHaveBeenCalledWith(
      new Date(NOW.getTime() - DELIVERY_WINDOW_MS),
    );
    expect(outbox.deleteEventsCreatedBefore).toHaveBeenCalledWith(
      new Date(NOW.getTime() - EVENT_RETENTION_MS),
    );
  });
});
