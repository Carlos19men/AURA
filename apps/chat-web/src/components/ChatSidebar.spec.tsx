import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ConversationSummary } from '../api/chat-api.types';
import { SIDEBAR_COPY } from '../constants/copy';
import { ChatSidebar } from './ChatSidebar';

const CONVERSATIONS: readonly ConversationSummary[] = [
  {
    id: 'conv-1',
    ownerId: 'user-1',
    title: 'Duda de Cálculo I',
    createdAt: '2026-12-28T10:00:00.000Z',
    updatedAt: '2026-12-29T12:00:00.000Z',
  },
  {
    id: 'conv-2',
    ownerId: 'user-1',
    title: null,
    createdAt: '2026-12-27T10:00:00.000Z',
    updatedAt: '2026-12-27T11:00:00.000Z',
  },
];

describe('ChatSidebar', () => {
  it('should show empty history when the student has no conversations', () => {
    render(
      <ChatSidebar
        conversations={[]}
        activeConversationId={null}
        onSelectConversation={vi.fn()}
        onNewConversation={vi.fn()}
      />,
    );

    expect(screen.getByText(SIDEBAR_COPY.HISTORY_EMPTY)).not.toBeNull();
  });

  it('should render real conversations and call onSelectConversation when clicked', () => {
    const onSelectConversation = vi.fn();

    render(
      <ChatSidebar
        conversations={CONVERSATIONS}
        activeConversationId="conv-1"
        onSelectConversation={onSelectConversation}
        onNewConversation={vi.fn()}
      />,
    );

    const firstButton = screen.getByRole('button', { name: /Duda de Cálculo I/i });
    const untitledButton = screen.getByRole('button', {
      name: new RegExp(SIDEBAR_COPY.UNTITLED_CONVERSATION, 'i'),
    });

    expect(firstButton.getAttribute('aria-pressed')).toBe('true');
    expect(untitledButton.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(untitledButton);
    expect(onSelectConversation).toHaveBeenCalledWith('conv-2');
  });

  it('should call onNewConversation when the new chat button is clicked', () => {
    const onNewConversation = vi.fn();

    render(
      <ChatSidebar
        conversations={CONVERSATIONS}
        activeConversationId="conv-1"
        onSelectConversation={vi.fn()}
        onNewConversation={onNewConversation}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: new RegExp(SIDEBAR_COPY.NEW_CHAT_BUTTON) }));
    expect(onNewConversation).toHaveBeenCalledTimes(1);
  });
});
