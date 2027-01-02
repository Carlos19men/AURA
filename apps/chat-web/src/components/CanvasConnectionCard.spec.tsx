import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CanvasConnectionStatus } from '../api/chat-api.types';
import type { CanvasStatusData, CanvasSyncResultData } from '../api/chat-api.types';
import { AGENDA_PAGE_COPY, CANVAS_COPY } from '../constants/copy';
import { formatCaracasDateTime } from '../utils/agenda-week';
import { CanvasConnectionCard } from './CanvasConnectionCard';
import { WeeklyAgendaPanel } from './WeeklyAgendaPanel';

function buildEnvelope<T>(data: T) {
  return {
    data,
    meta: {
      requestId: 'req-canvas-1',
      generatedAt: new Date().toISOString(),
    },
  };
}

function buildStatus(overrides: Partial<CanvasStatusData> = {}): CanvasStatusData {
  return {
    status: CanvasConnectionStatus.DISCONNECTED,
    canvasUserId: null,
    canvasUserName: null,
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
});

describe('CanvasConnectionCard', () => {
  it('should render password input with steps and encryption note when disconnected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(buildEnvelope(buildStatus()))),
    );

    render(<CanvasConnectionCard onSessionExpired={vi.fn()} onSynced={vi.fn()} />);

    const input = (await screen.findByLabelText(CANVAS_COPY.TOKEN_LABEL)) as HTMLInputElement;
    expect(input.type).toBe('password');
    expect(screen.getByText(CANVAS_COPY.STEPS_TEXT)).toBeTruthy();
    expect(screen.getByText(CANVAS_COPY.PRIVACY_NOTE)).toBeTruthy();
  });

  it('should clear token field and show connected status when token is accepted', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/integrations/canvas/status')) {
        return jsonResponse(buildEnvelope(buildStatus()));
      }
      if (url.endsWith('/integrations/canvas/connection') && init?.method === 'POST') {
        return jsonResponse(
          buildEnvelope(
            buildStatus({
              status: CanvasConnectionStatus.CONNECTED,
              canvasUserId: '101',
              canvasUserName: 'Estudiante Prueba',
            }),
          ),
        );
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', mockFetch);

    render(<CanvasConnectionCard onSessionExpired={vi.fn()} onSynced={vi.fn()} />);

    const input = (await screen.findByLabelText(CANVAS_COPY.TOKEN_LABEL)) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'sample-token-value' } });
    fireEvent.click(screen.getByRole('button', { name: CANVAS_COPY.CONNECT_BUTTON }));

    await screen.findByText(CANVAS_COPY.CONNECTED_BADGE);
    expect(screen.getByText('Estudiante Prueba')).toBeTruthy();
    expect(screen.queryByLabelText(CANVAS_COPY.TOKEN_LABEL)).toBeNull();
  });

  it('should clear token field and show invalid token error when connect returns 401', async () => {
    const onSessionExpired = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/integrations/canvas/status')) {
          return jsonResponse(buildEnvelope(buildStatus()));
        }
        if (url.endsWith('/integrations/canvas/connection') && init?.method === 'POST') {
          return jsonResponse({ message: 'Invalid token' }, 401);
        }
        return jsonResponse({}, 404);
      }),
    );

    render(<CanvasConnectionCard onSessionExpired={onSessionExpired} onSynced={vi.fn()} />);

    const input = (await screen.findByLabelText(CANVAS_COPY.TOKEN_LABEL)) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'bad-token' } });
    fireEvent.click(screen.getByRole('button', { name: CANVAS_COPY.CONNECT_BUTTON }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CANVAS_COPY.ERROR_INVALID_TOKEN);
    expect(input.value).toBe('');
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it('should call sync endpoint and update last sync time when clicking sync button', async () => {
    const syncedAt = new Date().toISOString();
    const onSynced = vi.fn();
    const syncResult: CanvasSyncResultData = {
      status: CanvasConnectionStatus.CONNECTED,
      syncedCourses: 2,
      upsertedAssignments: 4,
      removedAssignments: 0,
      syncedAt,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/integrations/canvas/status')) {
          return jsonResponse(
            buildEnvelope(
              buildStatus({
                status: CanvasConnectionStatus.CONNECTED,
                canvasUserId: '101',
                canvasUserName: 'Ana Pérez',
              }),
            ),
          );
        }
        if (url.endsWith('/integrations/canvas/sync') && init?.method === 'POST') {
          return jsonResponse(buildEnvelope(syncResult));
        }
        return jsonResponse({}, 404);
      }),
    );

    render(<CanvasConnectionCard onSessionExpired={vi.fn()} onSynced={onSynced} />);

    const syncButton = await screen.findByRole('button', { name: CANVAS_COPY.SYNC_BUTTON });
    fireEvent.click(syncButton);

    await waitFor(() => expect(onSynced).toHaveBeenCalledTimes(1));
    expect(screen.getByText(formatCaracasDateTime(syncedAt))).toBeTruthy();
  });

  it('should require confirmation before disconnecting when clicking disconnect button', async () => {
    const onSynced = vi.fn();
    let deleteCalled = false;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/integrations/canvas/status')) {
          return jsonResponse(
            buildEnvelope(
              buildStatus({
                status: CanvasConnectionStatus.CONNECTED,
                canvasUserId: '101',
                canvasUserName: 'Luis Gómez',
              }),
            ),
          );
        }
        if (url.endsWith('/integrations/canvas/connection') && init?.method === 'DELETE') {
          deleteCalled = true;
          return jsonResponse(buildEnvelope(buildStatus()));
        }
        return jsonResponse({}, 404);
      }),
    );

    render(<CanvasConnectionCard onSessionExpired={vi.fn()} onSynced={onSynced} />);

    fireEvent.click(await screen.findByRole('button', { name: CANVAS_COPY.DISCONNECT_BUTTON }));
    expect(deleteCalled).toBe(false);
    expect(screen.getByRole('alertdialog')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: CANVAS_COPY.DISCONNECT_CONFIRM_BUTTON }));
    await screen.findByLabelText(CANVAS_COPY.TOKEN_LABEL);
    expect(deleteCalled).toBe(true);
    expect(onSynced).toHaveBeenCalledTimes(1);
  });

  it('should display unavailable notice when Canvas integration is unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(buildEnvelope(buildStatus({ status: CanvasConnectionStatus.UNAVAILABLE }))),
      ),
    );

    render(<CanvasConnectionCard onSessionExpired={vi.fn()} onSynced={vi.fn()} />);

    expect(await screen.findByText(CANVAS_COPY.UNAVAILABLE_MESSAGE)).toBeTruthy();
    expect(screen.queryByLabelText(CANVAS_COPY.TOKEN_LABEL)).toBeNull();
  });

  it('should display assignment due dates in Caracas day when there is no confirmed schedule', async () => {
    const dueAt = new Date().toISOString();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.includes('/integrations/canvas/status')) {
          return jsonResponse(buildEnvelope(buildStatus()));
        }
        if (url.includes('/integrations/google-calendar/status')) {
          return jsonResponse(
            buildEnvelope({
              status: 'disconnected',
              calendarId: null,
              calendarName: null,
              lastSyncedAt: null,
              lastSyncError: null,
            }),
          );
        }
        if (url.includes('/syncacademia/catalog')) {
          return jsonResponse({
            data: {
              periods: [{ periodId: 'period-current', name: 'Actual', status: 'ACTIVE' }],
              subjects: [],
            },
            meta: {
              requestId: 'req-cat',
              generatedAt: dueAt,
              completeness: 'complete',
              warnings: [],
              missingFields: [],
            },
          });
        }
        if (url.includes('/syncacademia/agenda')) {
          return jsonResponse({
            data: {
              periodId: 'period-current',
              classes: [],
              evaluations: [
                {
                  evaluationId: 'eval-canvas-1',
                  title: 'Entrega Proyecto Cloud',
                  courseName: 'Computación en la Nube',
                  dueAt,
                  pointsPossible: 20,
                },
              ],
              academicDates: [],
            },
            meta: {
              requestId: 'req-agenda',
              generatedAt: dueAt,
              completeness: 'partial',
              warnings: ['no_confirmed_schedule'],
              missingFields: ['classes'],
            },
          });
        }
        return jsonResponse({}, 404);
      }),
    );

    render(<WeeklyAgendaPanel onSessionExpired={vi.fn()} />);

    await screen.findByText(AGENDA_PAGE_COPY.NO_SCHEDULE_TITLE);
    expect(screen.getByText('Entrega Proyecto Cloud')).toBeTruthy();
    expect(screen.getByText('Computación en la Nube')).toBeTruthy();
    expect(screen.getByText(AGENDA_PAGE_COPY.ASSIGNMENT_BADGE)).toBeTruthy();
  });
});
