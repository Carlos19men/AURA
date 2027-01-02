import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { AppRoutes } from './App';
import { GOOGLE_LOGIN_PATH } from './config/app-config';
import { DEFAULT_CHAT_API_URL } from './constants/config';
import { APP_COPY, ACCESS_COPY, NOT_FOUND_COPY } from './constants/copy';
import { ROUTES } from './constants/routes';

const UNKNOWN_ROUTE = '/ruta-inexistente';

function renderAtRoute(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
});

describe('AppRoutes', () => {
  it('should render the access view with an enabled Google login link and conversation link', () => {
    renderAtRoute(ROUTES.ACCESS);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: `${ACCESS_COPY.TITLE_GREETING} ${APP_COPY.BRAND_NAME}`,
      }),
    ).toBeTruthy();
    expect(screen.getByText(ACCESS_COPY.LOGIN_HELP)).toBeTruthy();

    const signInLink = screen.getByRole('link', { name: ACCESS_COPY.GOOGLE_SIGN_IN_BUTTON });
    expect(signInLink.getAttribute('href')).toBe(`${DEFAULT_CHAT_API_URL}${GOOGLE_LOGIN_PATH}`);
    expect(screen.queryByRole('button', { name: ACCESS_COPY.GOOGLE_SIGN_IN_BUTTON })).toBeNull();

    const conversationLink = screen.getByRole('link', { name: ACCESS_COPY.CONVERSATION_LINK });
    expect(conversationLink.getAttribute('href')).toBe(ROUTES.CONVERSATION);
  });

  it('should show the not-found view when visiting an unknown route', () => {
    renderAtRoute(UNKNOWN_ROUTE);

    expect(screen.getByRole('heading', { level: 1, name: NOT_FOUND_COPY.TITLE })).toBeTruthy();
    expect(screen.getByText(NOT_FOUND_COPY.DESCRIPTION)).toBeTruthy();
    const backLink = screen.getByRole('link', { name: NOT_FOUND_COPY.BACK_HOME });
    expect(backLink.getAttribute('href')).toBe(ROUTES.ACCESS);
  });
});
