import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOCK_CHAT_HISTORY, SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { ChatSidebar } from './ChatSidebar';

afterEach(() => {
  cleanup();
});

describe('ChatSidebar', () => {
  it('should render navigation actions above mocked chat history and trigger callbacks', () => {
    const onSelectHistory = vi.fn();
    const onNavigate = vi.fn();

    render(
      <ChatSidebar
        activeRoute={ROUTES.CONVERSATION}
        activeHistoryId={MOCK_CHAT_HISTORY[0].id}
        onSelectHistory={onSelectHistory}
        onNavigate={onNavigate}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /\+?\s*Agregar apuntes/i }));
    expect(onNavigate).toHaveBeenCalledWith(ROUTES.NOTES);

    fireEvent.click(screen.getByRole('button', { name: /\+?\s*Nuevo material/i }));
    expect(onNavigate).toHaveBeenCalledWith(ROUTES.MATERIALS);

    fireEvent.click(screen.getByRole('button', { name: SIDEBAR_COPY.RESOURCES_BUTTON }));
    expect(onNavigate).toHaveBeenCalledWith(ROUTES.RESOURCES);

    const historyNav = screen.getByRole('navigation', { name: SIDEBAR_COPY.HISTORY_NAV_LABEL });
    expect(historyNav.textContent).toContain(MOCK_CHAT_HISTORY[0].title);
    expect(historyNav.textContent).toContain(MOCK_CHAT_HISTORY[1].title);

    fireEvent.click(screen.getByRole('button', { name: new RegExp(MOCK_CHAT_HISTORY[1].title) }));
    expect(onSelectHistory).toHaveBeenCalledWith(MOCK_CHAT_HISTORY[1].id);
  });

  it('should mark the resources button as active when activeRoute is /resources', () => {
    render(
      <ChatSidebar
        activeRoute={ROUTES.RESOURCES}
        activeHistoryId={MOCK_CHAT_HISTORY[0].id}
        onSelectHistory={vi.fn()}
        onNavigate={vi.fn()}
      />,
    );

    const resourcesButton = screen.getByRole('button', { name: SIDEBAR_COPY.RESOURCES_BUTTON });
    expect(resourcesButton.getAttribute('aria-current')).toBe('page');
  });
});
