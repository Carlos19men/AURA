import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatMessageRole } from '../api/chat-api.types';
import type { ConversationMessage } from '../api/chat-api.types';
import { MessageList } from './MessageList';
import { CONVERSATION_COPY } from '../constants/copy';

vi.mock('../api/chat-api-client', () => ({
  getNotesImportOptions: vi.fn().mockResolvedValue({
    subjects: [{ id: 'subject-general', label: 'General', periodId: 'period-2026-1' }],
    periods: [{ id: 'period-2026-1', label: 'Período 2026-1' }],
  }),
}));

const TIMESTAMP = '2026-12-30T00:00:00.000Z';
const SAFE_URL = 'https://example.com/docs';

function buildMessage(overrides: Partial<ConversationMessage>): ConversationMessage {
  return {
    id: 'msg-1',
    conversationId: 'conv-1',
    role: ChatMessageRole.ASSISTANT,
    content: '',
    sequence: 1,
    createdAt: TIMESTAMP,
    ...overrides,
  };
}

describe('MessageList', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders assistant Markdown safely without raw HTML and with safe external links', () => {
    const messages: ConversationMessage[] = [
      buildMessage({
        id: 'msg-assistant',
        role: ChatMessageRole.ASSISTANT,
        content: [
          'Hola **estudiante**',
          '',
          '- Punto uno',
          '- Punto dos',
          '',
          `Visita [la guía](${SAFE_URL})`,
          '',
          '<script>alert("xss")</script>',
          '<img src="x" alt="unsafe" />',
        ].join('\n'),
      }),
    ];

    const { container } = render(<MessageList messages={messages} />);

    expect(screen.getByText('estudiante').tagName).toBe('STRONG');
    expect(screen.getByText('Punto uno').tagName).toBe('LI');
    expect(screen.getByText('Punto dos').tagName).toBe('LI');

    const link = screen.getByRole('link', { name: 'la guía' });
    expect(link.getAttribute('href')).toBe(SAFE_URL);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('keeps user messages as plain text with line-break preservation class', () => {
    const userText = 'Primera línea\nSegunda línea\n**no es negrita**';
    const messages: ConversationMessage[] = [
      buildMessage({
        id: 'msg-user',
        role: ChatMessageRole.USER,
        content: userText,
      }),
    ];

    const { container } = render(<MessageList messages={messages} />);
    const contentElement = container.querySelector('.message-content-user');

    expect(contentElement).not.toBeNull();
    expect(contentElement?.textContent).toBe(userText);
    expect(container.querySelector('strong')).toBeNull();
  });

  it('should render contributor name when citation includes contributorName', () => {
    const messages: ConversationMessage[] = [
      buildMessage({
        id: 'msg-cited',
        role: ChatMessageRole.ASSISTANT,
        content: 'Respuesta basada en apuntes.',
        citations: [
          {
            materialId: 'mat-1',
            title: 'Guía de cálculo',
            contributorName: 'Ana Gomez',
          },
        ],
      }),
    ];

    render(<MessageList messages={messages} />);

    expect(screen.getByText(/Aportado por: Ana Gomez/)).not.toBeNull();
  });
});

describe('MessageList citations', () => {
  it('should show one card per document with the number of fragments', () => {
    const citation = (fragmentId: string) => ({ materialId: 'm1', fragmentId, title: 'Informe' });
    render(
      <MessageList
        messages={[
          {
            id: 'a1',
            role: 'ASSISTANT',
            content: 'Respuesta',
            citations: [citation('f1'), citation('f2'), citation('f3')],
          } as never,
        ]}
      />,
    );
    expect(screen.getAllByText('Informe')).toHaveLength(1);
    expect(screen.getByText(`3 ${CONVERSATION_COPY.CITATION_FRAGMENTS}`)).toBeTruthy();
  });

  it('should name the subject and period instead of showing their identifiers', async () => {
    const citation = {
      materialId: 'm1',
      title: 'Informe',
      subjectId: 'subject-general',
      periodId: 'period-2026-1',
    };
    render(
      <MessageList
        messages={[
          { id: 'a1', role: 'ASSISTANT', content: 'Respuesta', citations: [citation] } as never,
        ]}
      />,
    );
    expect(await screen.findByText(/Materia: General · Período 2026-1/)).toBeTruthy();
  });
});
