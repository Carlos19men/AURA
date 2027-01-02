import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LINK_COPY } from '../constants/copy';
import { NotesLinkImportForm } from './NotesLinkImportForm';

describe('NotesLinkImportForm', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('should show Notion token field only when a Notion URL is entered', () => {
    render(<NotesLinkImportForm onRegistered={vi.fn()} />);

    const urlInput = screen.getByLabelText('Enlace del documento');
    fireEvent.change(urlInput, {
      target: { value: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit' },
    });
    expect(screen.queryByLabelText('Token de integración de Notion')).toBeNull();

    fireEvent.change(urlInput, {
      target: { value: 'https://www.notion.so/team/Page-0123456789abcdef0123456789abcdef' },
    });
    expect(screen.getByLabelText('Token de integración de Notion')).toBeTruthy();
  });

  it('should call onRegistered with documentId and fileName when link succeeds', async () => {
    const onRegistered = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ documentId: 'doc-42', fileName: 'google_docs-1AbCdEfG.md' }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
    );

    render(<NotesLinkImportForm onRegistered={onRegistered} />);
    fireEvent.change(screen.getByLabelText('Enlace del documento'), {
      target: { value: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit' },
    });
    fireEvent.click(screen.getByRole('button', { name: LINK_COPY.SUBMIT }));

    await waitFor(() => {
      expect(onRegistered).toHaveBeenCalledWith({
        documentId: 'doc-42',
        fileName: 'google_docs-1AbCdEfG.md',
      });
    });
  });

  it('should display a Spanish error when backend returns LINK_NOT_SHARED', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: 'LINK_NOT_SHARED' }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    render(<NotesLinkImportForm onRegistered={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Enlace del documento'), {
      target: { value: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit' },
    });
    fireEvent.click(screen.getByRole('button', { name: LINK_COPY.SUBMIT }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('no está compartido');
    });
  });
});
