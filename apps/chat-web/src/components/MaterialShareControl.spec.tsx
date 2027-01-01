import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as chatApiClient from '../api/chat-api-client';
import { MaterialShareControl } from './MaterialShareControl';

vi.mock('../api/chat-api-client', async () => {
  const actual = await vi.importActual<typeof import('../api/chat-api-client')>(
    '../api/chat-api-client',
  );
  return {
    ...actual,
    listMaterialShares: vi.fn(),
    shareMaterial: vi.fn(),
    revokeMaterialShare: vi.fn(),
  };
});

describe('MaterialShareControl', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('should list, share, and revoke classmate access when owner uses Compartir', async () => {
    vi.mocked(chatApiClient.listMaterialShares).mockResolvedValue({
      data: {
        items: [
          {
            granteeId: 'user-2',
            granteeName: 'Maria Perez',
            grantedAt: '2026-12-31T20:00:00.000Z',
          },
        ],
      },
    });
    vi.mocked(chatApiClient.shareMaterial).mockResolvedValue({});
    vi.mocked(chatApiClient.revokeMaterialShare).mockResolvedValue({});

    render(<MaterialShareControl materialId="mat-1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Compartir' }));

    await waitFor(() => {
      expect(screen.getByText('Maria Perez')).not.toBeNull();
    });

    fireEvent.change(screen.getByLabelText(/Correo @est\.ucab\.edu\.ve/), {
      target: { value: 'maria@est.ucab.edu.ve' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Dar acceso' }));

    await waitFor(() => {
      expect(chatApiClient.shareMaterial).toHaveBeenCalledWith(
        'mat-1',
        'maria@est.ucab.edu.ve',
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }));

    await waitFor(() => {
      expect(chatApiClient.revokeMaterialShare).toHaveBeenCalledWith('mat-1', 'user-2');
    });
  });
});
