import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { AppRoutes } from './App';
import { ACCESS_COPY, APP_COPY, CONVERSATION_COPY, NOT_FOUND_COPY } from './constants/copy';
import { DEMO_QUERY, ROUTES } from './constants/routes';
import { SAMPLE_MESSAGES } from './demo/sample-messages';

const UNKNOWN_ROUTE = '/ruta-inexistente';
const TYPED_MESSAGE = 'Hola, necesito ayuda con mi horario.';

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
  it('should render the access view and link to the conversation when visiting root', () => {
    renderAtRoute(ROUTES.ACCESS);

    expect(screen.getByRole('heading', { level: 1, name: ACCESS_COPY.TITLE })).toBeTruthy();
    expect(screen.getByText(ACCESS_COPY.LOGIN_UNAVAILABLE)).toBeTruthy();

    const signInButton = screen.getByRole('button', { name: ACCESS_COPY.GOOGLE_SIGN_IN_BUTTON });
    expect((signInButton as HTMLButtonElement).disabled).toBe(true);

    const demoLink = screen.getByRole('link', { name: ACCESS_COPY.DEMO_LINK });
    expect(demoLink.getAttribute('href')).toBe(ROUTES.CONVERSATION);
  });

  it('should show the not-found view when visiting an unknown route', () => {
    renderAtRoute(UNKNOWN_ROUTE);

    expect(screen.getByRole('heading', { level: 1, name: NOT_FOUND_COPY.TITLE })).toBeTruthy();
    expect(screen.getByText(NOT_FOUND_COPY.DESCRIPTION)).toBeTruthy();
    const backLink = screen.getByRole('link', { name: NOT_FOUND_COPY.BACK_HOME });
    expect(backLink.getAttribute('href')).toBe(ROUTES.ACCESS);
  });

  it('should show loading then sample messages when opening the conversation view', async () => {
    renderAtRoute(ROUTES.CONVERSATION);

    const status = screen.getByRole('status');
    expect(status.textContent).toBe(APP_COPY.LOADING_MESSAGES);

    const firstMessage = await screen.findByText(SAMPLE_MESSAGES[0].content);
    expect(firstMessage).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.DEMO_NOTICE)).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(SAMPLE_MESSAGES.length);
  });

  it('should show an alert when demo error query parameter is set', async () => {
    renderAtRoute(`${ROUTES.CONVERSATION}?${DEMO_QUERY.PARAM}=${DEMO_QUERY.ERROR_VALUE}`);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.LOAD_ERROR);
    expect(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON })).toBeTruthy();
  });

  it('should append a typed message and ignore empty submissions when submitting the form', async () => {
    renderAtRoute(ROUTES.CONVERSATION);

    await screen.findByText(SAMPLE_MESSAGES[0].content);

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL);
    const submitButton = screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON });

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.click(submitButton);
    expect(screen.getAllByRole('listitem')).toHaveLength(SAMPLE_MESSAGES.length);

    fireEvent.change(input, { target: { value: TYPED_MESSAGE } });
    fireEvent.click(submitButton);

    expect(screen.getByText(TYPED_MESSAGE)).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(SAMPLE_MESSAGES.length + 1);
  });
});
