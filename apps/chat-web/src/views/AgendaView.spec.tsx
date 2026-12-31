import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChatMessageRole,
  ClassModality,
  ResourceValidationScope,
} from '../api/chat-api.types';
import type {
  AgendaClassOccurrence,
  AgendaQueryResponse,
  ConversationDetail,
} from '../api/chat-api.types';
import { AppRoutes } from '../App';
import { AGENDA_PAGE_COPY, APP_COPY, SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { createFakeChatApi } from '../test-utils/fake-chat-api';

const EXISTING_CONVERSATION: ConversationDetail = {
  id: 'conv-1',
  ownerId: '00000000-0000-4000-8000-000000000001',
  title: 'Consultas académicas',
  createdAt: '2026-12-26T20:00:00.000Z',
  updatedAt: '2026-12-26T20:05:00.000Z',
  messages: [
    {
      id: 'msg-1',
      conversationId: 'conv-1',
      role: ChatMessageRole.USER,
      content: 'Hola AURA',
      sequence: 1,
      createdAt: '2026-12-26T20:04:00.000Z',
    },
  ],
};

const SOURCE_FIXTURE = {
  sourceId: 'src-1',
  title: 'Horario confirmado',
  documentId: null,
  version: 1,
  reviewedAt: '2026-12-20T12:00:00-04:00',
  validFrom: '2026-01-01',
  validUntil: null,
  validationScope: ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
};

const CLASS_LATE: AgendaClassOccurrence = {
  classId: 'class-2',
  subjectId: 'sub-2',
  courseOfferingId: 'off-2',
  title: 'Redes de Computadores',
  startAt: '2026-12-29T18:00:00Z',
  endAt: '2026-12-29T20:00:00Z',
  room: 'Aula 204',
  teacher: 'Prof. Díaz',
  modality: ClassModality.IN_PERSON,
  source: SOURCE_FIXTURE,
};

const CLASS_EARLY: AgendaClassOccurrence = {
  classId: 'class-1',
  subjectId: 'sub-1',
  courseOfferingId: 'off-1',
  title: 'Cálculo I',
  startAt: '2026-12-28T13:00:00Z',
  endAt: '2026-12-28T15:00:00Z',
  room: 'Aula 101',
  teacher: 'Prof. Rojas',
  modality: ClassModality.ONLINE,
  source: SOURCE_FIXTURE,
};

function buildAgendaResponse(
  classes: AgendaClassOccurrence[],
  metaOverrides?: Partial<AgendaQueryResponse['meta']>,
): AgendaQueryResponse {
  return {
    data: {
      periodId: 'period-2026-1',
      classes,
      evaluations: [],
      academicDates: [],
    },
    meta: {
      requestId: 'req-agenda-1',
      generatedAt: '2026-12-28T12:00:00-04:00',
      completeness: 'complete',
      warnings: [],
      missingFields: [],
      ...metaOverrides,
    },
  };
}

function mockFetchWithAgenda(
  baseFetch: typeof fetch,
  handler: (url: string) => Response | Promise<Response>,
) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('/api/g1/syncacademia/catalog')) {
      return new Response(
        JSON.stringify({
          data: {
            periods: [{ periodId: 'period-2026-1', name: '2026-1', status: 'ACTIVE' }],
            subjects: [{ subjectId: 'sub-1', name: 'Cálculo I', periodId: 'period-2026-1' }],
          },
          meta: {
            requestId: 'req-cat-1',
            generatedAt: '2026-12-28T12:00:00-04:00',
            completeness: 'complete',
            warnings: [],
            missingFields: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.startsWith('/api/g1/syncacademia/integrations/canvas/status')) {
      return new Response(
        JSON.stringify({
          data: {
            status: 'disconnected',
            canvasUserId: null,
            canvasUserName: null,
            lastSyncedAt: null,
            lastSyncError: null,
          },
          meta: {
            requestId: 'req-canvas-1',
            generatedAt: '2026-12-28T12:00:00-04:00',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.startsWith('/api/g1/syncacademia/integrations/google-calendar/status')) {
      return new Response(
        JSON.stringify({
          data: {
            status: 'disconnected',
            calendarId: null,
            calendarName: null,
            lastSyncedAt: null,
            lastSyncError: null,
          },
          meta: {
            requestId: 'req-gcal-1',
            generatedAt: new Date().toISOString(),
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.startsWith('/api/g1/syncacademia/evaluation-plans')) {
      return new Response(
        JSON.stringify({
          data: { items: [] },
          meta: {},
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.startsWith('/api/g1/syncacademia/agenda')) {
      return handler(url);
    }
    return baseFetch(input, init);
  });
}

function renderAtRoute(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AgendaView', () => {
  it('should navigate from sidebar to agenda view and display ordered classes in Caracas time when schedule exists', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal(
      'fetch',
      mockFetchWithAgenda(api.fetch, () => {
        return new Response(JSON.stringify(buildAgendaResponse([CLASS_LATE, CLASS_EARLY])), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    renderAtRoute(ROUTES.CONVERSATION);
    await screen.findByText('Hola AURA');

    const navButton = screen.getByRole('button', { name: SIDEBAR_COPY.AGENDA_BUTTON });
    fireEvent.click(navButton);

    expect(screen.getByRole('heading', { level: 1, name: AGENDA_PAGE_COPY.TITLE })).toBeTruthy();
    expect(navButton.getAttribute('aria-current')).toBe('page');

    await screen.findByText('Cálculo I');
    expect(screen.getByText('Redes de Computadores')).toBeTruthy();
    // 13:00Z -> 09:00 in America/Caracas (UTC-4), 18:00Z -> 14:00 in America/Caracas.
    expect(screen.getByText('09:00 – 11:00')).toBeTruthy();
    expect(screen.getByText('14:00 – 16:00')).toBeTruthy();

    const titles = screen.getAllByRole('listitem').map((el) => el.textContent ?? '');
    expect(titles[0]).toContain('Cálculo I');
    expect(titles[1]).toContain('Redes de Computadores');
  });

  it('should request different week ranges when clicking previous, next, and current week controls', async () => {
    const requestedUrls: string[] = [];
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal(
      'fetch',
      mockFetchWithAgenda(api.fetch, (url) => {
        requestedUrls.push(url);
        return new Response(JSON.stringify(buildAgendaResponse([])), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    renderAtRoute(ROUTES.AGENDA);
    await screen.findByText(AGENDA_PAGE_COPY.EMPTY_WEEK_TITLE);
    const initialUrl = requestedUrls[0];

    fireEvent.click(screen.getByRole('button', { name: AGENDA_PAGE_COPY.NEXT_WEEK_BUTTON }));
    await waitFor(() => expect(requestedUrls.length).toBeGreaterThanOrEqual(2));
    expect(requestedUrls[1]).not.toBe(initialUrl);

    fireEvent.click(screen.getByRole('button', { name: AGENDA_PAGE_COPY.PREV_WEEK_BUTTON }));
    await waitFor(() => expect(requestedUrls.length).toBeGreaterThanOrEqual(3));
    expect(requestedUrls[2]).toBe(initialUrl);

    fireEvent.click(screen.getByRole('button', { name: AGENDA_PAGE_COPY.PREV_WEEK_BUTTON }));
    await waitFor(() => expect(requestedUrls.length).toBeGreaterThanOrEqual(4));
    fireEvent.click(screen.getByRole('button', { name: AGENDA_PAGE_COPY.CURRENT_WEEK_BUTTON }));
    await waitFor(() => expect(requestedUrls.length).toBeGreaterThanOrEqual(5));
    expect(requestedUrls[4]).toBe(initialUrl);
  });

  it('should distinguish empty week state from no confirmed schedule state and error state', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    let mode: 'empty' | 'no-schedule' | 'error' = 'no-schedule';
    vi.stubGlobal(
      'fetch',
      mockFetchWithAgenda(api.fetch, () => {
        if (mode === 'no-schedule') {
          return new Response(
            JSON.stringify(
              buildAgendaResponse([], {
                completeness: 'partial',
                warnings: ['no_confirmed_schedule'],
                missingFields: ['classes'],
              }),
            ),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (mode === 'empty') {
          return new Response(JSON.stringify(buildAgendaResponse([])), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ message: 'fail' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    renderAtRoute(ROUTES.AGENDA);
    await screen.findByText(AGENDA_PAGE_COPY.NO_SCHEDULE_TITLE);
    expect(screen.queryByText(AGENDA_PAGE_COPY.EMPTY_WEEK_TITLE)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();

    mode = 'empty';
    fireEvent.click(screen.getByRole('button', { name: AGENDA_PAGE_COPY.NEXT_WEEK_BUTTON }));
    await screen.findByText(AGENDA_PAGE_COPY.EMPTY_WEEK_TITLE);
    expect(screen.queryByText(AGENDA_PAGE_COPY.NO_SCHEDULE_TITLE)).toBeNull();

    mode = 'error';
    fireEvent.click(screen.getByRole('button', { name: AGENDA_PAGE_COPY.NEXT_WEEK_BUTTON }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(AGENDA_PAGE_COPY.ERROR_UNAVAILABLE);

    mode = 'empty';
    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));
    await screen.findByText(AGENDA_PAGE_COPY.EMPTY_WEEK_TITLE);
  });
});
