import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_COPY } from '../constants/copy';
import { PageLayout } from './PageLayout';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PageLayout', () => {
  function renderProfileWithLogout(status: number) {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            userId: 'user-1',
            email: 'student@est.ucab.edu.ve',
            displayName: 'Student',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status }));
    vi.stubGlobal('fetch', fetchMock);
    render(
      <MemoryRouter initialEntries={['/conversation']}>
        <Routes>
          <Route
            path="/conversation"
            element={
              <PageLayout>
                <p>Conversación privada</p>
              </PageLayout>
            }
          />
          <Route path="/" element={<p>Pantalla de acceso</p>} />
        </Routes>
      </MemoryRouter>,
    );
    return fetchMock;
  }

  it('should revoke the session and return to access after logout', async () => {
    const fetchMock = renderProfileWithLogout(204);
    fireEvent.click(await screen.findByLabelText(APP_COPY.PROFILE_REGION_LABEL));
    fireEvent.click(screen.getByRole('button', { name: APP_COPY.LOGOUT_BUTTON }));
    await screen.findByText('Pantalla de acceso');
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringContaining('/auth/logout'),
      expect.objectContaining({ method: 'POST', credentials: 'same-origin' }),
    );
    expect(screen.queryByText('Conversación privada')).toBeNull();
  });

  it('should keep the user on the page and allow retry when logout fails', async () => {
    renderProfileWithLogout(500);
    fireEvent.click(await screen.findByLabelText(APP_COPY.PROFILE_REGION_LABEL));
    fireEvent.click(screen.getByRole('button', { name: APP_COPY.LOGOUT_BUTTON }));
    expect((await screen.findByRole('alert')).textContent).toBe(APP_COPY.LOGOUT_ERROR);
    expect(screen.getByText('Conversación privada')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: APP_COPY.LOGOUT_BUTTON }).hasAttribute('disabled'),
    ).toBe(false);
  });

  it('should close the profile disclosure with Escape and restore focus', async () => {
    renderProfileWithLogout(204);
    const profile = await screen.findByLabelText(APP_COPY.PROFILE_REGION_LABEL);
    fireEvent.click(profile);
    const button = screen.getByRole('button', { name: APP_COPY.LOGOUT_BUTTON });
    button.focus();
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(profile.closest('details')?.open).toBe(false);
    expect(document.activeElement).toBe(profile);
  });

  it('should display the authenticated student name and email in the header profile', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            userId: 'user-1',
            email: 'estudiante@est.ucab.edu.ve',
            displayName: 'María Pérez',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    render(
      <MemoryRouter>
        <PageLayout workspace>
          <p>Contenido</p>
        </PageLayout>
      </MemoryRouter>,
    );

    const profile = await screen.findByLabelText(APP_COPY.PROFILE_REGION_LABEL);
    expect(profile.textContent).toContain('María Pérez');
    expect(profile.textContent).toContain('estudiante@est.ucab.edu.ve');
    expect(profile.textContent).toContain('MP');
  });

  it('should omit the profile block when the session endpoint returns unauthorized', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));

    render(
      <MemoryRouter>
        <PageLayout>
          <p>Contenido</p>
        </PageLayout>
      </MemoryRouter>,
    );

    await vi.waitFor(() => {
      expect(screen.queryByLabelText(APP_COPY.PROFILE_REGION_LABEL)).toBeNull();
    });
  });
});
