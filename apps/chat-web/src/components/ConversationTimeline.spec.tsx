import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ChatMessageRole, NotesAnswerStatus } from '../api/chat-api.types';
import type { ConversationMessage } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import { applyProgress, createLiveTurn } from '../utils/live-turn';
import { ConversationTimeline } from './ConversationTimeline';

const MESSAGE: ConversationMessage = {
  id: 'message-1',
  conversationId: 'conversation-1',
  role: ChatMessageRole.ASSISTANT,
  content: 'Respuesta de AURA',
  sequence: 1,
  createdAt: '2026-12-29T00:00:00Z',
};

afterEach(cleanup);

describe('ConversationTimeline', () => {
  it('should show an accessible processing indicator only while a response is pending', () => {
    const { rerender } = render(
      <ConversationTimeline messages={[MESSAGE]} liveTurn={createLiveTurn('Consulta')} />,
    );
    expect(screen.getByText('Consulta')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(CONVERSATION_COPY.SENDING);
    rerender(<ConversationTimeline messages={[MESSAGE]} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('should navigate to both edges and preserve the reading position when new messages arrive', () => {
    const { rerender } = render(<ConversationTimeline messages={[MESSAGE]} />);
    const viewport = screen.getByRole('region');
    Object.defineProperties(viewport, {
      scrollHeight: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 200 },
    });
    viewport.scrollTop = 400;
    fireEvent.scroll(viewport);
    expect(screen.getByRole('button', { name: CONVERSATION_COPY.SCROLL_TO_START })).toBeTruthy();
    expect(screen.getByRole('button', { name: CONVERSATION_COPY.SCROLL_TO_LATEST })).toBeTruthy();

    rerender(
      <ConversationTimeline messages={[MESSAGE, { ...MESSAGE, id: 'message-2', sequence: 2 }]} />,
    );
    expect(viewport.scrollTop).toBe(400);

    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.SCROLL_TO_START }));
    expect(viewport.scrollTop).toBe(0);
    expect(document.activeElement).toBe(viewport);
    expect(screen.queryByRole('button', { name: CONVERSATION_COPY.SCROLL_TO_START })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.SCROLL_TO_LATEST }));
    expect(viewport.scrollTop).toBe(1000);
    expect(screen.queryByRole('button', { name: CONVERSATION_COPY.SCROLL_TO_LATEST })).toBeNull();
  });

  it('should follow new messages when the reader is already at the bottom', () => {
    const { rerender } = render(<ConversationTimeline messages={[MESSAGE]} />);
    const viewport = screen.getByRole('region');
    Object.defineProperties(viewport, {
      scrollHeight: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 200 },
    });
    viewport.scrollTop = 800;
    fireEvent.scroll(viewport);
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 1200 });
    rerender(<ConversationTimeline messages={[MESSAGE]} liveTurn={createLiveTurn('Consulta')} />);
    expect(viewport.scrollTop).toBe(1200);
  });

  it('should keep citations and limitations as plain text when loading persisted answers', () => {
    const { container } = render(
      <ConversationTimeline
        messages={[
          {
            ...MESSAGE,
            answerStatus: NotesAnswerStatus.ANSWERED,
            citations: [
              {
                materialId: 'material-1',
                title: '<script>alert("xss")</script> Apunte seguro',
                locator: 'página 4',
                excerpt: '<img src=x onerror=alert(1)> texto literal',
              },
            ],
            limitations: ['<em>Limitación literal</em>'],
          },
        ]}
      />,
    );
    expect(screen.getByText(CONVERSATION_COPY.ANSWER_STATUS_ANSWERED)).toBeTruthy();
    expect(screen.getByText('<script>alert("xss")</script> Apunte seguro')).toBeTruthy();
    expect(screen.getByText('<img src=x onerror=alert(1)> texto literal')).toBeTruthy();
    expect(screen.getByText('<em>Limitación literal</em>')).toBeTruthy();
    expect(
      container.querySelectorAll('script, .message-citations a, .message-citations img'),
    ).toHaveLength(0);
  });

  it('should distinguish insufficient evidence from technical errors when rendering history', () => {
    render(
      <ConversationTimeline
        messages={[
          {
            ...MESSAGE,
            answerStatus: NotesAnswerStatus.INSUFFICIENT_EVIDENCE,
            limitations: ['No hay fragmentos relevantes.'],
          },
        ]}
      />,
    );
    expect(screen.getByText(CONVERSATION_COPY.ANSWER_STATUS_INSUFFICIENT)).toBeTruthy();
    expect(screen.getByText('No hay fragmentos relevantes.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(CONVERSATION_COPY.CITATIONS_HEADING)).toBeNull();
  });

  it('should show what was looked up and the partial text, and keep the steps once saved', () => {
    const name = 'syncnotes_consultar_apuntes';
    const running = applyProgress(createLiveTurn('Consulta'), {
      type: 'tool',
      name,
      status: 'running',
    });
    const { rerender } = render(<ConversationTimeline messages={[]} liveTurn={running} />);
    expect(screen.getByRole('status').textContent).toBe('Consultando tus apuntes…');

    const writing = applyProgress(
      applyProgress(running, { type: 'tool', name, status: 'succeeded' }),
      { type: 'delta', text: 'Respuesta' },
    );
    rerender(<ConversationTimeline messages={[]} liveTurn={writing} />);
    expect(screen.getByText('Consultó tus apuntes')).toBeTruthy();
    expect(screen.getByText('Respuesta')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();

    rerender(
      <ConversationTimeline
        messages={[MESSAGE]}
        liveTurn={{ ...writing, messageId: MESSAGE.id }}
      />,
    );
    expect(screen.getByText('Consultó tus apuntes')).toBeTruthy();
    expect(screen.getAllByText(MESSAGE.content)).toHaveLength(1);
  });
});
