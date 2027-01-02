import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatMessageRole, NotesAnswerStatus, NotesImportStatus } from '../api/chat-api.types';
import type {
  ConsultNotesResponse,
  ConversationDetail,
  ImportReference,
  MessageCitation,
} from '../api/chat-api.types';
import { AppRoutes } from '../App';
import {
  APP_COPY,
  CONVERSATION_COPY,
  MATERIALS_PAGE_COPY,
  NOTES_PAGE_COPY,
  SIDEBAR_COPY,
} from '../constants/copy';
import { NOTES_ADD_ROUTE, ROUTES } from '../constants/routes';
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

const SECOND_USER_CONVERSATION: ConversationDetail = {
  id: 'conv-b',
  ownerId: '00000000-0000-4000-8000-000000000002',
  title: 'Historial cuenta B',
  createdAt: '2026-12-27T10:00:00.000Z',
  updatedAt: '2026-12-27T10:05:00.000Z',
  messages: [
    {
      id: 'msg-b-1',
      conversationId: 'conv-b',
      role: ChatMessageRole.USER,
      content: 'Mensaje privado de cuenta B',
      sequence: 1,
      createdAt: '2026-12-27T10:05:00.000Z',
    },
  ],
};

interface ConsultOverride {
  answer: string;
  answerStatus?: string;
  citations: MessageCitation[];
  limitations?: string[];
}

function renderAtRoute(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

function stubConsultResponses(baseFetch: typeof globalThis.fetch, overrides: ConsultOverride[]) {
  let nextSequence = 100;
  let nextId = 1;
  const queue = [...overrides];

  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const consultMatch = /^\/api\/conversations\/([^/]+)\/g1\/syncnotes\/consultations$/.exec(url);

    if (method === 'POST' && consultMatch && queue.length > 0) {
      const override = queue.shift()!;
      const conversationId = decodeURIComponent(consultMatch[1]);
      const body =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      const question = typeof body.question === 'string' ? body.question : '';
      const now = '2026-12-30T04:00:00.000Z';
      const payload: ConsultNotesResponse = {
        userMessage: {
          id: `consult-user-${nextId++}`,
          conversationId,
          role: ChatMessageRole.USER,
          content: question,
          sequence: nextSequence++,
          answerStatus: null,
          citations: null,
          limitations: null,
          createdAt: now,
        },
        assistantMessage: {
          id: `consult-assistant-${nextId++}`,
          conversationId,
          role: ChatMessageRole.ASSISTANT,
          content: override.answer,
          sequence: nextSequence++,
          answerStatus: override.answerStatus ?? NotesAnswerStatus.ANSWERED,
          citations: override.citations,
          limitations: override.limitations ?? [],
          createdAt: now,
        },
      };
      return new Response(JSON.stringify(payload), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return baseFetch(input, init);
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('NotesView (CHAT-12 / AUR-74)', () => {
  it('Criterio 1: consulta «¿Qué mide la derivada según mis apuntes?» desde /notes y muestra respuesta y cita a la página 1 del PDF ficticio en una región accesible', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    const fetchMock = stubConsultResponses(api.fetch, [
      {
        answer:
          'Según tus apuntes, la derivada mide la razón de cambio instantánea de una función.',
        citations: [
          {
            materialId: 'mat-pdf-calculo',
            fragmentId: 'frag-pdf-1',
            versionNumber: 1,
            title: 'Juan_Perez_apuntes_calculo.pdf',
            subjectId: 'MAT-101',
            periodId: '2026-1',
            locator: 'página 1',
            excerpt: 'La derivada mide la razón de cambio instantánea de una función en un punto.',
            documentId: 'doc-pdf-calculo',
          },
        ],
      },
    ]);
    vi.stubGlobal('fetch', fetchMock);

    renderAtRoute(ROUTES.CONVERSATION);
    await screen.findByText('Buenas tardes AURA');

    const notesNavButton = screen.getByRole('button', { name: SIDEBAR_COPY.ADD_NOTES_BUTTON });
    expect(SIDEBAR_COPY.ADD_NOTES_BUTTON).toBe('Mis apuntes');
    expect(screen.queryByRole('button', { name: /\+?\s*Agregar apuntes/i })).toBeNull();
    fireEvent.click(notesNavButton);

    expect(screen.getByRole('heading', { level: 1, name: NOTES_PAGE_COPY.TITLE })).toBeTruthy();
    expect(NOTES_PAGE_COPY.TITLE).toBe('Mis apuntes');
    expect(screen.getByText(NOTES_PAGE_COPY.SUBTITLE)).toBeTruthy();
    expect(notesNavButton.getAttribute('aria-current')).toBe('page');

    const questionInput = screen.getByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    ) as HTMLInputElement;
    const consultButton = screen.getByRole('button', { name: CONVERSATION_COPY.CONSULT_BUTTON });

    fireEvent.change(questionInput, {
      target: { value: '¿Qué mide la derivada según mis apuntes?' },
    });
    fireEvent.click(consultButton);

    const resultRegion = screen.getByRole('region', {
      name: CONVERSATION_COPY.CONSULT_RESULT_LABEL,
    });
    expect(resultRegion.getAttribute('aria-live')).toBe('polite');

    await within(resultRegion).findByText(
      'Según tus apuntes, la derivada mide la razón de cambio instantánea de una función.',
    );
    expect(within(resultRegion).getByText('¿Qué mide la derivada según mis apuntes?')).toBeTruthy();
    expect(within(resultRegion).getByText(CONVERSATION_COPY.ANSWER_STATUS_ANSWERED)).toBeTruthy();
    expect(within(resultRegion).getByText('Juan_Perez_apuntes_calculo.pdf')).toBeTruthy();
    expect(within(resultRegion).getByText(/Ubicación: página 1/)).toBeTruthy();
    expect(
      within(resultRegion).getByText(
        'La derivada mide la razón de cambio instantánea de una función en un punto.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => {
      expect(questionInput.value).toBe('');
    });

    const consultCall = fetchMock.mock.calls.find(([input, init]) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return (
        (init?.method ?? 'GET').toUpperCase() === 'POST' &&
        url === '/api/conversations/conv-1/g1/syncnotes/consultations'
      );
    });
    expect(consultCall).toBeDefined();
    expect(consultCall?.[1]).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
    });
    const consultBody = consultCall?.[1]?.body;
    expect(typeof consultBody).toBe('string');
    if (typeof consultBody !== 'string') {
      throw new Error('Expected consultation request body to be a JSON string');
    }
    expect(JSON.parse(consultBody)).toEqual({
      question: '¿Qué mide la derivada según mis apuntes?',
    });

    // Materiales también refleja el nombre «Mis apuntes».
    fireEvent.click(screen.getByRole('button', { name: SIDEBAR_COPY.NEW_MATERIAL_BUTTON }));
    expect(screen.getByText(MATERIALS_PAGE_COPY.SUBTITLE)).toBeTruthy();
    expect(MATERIALS_PAGE_COPY.SUBTITLE).toContain('Mis apuntes');
    expect(MATERIALS_PAGE_COPY.SUBTITLE).not.toContain('Agregar apuntes');
  });

  it('Criterio 2: muestra la cita del Excel ficticio con hoja y celdas sin alterar la ubicación y sin HTML crudo', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    const fetchMock = stubConsultResponses(api.fetch, [
      {
        answer: 'La tabla de derivadas elementales está registrada en tus apuntes de Excel.',
        citations: [
          {
            materialId: 'mat-xlsx-calculo',
            fragmentId: 'frag-xlsx-1',
            versionNumber: 1,
            title: 'Juan_Perez_apuntes_calculo.xlsx',
            subjectId: 'MAT-101',
            periodId: '2026-1',
            locator: 'hoja Derivadas, celdas A1:C6',
            excerpt: 'd/dx (x^n) = n * x^(n-1)',
            documentId: 'doc-xlsx-calculo',
          },
        ],
      },
    ]);
    vi.stubGlobal('fetch', fetchMock);

    renderAtRoute(ROUTES.NOTES);
    const questionInput = (await screen.findByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    )) as HTMLInputElement;
    const consultButton = screen.getByRole('button', { name: CONVERSATION_COPY.CONSULT_BUTTON });

    fireEvent.change(questionInput, {
      target: { value: '¿Qué fórmula aparece en la tabla de derivadas?' },
    });
    fireEvent.click(consultButton);

    const resultRegion = screen.getByRole('region', {
      name: CONVERSATION_COPY.CONSULT_RESULT_LABEL,
    });
    await within(resultRegion).findByText('Juan_Perez_apuntes_calculo.xlsx');
    expect(within(resultRegion).getByText(/Ubicación: hoja Derivadas, celdas A1:C6/)).toBeTruthy();
    expect(within(resultRegion).getByText('d/dx (x^n) = n * x^(n-1)')).toBeTruthy();
    expect(resultRegion.querySelectorAll('a')).toHaveLength(0);
    await waitFor(() => {
      expect(questionInput.value).toBe('');
    });

    // También renderiza etiquetas HTML sospechosas estrictamente como texto plano.
    api.setNextConsultMode('html-safety');
    fireEvent.change(questionInput, { target: { value: 'Prueba de seguridad HTML' } });
    fireEvent.click(consultButton);

    await within(resultRegion).findByText('<script>alert("xss")</script> Apunte seguro');
    expect(
      within(resultRegion).getByText('<img src=x onerror=alert(1)> texto literal'),
    ).toBeTruthy();
    expect(resultRegion.querySelectorAll('script')).toHaveLength(0);
    expect(resultRegion.querySelectorAll('a')).toHaveLength(0);
  });

  it('Criterio 3: diferencia falta de evidencia (insufficient_evidence sin alerta de error) de fallo técnico 503 (ErrorState conservando la pregunta)', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderAtRoute(ROUTES.NOTES);
    const questionInput = (await screen.findByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    )) as HTMLInputElement;
    const consultButton = screen.getByRole('button', { name: CONVERSATION_COPY.CONSULT_BUTTON });

    // Caso 1: falta de evidencia -> aviso diferenciado en MessageList, sin role="alert".
    api.setNextConsultMode('insufficient_evidence');
    fireEvent.change(questionInput, { target: { value: '¿Cuál es el menú de la cafetería?' } });
    fireEvent.click(consultButton);

    const resultRegion = screen.getByRole('region', {
      name: CONVERSATION_COPY.CONSULT_RESULT_LABEL,
    });
    await within(resultRegion).findByText(CONVERSATION_COPY.ANSWER_STATUS_INSUFFICIENT);
    expect(
      within(resultRegion).getByText(
        'No se encontró evidencia suficiente en tus apuntes autorizados.',
      ),
    ).toBeTruthy();
    expect(
      within(resultRegion).getByText('No hay fragmentos relevantes para responder la pregunta.'),
    ).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => {
      expect(questionInput.value).toBe('');
    });

    // Caso 2: fallo técnico 503 -> ErrorState (role="alert"), sin aviso de falta de evidencia, conservando la pregunta.
    api.setNextConsultFailure('g1-unavailable-503');
    fireEvent.change(questionInput, {
      target: { value: '¿Qué mide la derivada según mis apuntes?' },
    });
    fireEvent.click(consultButton);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.CONSULT_UNAVAILABLE);
    expect(screen.queryByText(CONVERSATION_COPY.ANSWER_STATUS_INSUFFICIENT)).toBeNull();
    expect(within(resultRegion).queryByRole('list')).toBeNull();
    expect(questionInput.value).toBe('¿Qué mide la derivada según mis apuntes?');
  });

  it('Criterio 5: ante 401 oculta la respuesta anterior, deja la pregunta en solo lectura, bloquea envíos y al revalidar con otra cuenta UCAB no queda respuesta ni cita ajena', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    const fetchMock = stubConsultResponses(api.fetch, [
      {
        answer: 'Respuesta privada de la cuenta A sobre derivadas.',
        citations: [
          {
            materialId: 'mat-cuenta-a',
            title: 'Juan_Perez_apuntes_calculo.pdf',
            locator: 'página 1',
            excerpt: 'Extracto confidencial de cuenta A.',
          },
        ],
      },
    ]);
    vi.stubGlobal('fetch', fetchMock);

    renderAtRoute(ROUTES.NOTES);
    const questionInput = (await screen.findByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    )) as HTMLInputElement;
    const consultButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.CONSULT_BUTTON,
    }) as HTMLButtonElement;

    // Cuenta A realiza una consulta exitosa y ve respuesta + cita.
    fireEvent.change(questionInput, {
      target: { value: '¿Qué mide la derivada según mis apuntes?' },
    });
    fireEvent.click(consultButton);

    const resultRegion = screen.getByRole('region', {
      name: CONVERSATION_COPY.CONSULT_RESULT_LABEL,
    });
    await within(resultRegion).findByText('Respuesta privada de la cuenta A sobre derivadas.');
    expect(within(resultRegion).getByText('Juan_Perez_apuntes_calculo.pdf')).toBeTruthy();
    await waitFor(() => {
      expect(questionInput.value).toBe('');
    });

    // La sesión vence (401) al enviar otra pregunta.
    api.setNextConsultFailure('unauthorized');
    fireEvent.change(questionInput, { target: { value: 'Pregunta privada cuenta A' } });
    fireEvent.click(consultButton);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SESSION_EXPIRED_SEND);

    // La respuesta anterior y sus citas deben ocultarse de inmediato.
    expect(screen.queryByText('Respuesta privada de la cuenta A sobre derivadas.')).toBeNull();
    expect(screen.queryByText('Juan_Perez_apuntes_calculo.pdf')).toBeNull();
    expect(screen.queryByText('Extracto confidencial de cuenta A.')).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.UPLOAD_FILE_LABEL)).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL)).toBeNull();

    // La pregunta redactada se conserva en solo lectura y los reenvíos quedan bloqueados.
    const readonlyInput = screen.getByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    ) as HTMLInputElement;
    const blockedButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.CONSULT_BUTTON,
    }) as HTMLButtonElement;
    expect(readonlyInput.value).toBe('Pregunta privada cuenta A');
    expect(readonlyInput.readOnly).toBe(true);
    expect(blockedButton.disabled).toBe(true);

    const postCountBeforeBlockedSubmit = api.consultNotesPostCount;
    const fetchCallsBeforeBlockedSubmit = fetchMock.mock.calls.length;
    fireEvent.submit(readonlyInput.closest('form')!);
    expect(api.consultNotesPostCount).toBe(postCountBeforeBlockedSubmit);
    expect(fetchMock).toHaveBeenCalledTimes(fetchCallsBeforeBlockedSubmit);

    // Revalidar con una segunda cuenta UCAB descarta la pregunta anterior y no muestra contenido ajeno.
    api.replaceConversations([SECOND_USER_CONVERSATION]);
    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));

    const restoredInput = (await screen.findByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    )) as HTMLInputElement;
    await waitFor(() => {
      expect(restoredInput.readOnly).toBe(false);
    });
    expect(restoredInput.value).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Respuesta privada de la cuenta A sobre derivadas.')).toBeNull();
    expect(screen.queryByText('Juan_Perez_apuntes_calculo.pdf')).toBeNull();
    expect(screen.queryByText('Pregunta privada cuenta A')).toBeNull();

    const restoredRegion = screen.getByRole('region', {
      name: CONVERSATION_COPY.CONSULT_RESULT_LABEL,
    });
    expect(within(restoredRegion).queryByRole('list')).toBeNull();
  });

  it('no deduce lastConsultation desde mensajes previos del historial con answerStatus y la limpia al recargar', async () => {
    const conversationWithAgentCitations: ConversationDetail = {
      ...EXISTING_CONVERSATION,
      messages: [
        ...EXISTING_CONVERSATION.messages,
        {
          id: 'msg-agent-3',
          conversationId: 'conv-1',
          role: ChatMessageRole.ASSISTANT,
          content: 'Resumen previo del agente en el chat.',
          sequence: 3,
          answerStatus: NotesAnswerStatus.ANSWERED,
          citations: [
            {
              materialId: 'mat-agent-history',
              title: 'Cita previa del agente',
              locator: 'página 9',
              excerpt: 'Contenido citado previamente en el chat.',
            },
          ],
          limitations: [],
          createdAt: '2026-12-26T20:06:00.000Z',
        },
      ],
    };
    const api = createFakeChatApi({ initialConversations: [conversationWithAgentCitations] });
    vi.stubGlobal('fetch', api.fetch);

    renderAtRoute(ROUTES.NOTES);
    const questionInput = (await screen.findByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    )) as HTMLInputElement;

    // Al entrar en /notes no debe deducir lastConsultation del historial del agente.
    expect(screen.queryByText('Resumen previo del agente en el chat.')).toBeNull();
    expect(screen.queryByText('Cita previa del agente')).toBeNull();

    // Al consultar desde el formulario se muestra la nueva respuesta.
    fireEvent.change(questionInput, { target: { value: '¿Qué es serverless?' } });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.CONSULT_BUTTON }));

    const resultRegion = screen.getByRole('region', {
      name: CONVERSATION_COPY.CONSULT_RESULT_LABEL,
    });
    await within(resultRegion).findByText('Según tus apuntes: ¿Qué es serverless?');
    expect(within(resultRegion).getByText('Apuntes Nube - Unidad 2')).toBeTruthy();

    // Al recargar la vista (nuevo montaje), lastConsultation se limpia y no se deduce del historial.
    cleanup();
    renderAtRoute(ROUTES.NOTES);
    await screen.findByLabelText(CONVERSATION_COPY.CONSULT_FORM_LABEL);
    expect(screen.queryByText('Según tus apuntes: ¿Qué es serverless?')).toBeNull();
    expect(screen.queryByText('Cita previa del agente')).toBeNull();
  });

  it('bloquea el formulario mientras se envía un mensaje del chat o durante una consulta en curso y evita doble envío', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderAtRoute(ROUTES.CONVERSATION);
    await screen.findByText('Buenas tardes AURA');

    // 1. Iniciar un envío de chat en curso y cambiar a /notes.
    const deferredSend = api.deferNextSend();
    const chatInput = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL);
    fireEvent.change(chatInput, { target: { value: 'Mensaje en curso del chat' } });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON }));
    await deferredSend.started;

    fireEvent.click(screen.getByRole('button', { name: SIDEBAR_COPY.ADD_NOTES_BUTTON }));

    const consultInput = screen.getByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    ) as HTMLInputElement;
    const consultButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.CONSULT_BUTTON,
    }) as HTMLButtonElement;
    expect(consultInput.readOnly).toBe(true);
    expect(consultButton.disabled).toBe(true);

    fireEvent.change(consultInput, { target: { value: 'Intento mientras envía chat' } });
    expect(consultInput.value).toBe('');

    deferredSend.resolve();
    await waitFor(() => {
      expect(consultInput.readOnly).toBe(false);
    });

    // 2. Evitar doble envío mientras una consulta de apuntes está en curso.
    const deferredConsult = api.deferNextConsult();
    fireEvent.change(consultInput, { target: { value: 'Consulta única a apuntes' } });
    fireEvent.click(consultButton);
    await deferredConsult.started;

    const busyButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.CONSULT_BUTTON_BUSY,
    }) as HTMLButtonElement;
    expect(busyButton.disabled).toBe(true);
    expect(consultInput.readOnly).toBe(true);
    expect(
      screen
        .getAllByRole('status')
        .some((status) => status.textContent === CONVERSATION_COPY.CONSULTING),
    ).toBe(true);

    fireEvent.click(busyButton);
    fireEvent.submit(consultInput.closest('form')!);
    expect(api.consultNotesPostCount).toBe(1);

    deferredConsult.resolve();

    const resultRegion = screen.getByRole('region', {
      name: CONVERSATION_COPY.CONSULT_RESULT_LABEL,
    });
    await within(resultRegion).findByText('Según tus apuntes: Consulta única a apuntes');
    expect(api.consultNotesPostCount).toBe(1);
    await waitFor(() => {
      expect(consultInput.value).toBe('');
    });
  });
});

describe('NotesView — estado de importaciones (CHAT-14 / AUR-77)', () => {
  it('recupera una importación en processing al recargar y tres actualizaciones seguidas mantienen una sola fila sin nuevos POST', async () => {
    const processingImport: ImportReference = {
      importId: '8a1c3f40-51a4-4f6a-8c3e-6b4e93db2001',
      documentId: '550e8400-e29b-41d4-a716-446655440010',
      documentName: 'apuntes-calculo-parcial.pdf',
      operationId: 'op-syncnotes-processing-1',
      statusUrl: '/api/v1/syncnotes/operations/op-syncnotes-processing-1',
      materialId: null,
      status: NotesImportStatus.PROCESSING,
      errorCode: null,
      errorMessage: null,
      expiresAt: '2027-01-05T17:00:00.000Z',
      createdAt: '2026-12-30T10:00:00.000Z',
      updatedAt: '2026-12-30T10:01:00.000Z',
    };
    const api = createFakeChatApi({
      initialConversations: [EXISTING_CONVERSATION],
      initialImportsByConversation: { 'conv-1': [processingImport] },
    });
    vi.stubGlobal('fetch', api.fetch);

    renderAtRoute(NOTES_ADD_ROUTE);
    const firstList = await screen.findByRole('list', {
      name: CONVERSATION_COPY.IMPORT_LIST_HEADING,
    });
    expect(within(firstList).getByText(CONVERSATION_COPY.IMPORT_STATUS_PROCESSING)).toBeTruthy();
    expect(screen.queryByText('op-syncnotes-processing-1')).toBeNull();

    // Recargar la vista: recupera la misma importación en "Procesando" sin volver a importar.
    cleanup();
    renderAtRoute(NOTES_ADD_ROUTE);

    const reloadedList = await screen.findByRole('list', {
      name: CONVERSATION_COPY.IMPORT_LIST_HEADING,
    });
    expect(within(reloadedList).getByText(CONVERSATION_COPY.IMPORT_STATUS_PROCESSING)).toBeTruthy();
    expect(screen.queryByText('op-syncnotes-processing-1')).toBeNull();
    expect(api.createImportPostCount).toBe(0);
    expect(api.refreshImportGetCount).toBe(0);

    // Tres actualizaciones consecutivas de estado.
    api.setNextImportRefreshOutcome({ status: NotesImportStatus.PROCESSING });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON }));
    await waitFor(() => {
      expect(api.refreshImportGetCount).toBe(1);
      const btn = screen.getByRole('button', {
        name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON,
      }) as HTMLButtonElement;
      expect(btn.disabled).toBe(false);
    });

    api.setNextImportRefreshOutcome({ status: NotesImportStatus.PROCESSING });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON }));
    await waitFor(() => {
      expect(api.refreshImportGetCount).toBe(2);
      const btn = screen.getByRole('button', {
        name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON,
      }) as HTMLButtonElement;
      expect(btn.disabled).toBe(false);
    });

    api.setNextImportRefreshOutcome({
      status: NotesImportStatus.SUCCEEDED,
      materialId: 'mat-syncnotes-final-processing',
    });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON }));

    const importList = screen.getByRole('list', { name: CONVERSATION_COPY.IMPORT_LIST_HEADING });
    await within(importList).findByText(CONVERSATION_COPY.IMPORT_STATUS_SUCCEEDED);
    expect(within(importList).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText('mat-syncnotes-final-processing')).toBeNull();
    expect(screen.queryByText('op-syncnotes-processing-1')).toBeNull();
    expect(api.createImportPostCount).toBe(0);
    expect(api.refreshImportGetCount).toBe(3);
  });

  it('muestra alerta con IMPORT_UNAVAILABLE cuando G1 está detenido conservando la fila, y al recuperarse quita la alerta y muestra Completada sin POST', async () => {
    const processingImport: ImportReference = {
      importId: '8a1c3f40-51a4-4f6a-8c3e-6b4e93db2002',
      documentId: '550e8400-e29b-41d4-a716-446655440011',
      documentName: 'apuntes-redes.pdf',
      operationId: 'op-syncnotes-g1-down-1',
      statusUrl: '/api/v1/syncnotes/operations/op-syncnotes-g1-down-1',
      materialId: null,
      status: NotesImportStatus.PROCESSING,
      errorCode: null,
      errorMessage: null,
      expiresAt: '2027-01-05T17:00:00.000Z',
      createdAt: '2026-12-30T11:00:00.000Z',
      updatedAt: '2026-12-30T11:01:00.000Z',
    };
    const api = createFakeChatApi({
      initialConversations: [EXISTING_CONVERSATION],
      initialImportsByConversation: { 'conv-1': [processingImport] },
    });
    vi.stubGlobal('fetch', api.fetch);

    renderAtRoute(NOTES_ADD_ROUTE);
    await screen.findByRole('list', { name: CONVERSATION_COPY.IMPORT_LIST_HEADING });
    expect(screen.queryByText('op-syncnotes-g1-down-1')).toBeNull();

    // Grupo 1 detenido (503) al actualizar estado.
    api.setNextImportRefreshFailure('g1-unavailable-503');
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.IMPORT_UNAVAILABLE);

    const importList = screen.getByRole('list', { name: CONVERSATION_COPY.IMPORT_LIST_HEADING });
    expect(within(importList).getAllByRole('listitem')).toHaveLength(1);
    expect(within(importList).getByText('apuntes-redes.pdf')).toBeTruthy();
    expect(screen.queryByText('op-syncnotes-g1-down-1')).toBeNull();
    expect(within(importList).getByText(CONVERSATION_COPY.IMPORT_STATUS_PROCESSING)).toBeTruthy();
    expect(api.createImportPostCount).toBe(0);

    // Siguiente actualización correcta: quita la alerta y muestra "Completada" sin POST.
    api.setNextImportRefreshOutcome({
      status: NotesImportStatus.SUCCEEDED,
      materialId: 'mat-syncnotes-recovered-1',
    });
    const refreshButton = (await screen.findByRole('button', {
      name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON,
    })) as HTMLButtonElement;
    await waitFor(() => {
      expect(refreshButton.disabled).toBe(false);
    });
    fireEvent.click(refreshButton);

    await within(importList).findByText(CONVERSATION_COPY.IMPORT_STATUS_SUCCEEDED);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(within(importList).getAllByRole('listitem')).toHaveLength(1);
    expect(within(importList).queryByText('mat-syncnotes-recovered-1')).toBeNull();
    expect(api.createImportPostCount).toBe(0);
    expect(api.refreshImportGetCount).toBe(2);
  });
});
