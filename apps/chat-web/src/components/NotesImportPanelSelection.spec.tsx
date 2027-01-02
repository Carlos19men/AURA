import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DocumentPurpose, NotesImportStatus } from '../api/chat-api.types';
import type { AcademicOptionItem, ImportReference, SubjectOptionItem } from '../api/chat-api.types';
import { APP_COPY, CONVERSATION_COPY } from '../constants/copy';
import { NotesImportPanel } from './NotesImportPanel';

const SUBJECTS: SubjectOptionItem[] = [
  { id: 'INF-101', label: 'Algoritmos y Programación', periodId: '2026-1' },
  { id: 'INF-202', label: 'Computación en la Nube', periodId: '2026-2' },
];

const PERIODS: AcademicOptionItem[] = [
  { id: '2026-1', label: 'Semestre 2026-1' },
  { id: '2026-2', label: 'Semestre 2026-2' },
];

const SAMPLE_IMPORT: ImportReference = {
  importId: 'imp-1',
  documentId: 'doc-1',
  documentName: 'apuntes.pdf',
  operationId: 'op-1',
  statusUrl: '/status/op-1',
  materialId: null,
  status: NotesImportStatus.PROCESSING,
  errorCode: null,
  errorMessage: null,
  expiresAt: null,
  createdAt: '2026-12-30T12:00:00.000Z',
  updatedAt: '2026-12-30T12:00:00.000Z',
};

describe('NotesImportPanel', () => {
  it('should not render text inputs for documentId, subjectId or periodId when mounted', () => {
    render(
      <NotesImportPanel
        documentId="doc-1"
        documentName="apuntes.pdf"
        onDocumentIdChange={vi.fn()}
        subjectId=""
        onSubjectIdChange={vi.fn()}
        periodId=""
        onPeriodIdChange={vi.fn()}
        subjects={SUBJECTS}
        periods={PERIODS}
        purpose={DocumentPurpose.STUDY}
        onPurposeChange={vi.fn()}
        imports={[]}
        isCreatingImport={false}
        refreshingImportId={null}
        importError={null}
        onCreateImport={vi.fn().mockResolvedValue(true)}
        onRefreshImport={vi.fn().mockResolvedValue(true)}
      />,
    );

    // The only text inputs are the optional details, folded by default.
    for (const input of screen.getAllByRole('textbox')) {
      expect(input.closest('details')?.open).toBe(false);
    }
    for (const name of [
      CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL,
      CONVERSATION_COPY.IMPORT_PERIOD_ID_LABEL,
    ]) {
      expect(screen.queryByRole('textbox', { name })).toBeNull();
    }
    expect(screen.queryByDisplayValue('doc-1')).toBeNull();
    expect(screen.getByText('apuntes.pdf')).toBeTruthy();
    expect(
      screen.getByRole('combobox', { name: CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL }),
    ).toBeTruthy();
    expect(
      screen.getByRole('combobox', { name: CONVERSATION_COPY.IMPORT_PERIOD_ID_LABEL }),
    ).toBeTruthy();
  });

  it('should show loading state and disable selects when options are loading', () => {
    render(
      <NotesImportPanel
        documentId="doc-1"
        documentName="apuntes.pdf"
        onDocumentIdChange={vi.fn()}
        subjectId=""
        onSubjectIdChange={vi.fn()}
        periodId=""
        onPeriodIdChange={vi.fn()}
        subjects={[]}
        periods={[]}
        isLoadingOptions
        purpose={DocumentPurpose.STUDY}
        onPurposeChange={vi.fn()}
        imports={[]}
        isCreatingImport={false}
        refreshingImportId={null}
        importError={null}
        onCreateImport={vi.fn().mockResolvedValue(true)}
        onRefreshImport={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(screen.getByText(CONVERSATION_COPY.IMPORT_OPTIONS_LOADING)).toBeTruthy();
    expect(
      (
        screen.getByRole('combobox', {
          name: CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL,
        }) as HTMLSelectElement
      ).disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole('combobox', {
          name: CONVERSATION_COPY.IMPORT_PERIOD_ID_LABEL,
        }) as HTMLSelectElement
      ).disabled,
    ).toBe(true);
  });

  it('should show empty state when subjects and periods are empty', () => {
    render(
      <NotesImportPanel
        documentId="doc-1"
        documentName="apuntes.pdf"
        onDocumentIdChange={vi.fn()}
        subjectId=""
        onSubjectIdChange={vi.fn()}
        periodId=""
        onPeriodIdChange={vi.fn()}
        subjects={[]}
        periods={[]}
        purpose={DocumentPurpose.STUDY}
        onPurposeChange={vi.fn()}
        imports={[]}
        isCreatingImport={false}
        refreshingImportId={null}
        importError={null}
        onCreateImport={vi.fn().mockResolvedValue(true)}
        onRefreshImport={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(screen.getByText(CONVERSATION_COPY.IMPORT_OPTIONS_EMPTY)).toBeTruthy();
  });

  it('should show error state and invoke retry callback when options fail to load', () => {
    const onRetryOptions = vi.fn();

    render(
      <NotesImportPanel
        documentId="doc-1"
        documentName="apuntes.pdf"
        onDocumentIdChange={vi.fn()}
        subjectId=""
        onSubjectIdChange={vi.fn()}
        periodId=""
        onPeriodIdChange={vi.fn()}
        subjects={[]}
        periods={[]}
        optionsError={CONVERSATION_COPY.IMPORT_OPTIONS_ERROR}
        onRetryOptions={onRetryOptions}
        purpose={DocumentPurpose.STUDY}
        onPurposeChange={vi.fn()}
        imports={[]}
        isCreatingImport={false}
        refreshingImportId={null}
        importError={null}
        onCreateImport={vi.fn().mockResolvedValue(true)}
        onRefreshImport={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(screen.getByText(CONVERSATION_COPY.IMPORT_OPTIONS_ERROR)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));
    expect(onRetryOptions).toHaveBeenCalledTimes(1);
  });

  it('should submit selected values and keep import status refresh working', async () => {
    const onCreateImport = vi.fn().mockResolvedValue(true);
    const onRefreshImport = vi.fn().mockResolvedValue(true);
    const onDocumentIdChange = vi.fn();
    const onDocumentNameChange = vi.fn();

    render(
      <NotesImportPanel
        documentId="doc-1"
        documentName="apuntes.pdf"
        onDocumentIdChange={onDocumentIdChange}
        onDocumentNameChange={onDocumentNameChange}
        subjectId="INF-202"
        onSubjectIdChange={vi.fn()}
        periodId="2026-1"
        onPeriodIdChange={vi.fn()}
        subjects={SUBJECTS}
        periods={PERIODS}
        purpose={DocumentPurpose.ACADEMIC_NOTES}
        onPurposeChange={vi.fn()}
        imports={[SAMPLE_IMPORT]}
        isCreatingImport={false}
        refreshingImportId={null}
        importError={null}
        onCreateImport={onCreateImport}
        onRefreshImport={onRefreshImport}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.IMPORT_BUTTON }));

    await waitFor(() => {
      expect(onCreateImport).toHaveBeenCalledWith({
        documentId: 'doc-1',
        subjectId: 'INF-202',
        periodId: '2026-1',
        purpose: DocumentPurpose.ACADEMIC_NOTES,
      });
    });
    expect(onDocumentIdChange).toHaveBeenCalledWith('');
    expect(onDocumentNameChange).toHaveBeenCalledWith('');

    expect(screen.getByText(CONVERSATION_COPY.IMPORT_STATUS_PROCESSING)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON }));
    expect(onRefreshImport).toHaveBeenCalledWith('imp-1');
  });
});
