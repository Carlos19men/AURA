import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE_CALENDAR_CONNECT_URL } from '../api/chat-api-client';
import { GoogleCalendarConnectionStatus } from '../api/chat-api.types';
import type {
  GoogleCalendarStatusData,
  GoogleCalendarSyncResultData,
} from '../api/chat-api.types';
import { GOOGLE_CALENDAR_COPY } from '../constants/copy';
import { formatCaracasDateTime } from '../utils/agenda-week';
import { GoogleCalendarConnectionCard } from './GoogleCalendarConnectionCard';

function buildEnvelope<T>(data: T) {
  return {
    data,
    meta: {
      requestId: 'req-gcal-1',
      generatedAt: new Date().toISOString(),
    },
  };
}

function buildStatus(overrides: Partial<GoogleCalendarStatusData> = {}): GoogleCalendarStatusData {
  return {
    status: GoogleCalendarConnectionStatus.DISCONNECTED,
    calendarId: null,
    needsReconnection: false,
    lastSyncedAt: null,
    lastSyncError: null,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

describe('GoogleCalendarConnectionCard', () => {
  it('should render connect link with full page navigation href when disconnected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(buildEnvelope(buildStatus()))),
    );

    render(<GoogleCalendarConnectionCard onSessionExpired={vi.fn()} />);

    const link = await screen.findByRole('link', { name: GOOGLE_CALENDAR_COPY.CONNECT_BUTTON });
    expect(link.getAttribute('href')).toBe(GOOGLE_CALENDAR_CONNECT_URL);
    expect(screen.getByText(GOOGLE_CALENDAR_COPY.DISCONNECTED_BADGE)).toBeTruthy();
  });

  it('should display unavailable notice when Google Calendar integration is unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          buildEnvelope(buildStatus({ status: GoogleCalendarConnectionStatus.UNAVAILABLE })),
        ),
      ),
    );

    render(<GoogleCalendarConnectionCard onSessionExpired={vi.fn()} />);

    expect(await screen.findByText(GOOGLE_CALENDAR_COPY.UNAVAILABLE_MESSAGE)).toBeTruthy();
    expect(screen.queryByRole('link', { name: GOOGLE_CALENDAR_COPY.CONNECT_BUTTON })).toBeNull();
  });

  it('should display reconnect notice and reconnect link when status is reconnect_required', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          buildEnvelope(
            buildStatus({
              status: GoogleCalendarConnectionStatus.RECONNECT_REQUIRED,
              needsReconnection: true,
              calendarId: 'cal-1',
            }),
          ),
        ),
      ),
    );

    render(<GoogleCalendarConnectionCard onSessionExpired={vi.fn()} />);

    expect(await screen.findByText(GOOGLE_CALENDAR_COPY.RECONNECT_NOTICE)).toBeTruthy();
    const link = screen.getByRole('link', { name: GOOGLE_CALENDAR_COPY.RECONNECT_BUTTON });
    expect(link.getAttribute('href')).toBe(GOOGLE_CALENDAR_CONNECT_URL);
  });

  it('should call sync endpoint and show counts and last sync time when clicking sync', async () => {
    const syncedAt = new Date().toISOString();
    const syncResult: GoogleCalendarSyncResultData = {
      status: GoogleCalendarConnectionStatus.CONNECTED,
      calendarId: 'cal-1',
      upsertedEvents: 4,
      deletedEvents: 2,
      recreatedCalendar: false,
      syncedAt,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/integrations/google-calendar/status')) {
          return jsonResponse(
            buildEnvelope(
              buildStatus({
                status: GoogleCalendarConnectionStatus.CONNECTED,
                calendarId: 'cal-1',
              }),
            ),
          );
        }
        if (
          url.endsWith('/integrations/google-calendar/sync') &&
          init?.method === 'POST'
        ) {
          return jsonResponse(buildEnvelope(syncResult));
        }
        return jsonResponse({}, 404);
      }),
    );

    render(<GoogleCalendarConnectionCard onSessionExpired={vi.fn()} />);

    const syncButton = await screen.findByRole('button', {
      name: GOOGLE_CALENDAR_COPY.SYNC_BUTTON,
    });
    fireEvent.click(syncButton);

    await waitFor(() =>
      expect(screen.getByText(new RegExp(GOOGLE_CALENDAR_COPY.SYNC_SUCCESS_PREFIX))).toBeTruthy(),
    );
    expect(screen.getByText(formatCaracasDateTime(syncedAt))).toBeTruthy();
    const summary = screen.getByText(new RegExp(GOOGLE_CALENDAR_COPY.SYNC_SUCCESS_PREFIX));
    expect(summary.textContent).toContain(`4 ${GOOGLE_CALENDAR_COPY.SYNC_SUCCESS_UPSERTED}`);
    expect(summary.textContent).toContain(`2 ${GOOGLE_CALENDAR_COPY.SYNC_SUCCESS_DELETED}`);
  });

  it('should require confirmation before disconnecting when clicking disconnect button', async () => {
    let deleteCalled = false;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/integrations/google-calendar/status')) {
          return jsonResponse(
            buildEnvelope(
              buildStatus({
                status: GoogleCalendarConnectionStatus.CONNECTED,
                calendarId: 'cal-1',
              }),
            ),
          );
        }
        if (
          url.endsWith('/integrations/google-calendar/connection') &&
          init?.method === 'DELETE'
        ) {
          deleteCalled = true;
          return jsonResponse(buildEnvelope(buildStatus()));
        }
        return jsonResponse({}, 404);
      }),
    );

    render(<GoogleCalendarConnectionCard onSessionExpired={vi.fn()} />);

    fireEvent.click(
      await screen.findByRole('button', { name: GOOGLE_CALENDAR_COPY.DISCONNECT_BUTTON }),
    );
    expect(deleteCalled).toBe(false);
    expect(screen.getByRole('alertdialog')).toBeTruthy();

    fireEvent.click(
      screen.getByRole('button', { name: GOOGLE_CALENDAR_COPY.DISCONNECT_CONFIRM_BUTTON }),
    );
    await screen.findByRole('link', { name: GOOGLE_CALENDAR_COPY.CONNECT_BUTTON });
    expect(deleteCalled).toBe(true);
  });

  it('should display success banner when returning with connected query parameter', async () => {
    window.history.replaceState({}, '', '/agenda?googleCalendar=connected');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          buildEnvelope(buildStatus({ status: GoogleCalendarConnectionStatus.CONNECTED })),
        ),
      ),
    );

    render(<GoogleCalendarConnectionCard onSessionExpired={vi.fn()} />);

    expect(await screen.findByText(GOOGLE_CALENDAR_COPY.RETURN_SUCCESS_MESSAGE)).toBeTruthy();
  });

  it('should display error banner when returning with error query parameter', async () => {
    window.history.replaceState({}, '', '/agenda?googleCalendar=error');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(buildEnvelope(buildStatus()))),
    );

    render(<GoogleCalendarConnectionCard onSessionExpired={vi.fn()} />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(GOOGLE_CALENDAR_COPY.RETURN_ERROR_MESSAGE);
  });

  it('should display error banner when returning with unavailable query parameter', async () => {
    window.history.replaceState({}, '', '/agenda?googleCalendar=unavailable');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(buildEnvelope(buildStatus()))),
    );

    render(<GoogleCalendarConnectionCard onSessionExpired={vi.fn()} />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(GOOGLE_CALENDAR_COPY.RETURN_UNAVAILABLE_MESSAGE);
  });

  it('should notify session expired when status endpoint returns 401', async () => {
    const onSessionExpired = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ message: 'Unauthorized' }, 401)),
    );

    render(<GoogleCalendarConnectionCard onSessionExpired={onSessionExpired} />);

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
  });
});
