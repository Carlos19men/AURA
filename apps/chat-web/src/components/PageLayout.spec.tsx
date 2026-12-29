import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_COPY } from '../constants/copy';
import { PageLayout } from './PageLayout';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PageLayout', () => {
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
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 401 })),
    );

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
