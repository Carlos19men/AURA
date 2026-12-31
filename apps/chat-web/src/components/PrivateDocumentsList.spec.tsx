import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteDocument, listDocuments } from '../api/chat-api-client';
import { DocumentPurpose, DocumentStatus } from '../api/chat-api.types';
import type { DocumentListItem } from '../api/chat-api.types';
import { MATERIALS_LIST_COPY } from '../constants/copy';
import { PrivateDocumentsList } from './PrivateDocumentsList';

vi.mock('../api/chat-api-client', async () => {
  const actual = await vi.importActual<typeof import('../api/chat-api-client')>(
    '../api/chat-api-client',
  );
  return {
    ...actual,
    listDocuments: vi.fn(),
    deleteDocument: vi.fn(),
  };
});

function createDocumentItem(overrides: Partial<DocumentListItem> = {}): DocumentListItem {
  return {
    documentId: 'doc-1',
    fileName: 'apuntes-nube.pdf',
    mediaType: 'application/pdf',
    extension: '.pdf',
    sizeBytes: 12_345,
    checksumSha256: 'abc123',
    purpose: DocumentPurpose.STUDY,
    createdAt: '2026-12-28T16:00:00.000Z',
    expiresAt: '2027-01-27T16:00:00.000Z',
    status: DocumentStatus.AVAILABLE,
    ...overrides,
  };
}

describe('PrivateDocumentsList', () => {
  const mockedListDocuments = vi.mocked(listDocuments);
  const mockedDeleteDocument = vi.mocked(deleteDocument);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should list own files with name, type, date and status when loaded', async () => {
    mockedListDocuments.mockResolvedValueOnce({
      items: [
        createDocumentItem(),
        createDocumentItem({
          documentId: 'doc-2',
          fileName: 'horario.xlsx',
          mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          extension: '.xlsx',
        }),
      ],
      nextCursor: null,
    });

    render(<PrivateDocumentsList onSessionExpired={vi.fn()} />);

    expect(await screen.findByText('apuntes-nube.pdf')).toBeTruthy();
    expect(screen.getByText('horario.xlsx')).toBeTruthy();
    expect(screen.getByText(MATERIALS_LIST_COPY.TYPE_PDF)).toBeTruthy();
    expect(screen.getByText(MATERIALS_LIST_COPY.TYPE_XLSX)).toBeTruthy();
    expect(screen.getAllByText(MATERIALS_LIST_COPY.STATUS_AVAILABLE)).toHaveLength(2);
  });

  it('should load the next page when load more is clicked', async () => {
    mockedListDocuments
      .mockResolvedValueOnce({
        items: [createDocumentItem({ documentId: 'doc-1', fileName: 'uno.pdf' })],
        nextCursor: 'cursor-page-2',
      })
      .mockResolvedValueOnce({
        items: [createDocumentItem({ documentId: 'doc-2', fileName: 'dos.pdf' })],
        nextCursor: null,
      });

    render(<PrivateDocumentsList onSessionExpired={vi.fn()} />);

    expect(await screen.findByText('uno.pdf')).toBeTruthy();
    const loadMoreButton = screen.getByRole('button', { name: MATERIALS_LIST_COPY.LOAD_MORE });
    fireEvent.click(loadMoreButton);

    expect(await screen.findByText('dos.pdf')).toBeTruthy();
    expect(mockedListDocuments).toHaveBeenLastCalledWith({
      limit: 20,
      cursor: 'cursor-page-2',
    });
    expect(screen.queryByRole('button', { name: MATERIALS_LIST_COPY.LOAD_MORE })).toBeNull();
  });

  it('should open confirmation dialog stating imported notes remain and close on Escape without deleting', async () => {
    mockedListDocuments.mockResolvedValueOnce({
      items: [createDocumentItem()],
      nextCursor: null,
    });

    render(<PrivateDocumentsList onSessionExpired={vi.fn()} />);

    const deleteButton = await screen.findByRole('button', {
      name: MATERIALS_LIST_COPY.DELETE_BUTTON,
    });
    fireEvent.click(deleteButton);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain(MATERIALS_LIST_COPY.DELETE_DIALOG_NOTES_IMPACT);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: MATERIALS_LIST_COPY.DELETE_DIALOG_CANCEL }),
    );

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(mockedDeleteDocument).not.toHaveBeenCalled();
    expect(screen.getByText('apuntes-nube.pdf')).toBeTruthy();
  });

  it('should delete file and remove it from the list when confirmed', async () => {
    mockedListDocuments.mockResolvedValueOnce({
      items: [createDocumentItem()],
      nextCursor: null,
    });
    mockedDeleteDocument.mockResolvedValueOnce(undefined);

    render(<PrivateDocumentsList onSessionExpired={vi.fn()} />);

    const deleteButton = await screen.findByRole('button', {
      name: MATERIALS_LIST_COPY.DELETE_BUTTON,
    });
    fireEvent.click(deleteButton);

    const confirmButton = screen.getByRole('button', {
      name: MATERIALS_LIST_COPY.DELETE_DIALOG_CONFIRM,
    });
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(mockedDeleteDocument).toHaveBeenCalledWith('doc-1');
    });
    await waitFor(() => {
      expect(screen.queryByText('apuntes-nube.pdf')).toBeNull();
    });
  });

  it('should call onImport with the row document when import button is clicked', async () => {
    const doc = createDocumentItem({ documentId: 'doc-import', fileName: 'guia.pdf' });
    const onImport = vi.fn();
    mockedListDocuments.mockResolvedValueOnce({
      items: [doc],
      nextCursor: null,
    });

    render(<PrivateDocumentsList onSessionExpired={vi.fn()} onImport={onImport} />);

    const importButton = await screen.findByRole('button', {
      name: MATERIALS_LIST_COPY.IMPORT_BUTTON,
    });
    fireEvent.click(importButton);

    expect(onImport).toHaveBeenCalledWith(doc);
  });
});
