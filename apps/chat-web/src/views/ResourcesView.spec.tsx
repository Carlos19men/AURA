import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AcademicResourceKind,
  ChatMessageRole,
  ResourceValidationScope,
} from '../api/chat-api.types';
import type { ConversationDetail, ResourceQueryResponse } from '../api/chat-api.types';
import { AppRoutes } from '../App';
import { APP_COPY, CONVERSATION_COPY, RESOURCES_PAGE_COPY, SIDEBAR_COPY } from '../constants/copy';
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
      content: 'Buenas tardes AURA',
      sequence: 1,
      createdAt: '2026-12-26T20:04:00.000Z',
    },
    {
      id: 'msg-2',
      conversationId: 'conv-1',
      role: ChatMessageRole.ASSISTANT,
      content: 'Hola, soy AURA. ¿En qué te ayudo?',
      sequence: 2,
      createdAt: '2026-12-26T20:05:00.000Z',
    },
  ],
};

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

describe('ResourcesView (CHAT-11 / AUR-73)', () => {
  it('Criterion 1: navigates from sidebar to /resources, queries resources via same-origin, and keeps /conversation focused on the composer', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    const { container } = renderAtRoute(ROUTES.CONVERSATION);
    await screen.findByText('Buenas tardes AURA');

    // ConversationView keeps only its conversational composer.
    expect(container.querySelectorAll('form')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON })).toBeNull();

    const resourcesNavButton = screen.getByRole('button', {
      name: SIDEBAR_COPY.RESOURCES_BUTTON,
    });
    fireEvent.click(resourcesNavButton);

    expect(screen.getByRole('heading', { level: 1, name: RESOURCES_PAGE_COPY.TITLE })).toBeTruthy();
    expect(screen.getByText(RESOURCES_PAGE_COPY.SUBTITLE)).toBeTruthy();
    expect(resourcesNavButton.getAttribute('aria-current')).toBe('page');

    // The list loads on its own, without pressing the search button.
    await screen.findByText('Laboratorio de Computación 1');
    expect(screen.getByText('Biblioteca Central')).toBeTruthy();
    expect(api.calls.at(-1)).toMatchObject({
      method: 'GET',
      url: '/api/g1/syncacademia/resources',
      credentials: 'same-origin',
    });

    fireEvent.click(screen.getByRole('button', { name: SIDEBAR_COPY.CHAT_BUTTON }));

    await screen.findByLabelText(CONVERSATION_COPY.FORM_LABEL);
    expect(container.querySelectorAll('form')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON })).toBeNull();
  });

  it('Criterion 2: displays source, validity, on-site confirmation notice, and complete coverage without missing fields', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderAtRoute(ROUTES.RESOURCES);
    await screen.findByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON });

    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON }));

    await screen.findByText('Laboratorio de Computación 1');
    expect(screen.getByText('Biblioteca Central')).toBeTruthy();

    // Source traceability and validity for each resource.
    expect(screen.getByText('Guía referencial de laboratorios (fixture)')).toBeTruthy();
    expect(screen.getByText('Guía referencial de servicios de biblioteca (fixture)')).toBeTruthy();
    expect(screen.getByText('v1')).toBeTruthy();
    expect(screen.getByText('v2')).toBeTruthy();
    expect(screen.getAllByText('2026-01-01 a 2026-12-31')).toHaveLength(2);
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_SOURCE_SCOPE_PROJECT)).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_SOURCE_SCOPE_INSTITUTIONAL)).toBeTruthy();

    // Mandatory on-site confirmation recommendation on every resource.
    expect(screen.getAllByText(CONVERSATION_COPY.RESOURCES_CONFIRMATION_NOTICE)).toHaveLength(2);

    // Complete coverage without missing fields or warnings.
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_COVERAGE_LABEL)).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_COVERAGE_COMPLETE)).toBeTruthy();
    expect(screen.queryByText(CONVERSATION_COPY.RESOURCES_MISSING_FIELDS_LABEL)).toBeNull();
    expect(screen.queryByText(CONVERSATION_COPY.RESOURCES_WARNINGS_HEADING)).toBeNull();
  });

  it('Criterion 2: displays partial coverage, missingFields, and warnings (known and raw) as plain text', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    const { container } = renderAtRoute(ROUTES.RESOURCES);
    await screen.findByText('Laboratorio de Computación 1');

    api.setNextResourcesMode('unverified-warning');
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON }));

    await screen.findByText(CONVERSATION_COPY.RESOURCES_COVERAGE_PARTIAL);
    expect(screen.getByText('Laboratorio de Computación 1')).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_COVERAGE_LABEL)).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_COVERAGE_PARTIAL)).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_MISSING_FIELDS_LABEL)).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_MISSING_SOURCE)).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_WARNINGS_HEADING)).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_WARNING_UNVERIFIED_SOURCE)).toBeTruthy();
    expect(container.querySelectorAll('.section a')).toHaveLength(0);

    // Missing fields are translated; an unknown future warning code renders as plain text.
    const partialPayload: ResourceQueryResponse = {
      data: {
        items: [
          {
            resourceId: '00000000-0000-4000-8000-000000000201',
            kind: AcademicResourceKind.STUDY_ROOM,
            name: 'Sala de Estudio Norte',
            campus: 'Montalbán',
            location: 'Biblioteca, Nivel 2',
            capabilities: ['wifi'],
            weeklyWindows: [],
            conditions: [],
            requiresOnSiteConfirmation: true,
            knownExceptions: [],
            source: {
              sourceId: '00000000-0000-4000-8000-000000000202',
              title: 'Directorio preliminar de salas',
              documentId: null,
              version: 1,
              reviewedAt: '2026-01-10T14:00:00.000Z',
              validFrom: '2026-01-01',
              validUntil: null,
              validationScope: ResourceValidationScope.PROJECT_REVIEW,
            },
          },
        ],
        page: { nextCursor: null },
      },
      meta: {
        requestId: 'req-partial-custom',
        generatedAt: '2026-12-29T12:00:00.000Z',
        completeness: 'partial',
        warnings: ['UPSTREAM_WARNING_CODE'],
        missingFields: ['weeklyWindows', 'capacity'],
      },
    };

    const baseFetch = api.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.startsWith('/api/g1/syncacademia/resources')) {
          return new Response(JSON.stringify(partialPayload), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return baseFetch(input, init);
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON }));

    await screen.findByText('Sala de Estudio Norte');
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_COVERAGE_PARTIAL)).toBeTruthy();
    expect(screen.getByText('horarios, capacidad')).toBeTruthy();
    expect(screen.getByText('UPSTREAM_WARNING_CODE')).toBeTruthy();
    expect(
      screen.getByText(`2026-01-01 (${CONVERSATION_COPY.RESOURCES_SOURCE_VALIDITY_OPEN})`),
    ).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_CONFIRMATION_NOTICE)).toBeTruthy();
  });

  it('Criterion 3: shows distinct messages for empty filter results, 403 forbidden, and 503 G1 unavailable', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderAtRoute(ROUTES.RESOURCES);
    const queryButton = await screen.findByRole('button', {
      name: CONVERSATION_COPY.RESOURCES_BUTTON,
    });

    await screen.findByText('Laboratorio de Computación 1');

    // 1. Filter with no results.
    fireEvent.change(screen.getByLabelText(CONVERSATION_COPY.RESOURCES_CAMPUS_LABEL), {
      target: { value: 'Montalbán' },
    });
    api.setNextResourcesMode('empty');
    fireEvent.click(queryButton);

    await screen.findByText(CONVERSATION_COPY.RESOURCES_EMPTY);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Laboratorio de Computación 1')).toBeNull();

    // 2. Permission denied (403).
    api.setNextResourcesMode('forbidden');
    fireEvent.click(queryButton);

    const forbiddenAlert = await screen.findByRole('alert');
    expect(forbiddenAlert.textContent).toContain(CONVERSATION_COPY.RESOURCES_ERROR_FORBIDDEN);
    expect(screen.queryByText(CONVERSATION_COPY.RESOURCES_EMPTY)).toBeNull();
    expect(screen.queryByText(CONVERSATION_COPY.RESOURCES_COVERAGE_LABEL)).toBeNull();

    // 3. G1 unavailable (503).
    api.setNextResourcesMode('unavailable');
    fireEvent.click(queryButton);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(
        CONVERSATION_COPY.RESOURCES_ERROR_UNAVAILABLE,
      );
    });
    expect(screen.queryByText(CONVERSATION_COPY.RESOURCES_EMPTY)).toBeNull();
    expect(screen.queryByText(CONVERSATION_COPY.RESOURCES_COVERAGE_LABEL)).toBeNull();

    // Verify all three user-visible messages are distinct.
    expect(
      new Set([
        CONVERSATION_COPY.RESOURCES_EMPTY,
        CONVERSATION_COPY.RESOURCES_ERROR_FORBIDDEN,
        CONVERSATION_COPY.RESOURCES_ERROR_UNAVAILABLE,
      ]).size,
    ).toBe(3);
  });

  it('shows loading and initial load error states like NotesView and recovers on retry', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    api.setNextDetailFailure('server-500');
    vi.stubGlobal('fetch', api.fetch);

    renderAtRoute(ROUTES.RESOURCES);

    // The fixed part of the page is there from the start; only the results load.
    expect(
      screen.getByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON_BUSY }),
    ).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(CONVERSATION_COPY.RESOURCES_LOADING);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.LOAD_ERROR);
    expect(screen.queryByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));

    await screen.findByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('handles 401 session expiration on initial load and on resource query like NotesView', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    api.setUnauthorized(true);
    vi.stubGlobal('fetch', api.fetch);

    renderAtRoute(ROUTES.RESOURCES);

    const initialAlert = await screen.findByRole('alert');
    expect(initialAlert.textContent).toContain(CONVERSATION_COPY.SESSION_EXPIRED);
    expect(screen.queryByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON })).toBeNull();

    api.setUnauthorized(false);
    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));

    const queryButton = await screen.findByRole('button', {
      name: CONVERSATION_COPY.RESOURCES_BUTTON,
    });

    await screen.findByText('Laboratorio de Computación 1');
    api.setNextResourcesMode('unauthorized');
    fireEvent.click(queryButton);

    const queryExpiredAlert = await screen.findByRole('alert');
    expect(queryExpiredAlert.textContent).toContain(CONVERSATION_COPY.SESSION_EXPIRED);
    expect(screen.queryByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));
    await screen.findByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON });
  });
});
