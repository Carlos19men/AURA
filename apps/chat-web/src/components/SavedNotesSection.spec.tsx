import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getMaterialOriginalUrl,
  listSyncnotesMaterials,
  retireMaterial,
} from '../api/chat-api-client';
import { CONVERSATION_COPY, RETIRE_NOTE_COPY } from '../constants/copy';
import { SavedNotesSection } from './SavedNotesSection';

vi.mock('../api/chat-api-client', () => ({
  listSyncnotesMaterials: vi.fn(),
  retireMaterial: vi.fn(),
  getMaterialOriginalUrl: vi.fn(
    (materialId: string) => `/api/g1/syncnotes/materials/${materialId}/original`,
  ),
}));

describe('SavedNotesSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should separate own notes from those shared with the student when loaded', async () => {
    vi.mocked(listSyncnotesMaterials).mockResolvedValueOnce({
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
    });

    render(<SavedNotesSection />);

    expect(await screen.findByText('Shared Class Notes')).toBeTruthy();
    const ownList = screen.getByRole('list', { name: CONVERSATION_COPY.OWN_SECTION_TITLE });
    expect(within(ownList).getByText('My Own Note')).toBeTruthy();
    expect(within(ownList).queryByText('Shared Class Notes')).toBeNull();
    expect(screen.getByText(`${CONVERSATION_COPY.SHARE_CONTRIBUTED_BY} Ana Pérez`)).toBeTruthy();

    const link = screen.getByRole('link', { name: CONVERSATION_COPY.SHARE_OPEN_ORIGINAL });
    expect(getMaterialOriginalUrl).toHaveBeenCalledWith('mat-shared');
    expect(link.getAttribute('href')).toBe('/api/g1/syncnotes/materials/mat-shared/original');
  });

  it('should render empty state when no materials are shared with the student', async () => {
    vi.mocked(listSyncnotesMaterials).mockResolvedValueOnce({
      items: [
        {
          materialId: 'mat-owned',
          title: 'My Own Note',
          contributorName: 'Me',
          ownedByMe: true,
        },
      ],
    });

    render(<SavedNotesSection />);

    expect(await screen.findByText(CONVERSATION_COPY.SHARED_LIST_EMPTY)).toBeTruthy();
  });

  it('should withdraw an own note only after the student confirms', async () => {
    vi.mocked(listSyncnotesMaterials).mockResolvedValueOnce({
      items: [{ materialId: 'mat-1', title: 'Límites', ownedByMe: true, version: 3 }],
    });
    vi.mocked(retireMaterial).mockRejectedValueOnce(new Error('network error'));
    vi.mocked(retireMaterial).mockResolvedValueOnce();
    const onRetired = vi.fn();

    render(<SavedNotesSection onRetired={onRetired} />);
    fireEvent.click(await screen.findByRole('button', { name: /^Retirar apunte: Límites/ }));
    expect(retireMaterial).not.toHaveBeenCalled();

    const confirm = within(screen.getByRole('dialog')).getByRole('button', {
      name: RETIRE_NOTE_COPY.DELETE_DIALOG_CONFIRM,
    });
    fireEvent.click(confirm);
    expect(await screen.findByText(RETIRE_NOTE_COPY.ERROR)).toBeTruthy();
    expect(onRetired).not.toHaveBeenCalled();

    fireEvent.click(confirm);
    expect(await screen.findByText(CONVERSATION_COPY.OWN_LIST_EMPTY)).toBeTruthy();
    expect(retireMaterial).toHaveBeenLastCalledWith('mat-1', 3);
    expect(onRetired).toHaveBeenCalledWith('mat-1');
  });

  it('should render error state when loading shared materials fails', async () => {
    vi.mocked(listSyncnotesMaterials).mockRejectedValueOnce(new Error('network error'));

    render(<SavedNotesSection />);

    await waitFor(() => {
      expect(screen.getByText(CONVERSATION_COPY.SHARED_LIST_ERROR)).toBeTruthy();
    });
  });
});
