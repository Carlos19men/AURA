import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteDocument,
  generateStudyGuide,
  getStudyGuideMarkdown,
  listStudyGuides,
  listSyncnotesMaterials,
  publishStudyGuideToNotion,
} from '../api/chat-api-client';
import { LIMIT_COPY, SAVED_GUIDE_COPY, STUDY_GUIDE_COPY } from '../constants/copy';
import { StudyGuideSection } from './StudyGuideSection';

vi.mock('../api/chat-api-client', () => ({
  listSyncnotesMaterials: vi.fn(),
  generateStudyGuide: vi.fn(),
  listStudyGuides: vi.fn(() => Promise.resolve([])),
  getStudyGuideMarkdown: vi.fn(),
  deleteDocument: vi.fn(),
  publishStudyGuideToNotion: vi.fn(),
}));

describe('StudyGuideSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should reload the notes when a new import finishes', async () => {
    vi.mocked(listSyncnotesMaterials).mockResolvedValueOnce({ items: [] });
    vi.mocked(listSyncnotesMaterials).mockResolvedValueOnce({
      items: [{ materialId: 'mat-9', title: 'Recién', ownedByMe: true, contributorName: 'Yo' }],
    });

    const { rerender } = render(<StudyGuideSection refreshKey={0} />);
    await waitFor(() => expect(listSyncnotesMaterials).toHaveBeenCalled());
    rerender(<StudyGuideSection refreshKey={1} />);

    expect(await screen.findByRole('checkbox', { name: /Recién/ })).toBeTruthy();
  });

  it('should open and delete a saved guide', async () => {
    vi.mocked(listSyncnotesMaterials).mockResolvedValueOnce({ items: [] });
    vi.mocked(listStudyGuides).mockResolvedValueOnce([
      { documentId: 'doc-7', fileName: 'Derivadas.md', createdAt: '2027-01-02T15:00:00.000Z' },
    ]);
    vi.mocked(getStudyGuideMarkdown).mockResolvedValueOnce('# Regla de la cadena');
    vi.mocked(deleteDocument).mockResolvedValueOnce();

    render(<StudyGuideSection />);
    fireEvent.click(await screen.findByRole('button', { name: /^Abrir guía: Derivadas/ }));
    expect(await screen.findByText('Regla de la cadena')).toBeTruthy();
    expect(getStudyGuideMarkdown).toHaveBeenCalledWith('doc-7');

    fireEvent.click(screen.getByRole('button', { name: SAVED_GUIDE_COPY.BACK_BUTTON }));
    expect(screen.queryByText('Regla de la cadena')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Eliminar guía: Derivadas/ }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: SAVED_GUIDE_COPY.DELETE_DIALOG_CONFIRM,
      }),
    );
    await waitFor(() => expect(screen.queryByText('Derivadas')).toBeNull());
    expect(deleteDocument).toHaveBeenCalledWith('doc-7');
  });

  it('should explain the usage limit when the student reaches it', async () => {
    vi.mocked(listSyncnotesMaterials).mockResolvedValueOnce({
      items: [{ materialId: 'mat-1', title: 'Apunte 1', ownedByMe: true }],
    });
    vi.mocked(generateStudyGuide).mockRejectedValueOnce(
      Object.assign(new Error('limit'), { code: 'RATE_LIMIT_EXCEEDED' }),
    );

    render(<StudyGuideSection />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /Apunte 1/i }));
    fireEvent.click(screen.getByRole('button', { name: STUDY_GUIDE_COPY.GENERATE_BUTTON }));

    expect(await screen.findByText(LIMIT_COPY.REACHED)).toBeTruthy();
  });

  it('should generate and render a study guide when materials are selected', async () => {
    vi.mocked(listSyncnotesMaterials).mockResolvedValueOnce({
      items: [
        { materialId: 'mat-1', title: 'Apunte 1', ownedByMe: true, contributorName: 'Yo' },
        { materialId: 'mat-2', title: 'Apunte 2', ownedByMe: false, contributorName: 'Ana' },
      ],
    });
    vi.mocked(generateStudyGuide).mockResolvedValueOnce({
      documentId: 'doc-1',
      fileName: 'Guia.md',
      markdown: '# Guia consolidada\n\nContenido de prueba.',
      truncated: true,
      sources: [{ materialId: 'mat-1', title: 'Apunte 1', contributorName: 'Yo' }],
    });

    render(<StudyGuideSection />);

    const checkbox = await screen.findByRole('checkbox', { name: /Apunte 1/i });
    fireEvent.click(checkbox);
    fireEvent.click(screen.getByRole('button', { name: STUDY_GUIDE_COPY.GENERATE_BUTTON }));

    expect(await screen.findByText('Guia consolidada')).toBeTruthy();
    expect(screen.getByText(STUDY_GUIDE_COPY.TRUNCATED_NOTICE)).toBeTruthy();
    expect(generateStudyGuide).toHaveBeenCalledWith({ materialIds: ['mat-1'] });
  });

  it('should publish the generated guide to Notion when URL and token are provided', async () => {
    vi.mocked(listSyncnotesMaterials).mockResolvedValueOnce({
      items: [{ materialId: 'mat-1', title: 'Apunte 1', ownedByMe: true }],
    });
    vi.mocked(generateStudyGuide).mockResolvedValueOnce({
      documentId: 'doc-1',
      fileName: 'Guia.md',
      markdown: '# Guia',
      truncated: false,
      sources: [],
    });
    vi.mocked(publishStudyGuideToNotion).mockResolvedValueOnce({
      pageUrl: 'https://www.notion.so/child-page-123',
    });

    render(<StudyGuideSection />);

    fireEvent.click(await screen.findByRole('checkbox', { name: /Apunte 1/i }));
    fireEvent.click(screen.getByRole('button', { name: STUDY_GUIDE_COPY.GENERATE_BUTTON }));

    const urlInput = await screen.findByLabelText(STUDY_GUIDE_COPY.NOTION_URL_LABEL);
    const tokenInput = screen.getByLabelText(STUDY_GUIDE_COPY.NOTION_TOKEN_LABEL);
    fireEvent.change(urlInput, {
      target: { value: 'https://www.notion.so/Parent-0123456789abcdef0123456789abcdef' },
    });
    fireEvent.change(tokenInput, { target: { value: 'secret-token' } });
    fireEvent.click(screen.getByRole('button', { name: STUDY_GUIDE_COPY.NOTION_PUBLISH_BUTTON }));

    await waitFor(() => {
      expect(publishStudyGuideToNotion).toHaveBeenCalledWith({
        documentId: 'doc-1',
        parentPageUrl: 'https://www.notion.so/Parent-0123456789abcdef0123456789abcdef',
        notionToken: 'secret-token',
      });
    });
    expect(
      await screen.findByRole('link', { name: STUDY_GUIDE_COPY.NOTION_OPEN_LINK }),
    ).toBeTruthy();
  });
});
