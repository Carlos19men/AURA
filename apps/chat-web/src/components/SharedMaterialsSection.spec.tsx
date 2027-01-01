import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMaterialOriginalUrl, listSyncnotesMaterials } from '../api/chat-api-client';
import { CONVERSATION_COPY } from '../constants/copy';
import { SharedMaterialsSection } from './SharedMaterialsSection';

vi.mock('../api/chat-api-client', () => ({
  listSyncnotesMaterials: vi.fn(),
  getMaterialOriginalUrl: vi.fn((materialId: string) => `/api/g1/syncnotes/materials/${materialId}/original`),
}));

describe('SharedMaterialsSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should render only shared materials with contributor and original link when loaded', async () => {
    vi.mocked(listSyncnotesMaterials).mockResolvedValueOnce({
      data: {
        items: [
          {
            materialId: 'mat-owned',
            title: 'My Own Note',
            contributorName: 'Me',
            ownedByMe: true,
          },
          {
            materialId: 'mat-shared',
            title: 'Shared Class Notes',
            contributorName: 'Ana Pérez',
            ownedByMe: false,
          },
        ],
      },
    });

    render(<SharedMaterialsSection />);

    expect(await screen.findByText('Shared Class Notes')).toBeTruthy();
    expect(screen.queryByText('My Own Note')).toBeNull();
    expect(screen.getByText(`${CONVERSATION_COPY.SHARE_CONTRIBUTED_BY} Ana Pérez`)).toBeTruthy();

    const link = screen.getByRole('link', { name: CONVERSATION_COPY.SHARE_OPEN_ORIGINAL });
    expect(getMaterialOriginalUrl).toHaveBeenCalledWith('mat-shared');
    expect(link.getAttribute('href')).toBe('/api/g1/syncnotes/materials/mat-shared/original');
  });

  it('should render empty state when no materials are shared with the student', async () => {
    vi.mocked(listSyncnotesMaterials).mockResolvedValueOnce({
      data: {
        items: [
          {
            materialId: 'mat-owned',
            title: 'My Own Note',
            contributorName: 'Me',
            ownedByMe: true,
          },
        ],
      },
    });

    render(<SharedMaterialsSection />);

    expect(await screen.findByText(CONVERSATION_COPY.SHARED_LIST_EMPTY)).toBeTruthy();
  });

  it('should render error state when loading shared materials fails', async () => {
    vi.mocked(listSyncnotesMaterials).mockRejectedValueOnce(new Error('network error'));

    render(<SharedMaterialsSection />);

    await waitFor(() => {
      expect(screen.getByText(CONVERSATION_COPY.SHARED_LIST_ERROR)).toBeTruthy();
    });
  });
});
