import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocumentPurpose, NotesImportStatus } from '../api/chat-api.types';
import type { ImportReference } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import {
  getImportFailureReason,
  IMPORT_STATUS_POLL_INTERVAL_MS,
  NotesImportPanel,
} from './NotesImportPanel';
import type { NotesImportPanelProps } from './NotesImportPanel';

const TIMESTAMP = '2026-12-30T12:00:00.000Z';
const TECHNICAL_ENGLISH_ERROR = 'Technical upstream failure message from Grupo 1.';

function buildImport(overrides: Partial<ImportReference> = {}): ImportReference {
  return {
    importId: '8a1c3f40-51a4-4f6a-8c3e-6b4e93db1001',
    documentId: '550e8400-e29b-41d4-a716-446655440001',
    documentName: 'apuntes-calculo.pdf',
    operationId: 'op-syncnotes-1',
    statusUrl: '/api/v1/syncnotes/operations/op-syncnotes-1',
    materialId: null,
    status: NotesImportStatus.QUEUED,
    errorCode: null,
    errorMessage: null,
    expiresAt: '2027-01-05T17:00:00.000Z',
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    ...overrides,
  };
}

function renderPanel(
  imports: ImportReference[],
  overrides: Partial<NotesImportPanelProps> = {},
) {
  const props: NotesImportPanelProps = {
    documentId: '',
    onDocumentIdChange: vi.fn(),
    subjectId: '',
    onSubjectIdChange: vi.fn(),
    periodId: '',
    onPeriodIdChange: vi.fn(),
    subjects: [],
    periods: [],
    purpose: DocumentPurpose.STUDY,
    onPurposeChange: vi.fn(),
    imports,
    isCreatingImport: false,
    refreshingImportId: null,
    importError: null,
    onCreateImport: vi.fn(() => Promise.resolve(true)),
    onRefreshImport: vi.fn(() => Promise.resolve(true)),
    ...overrides,
  };

  return render(<NotesImportPanel {...props} />);
}

const KNOWN_FAILURE_CASES: ReadonlyArray<readonly [string, string]> = [
  ['PDF_CORRUPT', CONVERSATION_COPY.IMPORT_FAILURE_CORRUPTED],
  ['XLSX_CORRUPT', CONVERSATION_COPY.IMPORT_FAILURE_CORRUPTED],
  ['CORRUPTED_DOCUMENT', CONVERSATION_COPY.IMPORT_FAILURE_CORRUPTED],
  ['PDF_ENCRYPTED', CONVERSATION_COPY.IMPORT_FAILURE_PROTECTED],
  ['XLSX_ENCRYPTED', CONVERSATION_COPY.IMPORT_FAILURE_PROTECTED],
  ['DOCUMENT_PROTECTED', CONVERSATION_COPY.IMPORT_FAILURE_PROTECTED],
  ['PDF_OCR_REQUIRED', CONVERSATION_COPY.IMPORT_FAILURE_OCR_REQUIRED],
  ['PDF_NO_TEXT_CONTENT', CONVERSATION_COPY.IMPORT_FAILURE_NO_CONTENT],
  ['PDF_INSUFFICIENT_CONTENT', CONVERSATION_COPY.IMPORT_FAILURE_NO_CONTENT],
  ['XLSX_NO_CONTENT', CONVERSATION_COPY.IMPORT_FAILURE_NO_CONTENT],
  ['NORMALIZATION_INSUFFICIENT_CONTENT', CONVERSATION_COPY.IMPORT_FAILURE_NO_CONTENT],
  ['NORMALIZATION_NO_BLOCKS', CONVERSATION_COPY.IMPORT_FAILURE_NO_CONTENT],
  ['PDF_PAGE_LIMIT_EXCEEDED', CONVERSATION_COPY.IMPORT_FAILURE_LIMIT_EXCEEDED],
  ['XLSX_SHEET_LIMIT_EXCEEDED', CONVERSATION_COPY.IMPORT_FAILURE_LIMIT_EXCEEDED],
  ['XLSX_LEGACY_XLS_NOT_SUPPORTED', CONVERSATION_COPY.IMPORT_FAILURE_UNSUPPORTED_FORMAT],
  ['LEGACY_XLS_NOT_SUPPORTED', CONVERSATION_COPY.IMPORT_FAILURE_UNSUPPORTED_FORMAT],
  ['XLSX_MACROS_NOT_ALLOWED', CONVERSATION_COPY.IMPORT_FAILURE_UNSUPPORTED_FORMAT],
  ['MACROS_NOT_ALLOWED', CONVERSATION_COPY.IMPORT_FAILURE_UNSUPPORTED_FORMAT],
  ['NORMALIZATION_UNSUPPORTED_SOURCE', CONVERSATION_COPY.IMPORT_FAILURE_UNSUPPORTED_FORMAT],
  ['PDF_DOCUMENT_UNAVAILABLE', CONVERSATION_COPY.IMPORT_FAILURE_DOCUMENT_UNAVAILABLE],
  ['XLSX_DOCUMENT_UNAVAILABLE', CONVERSATION_COPY.IMPORT_FAILURE_DOCUMENT_UNAVAILABLE],
  ['PROCESSING_DEADLINE_EXCEEDED', CONVERSATION_COPY.IMPORT_FAILURE_TIMEOUT],
  ['IMPORT_INTERRUPTED_BY_RESTART', CONVERSATION_COPY.IMPORT_FAILURE_INTERRUPTED],
  ['PDF_EXTRACTION_FAILED', CONVERSATION_COPY.IMPORT_FAILURE_GENERIC],
  ['XLSX_EXTRACTION_FAILED', CONVERSATION_COPY.IMPORT_FAILURE_GENERIC],
  ['NORMALIZATION_FAILED', CONVERSATION_COPY.IMPORT_FAILURE_GENERIC],
  ['NORMALIZATION_SOURCE_FAILED', CONVERSATION_COPY.IMPORT_FAILURE_GENERIC],
  ['IMPORT_PROCESSING_FAILED', CONVERSATION_COPY.IMPORT_FAILURE_GENERIC],
];

describe('NotesImportPanel', () => {
  afterEach(() => {
    cleanup();
  });

  it('distinguishes all four import statuses by visible Spanish label and CSS class', () => {
    const items: ImportReference[] = [
      buildImport({
        importId: 'imp-queued',
        operationId: 'op-queued',
        documentName: 'uno.pdf',
        status: NotesImportStatus.QUEUED,
      }),
      buildImport({
        importId: 'imp-processing',
        operationId: 'op-processing',
        documentName: 'dos.pdf',
        status: NotesImportStatus.PROCESSING,
      }),
      buildImport({
        importId: 'imp-succeeded',
        operationId: 'op-succeeded',
        documentName: 'tres.pdf',
        materialId: 'mat-3',
        status: NotesImportStatus.SUCCEEDED,
      }),
      buildImport({
        importId: 'imp-failed',
        operationId: 'op-failed',
        documentName: 'cuatro.pdf',
        status: NotesImportStatus.FAILED,
        errorCode: 'PDF_CORRUPT',
      }),
    ];

    renderPanel(items);

    const list = screen.getByRole('list', { name: CONVERSATION_COPY.IMPORT_LIST_HEADING });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(4);

    const expected = [
      { label: CONVERSATION_COPY.IMPORT_STATUS_QUEUED, className: 'import-status-queued' },
      { label: CONVERSATION_COPY.IMPORT_STATUS_PROCESSING, className: 'import-status-processing' },
      { label: CONVERSATION_COPY.IMPORT_STATUS_SUCCEEDED, className: 'import-status-succeeded' },
      { label: CONVERSATION_COPY.IMPORT_STATUS_FAILED, className: 'import-status-failed' },
    ];

    const seenLabels = new Set<string>();
    const seenClasses = new Set<string>();

    expected.forEach((spec, index) => {
      const badge = rows[index].querySelector('.import-status-badge');
      expect(badge).not.toBeNull();
      expect(badge?.textContent).toBe(spec.label);
      expect(badge?.classList.contains(spec.className)).toBe(true);
      seenLabels.add(spec.label);
      seenClasses.add(spec.className);
    });

    expect(seenLabels.size).toBe(4);
    expect(seenClasses.size).toBe(4);
  });

  it.each(KNOWN_FAILURE_CASES)(
    'translates known failure code %s into clear Spanish and hides the English technical message',
    (errorCode, expectedReason) => {
      const failedImport = buildImport({
        status: NotesImportStatus.FAILED,
        errorCode,
        errorMessage: TECHNICAL_ENGLISH_ERROR,
      });

      const { container } = renderPanel([failedImport]);

      const detail = container.querySelector('.import-error-detail');
      expect(detail).not.toBeNull();
      expect(detail?.textContent).toBe(
        `${CONVERSATION_COPY.IMPORT_ERROR_DETAIL_LABEL}: ${expectedReason}`,
      );
      expect(screen.queryByText(TECHNICAL_ENGLISH_ERROR)).toBeNull();
      expect(detail?.textContent).not.toContain(TECHNICAL_ENGLISH_ERROR);
    },
  );

  it('keeps errorMessage as plain text for an unknown failure code', () => {
    const unknownWithMessage = buildImport({
      status: NotesImportStatus.FAILED,
      errorCode: 'UNKNOWN_UPSTREAM_CODE',
      errorMessage: '<b>Detalle no catalogado</b> del servicio.',
    });

    const { container } = renderPanel([unknownWithMessage]);

    const detail = container.querySelector('.import-error-detail');
    expect(detail).not.toBeNull();
    expect(detail?.textContent).toBe(
      `${CONVERSATION_COPY.IMPORT_ERROR_DETAIL_LABEL}: <b>Detalle no catalogado</b> del servicio.`,
    );
    expect(detail?.querySelector('b')).toBeNull();
  });

  it('falls back to generic Spanish failure copy when code is unknown or absent and errorMessage is empty', () => {
    const items: ImportReference[] = [
      buildImport({
        importId: 'imp-unknown-null',
        operationId: 'op-unknown-null',
        status: NotesImportStatus.FAILED,
        errorCode: 'UNKNOWN_UPSTREAM_CODE',
        errorMessage: null,
      }),
      buildImport({
        importId: 'imp-null-both',
        operationId: 'op-null-both',
        status: NotesImportStatus.FAILED,
        errorCode: null,
        errorMessage: '   ',
      }),
      buildImport({
        importId: 'imp-proto-key',
        operationId: 'op-proto-key',
        status: NotesImportStatus.FAILED,
        errorCode: 'toString',
        errorMessage: null,
      }),
    ];

    const { container } = renderPanel(items);
    const details = container.querySelectorAll('.import-error-detail');
    expect(details).toHaveLength(3);

    for (const detail of details) {
      expect(detail.textContent).toBe(
        `${CONVERSATION_COPY.IMPORT_ERROR_DETAIL_LABEL}: ${CONVERSATION_COPY.IMPORT_FAILURE_GENERIC}`,
      );
    }
  });

  it.each([
    NotesImportStatus.QUEUED,
    NotesImportStatus.PROCESSING,
    NotesImportStatus.SUCCEEDED,
  ])('does not display a failure reason when import status is %s', (status) => {
    const nonFailed = buildImport({
      status,
      errorCode: 'PDF_CORRUPT',
      errorMessage: TECHNICAL_ENGLISH_ERROR,
    });

    expect(getImportFailureReason(nonFailed)).toBeNull();

    const { container } = renderPanel([nonFailed]);
    expect(container.querySelector('.import-error-detail')).toBeNull();
    expect(screen.queryByText(CONVERSATION_COPY.IMPORT_FAILURE_CORRUPTED)).toBeNull();
    expect(screen.queryByText(TECHNICAL_ENGLISH_ERROR)).toBeNull();
  });

  it('should hide raw operation and material IDs from the import status list', () => {
    const item = buildImport({
      operationId: 'op-secret-uuid-1234',
      materialId: 'mat-secret-uuid-5678',
      status: NotesImportStatus.SUCCEEDED,
    });

    renderPanel([item]);

    expect(screen.queryByText('op-secret-uuid-1234')).toBeNull();
    expect(screen.queryByText('mat-secret-uuid-5678')).toBeNull();
    expect(screen.queryByText(CONVERSATION_COPY.IMPORT_OPERATION_LABEL)).toBeNull();
    expect(screen.queryByText(CONVERSATION_COPY.IMPORT_MATERIAL_LABEL)).toBeNull();
    expect(
      screen.getByRole('button', { name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON }),
    ).not.toBeNull();
  });

  it('should poll pending imports automatically and stop when none remain', async () => {
    vi.useFakeTimers();
    try {
      const onRefreshImport = vi.fn(() => Promise.resolve(true));
      const queued = buildImport({
        importId: 'imp-1',
        status: NotesImportStatus.QUEUED,
      });
      const succeeded = buildImport({
        importId: 'imp-1',
        status: NotesImportStatus.SUCCEEDED,
      });

      const { rerender } = renderPanel([queued], { onRefreshImport });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(IMPORT_STATUS_POLL_INTERVAL_MS);
      });
      expect(onRefreshImport).toHaveBeenCalledTimes(1);
      expect(onRefreshImport).toHaveBeenCalledWith('imp-1');

      rerender(
        <NotesImportPanel
          documentId=""
          onDocumentIdChange={vi.fn()}
          subjectId=""
          onSubjectIdChange={vi.fn()}
          periodId=""
          onPeriodIdChange={vi.fn()}
          subjects={[]}
          periods={[]}
          purpose={DocumentPurpose.STUDY}
          onPurposeChange={vi.fn()}
          imports={[succeeded]}
          isCreatingImport={false}
          refreshingImportId={null}
          importError={null}
          onCreateImport={vi.fn(() => Promise.resolve(true))}
          onRefreshImport={onRefreshImport}
        />,
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(IMPORT_STATUS_POLL_INTERVAL_MS * 2);
      });
      expect(onRefreshImport).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should not overlap polling requests when a refresh is still in flight', async () => {
    vi.useFakeTimers();
    try {
      let resolveRefresh: (value: boolean) => void = () => {};
      const onRefreshImport = vi.fn(
        () =>
          new Promise<boolean>((resolve) => {
            resolveRefresh = resolve;
          }),
      );
      const processing = buildImport({
        importId: 'imp-processing',
        status: NotesImportStatus.PROCESSING,
      });

      renderPanel([processing], { onRefreshImport });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(IMPORT_STATUS_POLL_INTERVAL_MS);
      });
      expect(onRefreshImport).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(IMPORT_STATUS_POLL_INTERVAL_MS * 2);
      });
      expect(onRefreshImport).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveRefresh(true);
        await Promise.resolve();
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(IMPORT_STATUS_POLL_INTERVAL_MS);
      });
      expect(onRefreshImport).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should stop polling when the panel unmounts', async () => {
    vi.useFakeTimers();
    try {
      const onRefreshImport = vi.fn(() => Promise.resolve(true));
      const queued = buildImport({
        importId: 'imp-unmount',
        status: NotesImportStatus.QUEUED,
      });

      const { unmount } = renderPanel([queued], { onRefreshImport });
      unmount();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(IMPORT_STATUS_POLL_INTERVAL_MS * 2);
      });
      expect(onRefreshImport).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
