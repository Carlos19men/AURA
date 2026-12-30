import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ConversationSummary, SessionSummary } from '../api/chat-api.types';
import { APP_COPY, SIDEBAR_COPY } from '../constants/copy';
import { ChatSidebar } from './ChatSidebar';

const TEST_SESSION: SessionSummary = {
  userId: 'user-1',
  email: 'maria.perez@est.ucab.edu.ve',
  displayName: 'María Pérez',
};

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

  it('should display the signed-in user details and call onLogout when clicked', () => {
    const onLogout = vi.fn();

    render(
      <ChatSidebar
        conversations={CONVERSATIONS}
        activeConversationId="conv-1"
        onSelectConversation={vi.fn()}
        onNewConversation={vi.fn()}
        session={TEST_SESSION}
        onLogout={onLogout}
      />,
    );

    const region = screen.getByRole('region', { name: APP_COPY.PROFILE_REGION_LABEL });
    expect(region.textContent).toContain('María Pérez');
    expect(region.textContent).toContain('maria.perez@est.ucab.edu.ve');
    expect(region.textContent).toContain('MP');

    fireEvent.click(screen.getByRole('button', { name: APP_COPY.LOGOUT_BUTTON }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('should disable the logout button while logging out', () => {
    render(
      <ChatSidebar
        conversations={CONVERSATIONS}
        activeConversationId="conv-1"
        onSelectConversation={vi.fn()}
        onNewConversation={vi.fn()}
        session={TEST_SESSION}
        isLoggingOut
        onLogout={vi.fn()}
      />,
    );

    const button = screen.getByRole('button', { name: APP_COPY.LOGOUT_BUSY });
    expect(button.hasAttribute('disabled')).toBe(true);
  });

  it('should show an error alert when logout fails', () => {
    render(
      <ChatSidebar
        conversations={CONVERSATIONS}
        activeConversationId="conv-1"
        onSelectConversation={vi.fn()}
        onNewConversation={vi.fn()}
        session={TEST_SESSION}
        logoutError
        onLogout={vi.fn()}
      />,
    );

    expect(screen.getByRole('alert').textContent).toBe(APP_COPY.LOGOUT_ERROR);
  });

  it('should fall back to email prefix when displayName is null', () => {
    render(
      <ChatSidebar
        conversations={CONVERSATIONS}
        activeConversationId="conv-1"
        onSelectConversation={vi.fn()}
        onNewConversation={vi.fn()}
        session={{ userId: 'user-2', email: 'estudiante@est.ucab.edu.ve', displayName: null }}
        onLogout={vi.fn()}
      />,
    );

    const region = screen.getByRole('region', { name: APP_COPY.PROFILE_REGION_LABEL });
    expect(region.textContent).toContain('estudiante');
    expect(region.textContent).toContain('estudiante@est.ucab.edu.ve');
  });
});
