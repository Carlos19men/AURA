import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatApiError, ChatApiErrorKind } from '../api/chat-api-client';
import { ClassModality, type ScheduleDraft } from '../api/chat-api.types';
import { ScheduleImportPanel } from '../components/ScheduleImportPanel';
import { SCHEDULE_ERROR_MESSAGES } from '../utils/schedule-draft';

const mocks = vi.hoisted(() => ({
  getNotesImportOptions: vi.fn(),
  getLatestScheduleImport: vi.fn(),
  getScheduleOperationStatus: vi.fn(),
  getScheduleImportDraft: vi.fn(),
  confirmScheduleImport: vi.fn(),
  startScheduleImport: vi.fn(),
  uploadDocument: vi.fn(),
}));

vi.mock('../api/chat-api-client', async () => {
  const actual = await vi.importActual<typeof import('../api/chat-api-client')>(
    '../api/chat-api-client',
  );
  return {
    ...actual,
    ...mocks,
  };
});

const BASE_CLASSES = [
  {
    subjectId: null,
    courseOfferingId: 'SEC-A',
    title: 'Cálculo I',
    dayOfWeek: 1,
    startLocalTime: '08:00',
    endLocalTime: '10:00',
    timeZone: 'America/Caracas',
    startsOn: '2026-01-12',
    endsOn: '2026-06-30',
    room: 'A-101',
    teacher: 'Prof. Pérez',
    modality: ClassModality.IN_PERSON,
  },
  {
    subjectId: 'PROG-101',
    courseOfferingId: 'SEC-B',
    title: 'Programación I',
    dayOfWeek: 3,
    startLocalTime: '10:00',
    endLocalTime: '12:00',
    timeZone: 'America/Caracas',
    startsOn: '2026-01-12',
    endsOn: '2026-06-30',
    room: 'Lab 2',
    teacher: 'Prof. Gómez',
    modality: ClassModality.IN_PERSON,
  },
  {
    subjectId: 'FIS-101',
    courseOfferingId: 'SEC-C',
    title: 'Física I',
    dayOfWeek: 5,
    startLocalTime: '14:00',
    endLocalTime: '16:00',
    timeZone: 'America/Caracas',
    startsOn: '2026-01-12',
    endsOn: '2026-06-30',
    room: 'B-202',
    teacher: 'Prof. Ruiz',
    modality: ClassModality.HYBRID,
  },
];

const DRAFT_WITH_ISSUE: ScheduleDraft = {
  importId: 'op-juan-1',
  version: 1,
  periodId: 'period-2026-1',
  documentId: 'doc-juan-1',
  classes: BASE_CLASSES,
  issues: [{ path: 'classes[0].subjectId', message: 'Falta código de materia' }],
};

describe('ScheduleImportPanel (CHAT-16)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getNotesImportOptions.mockResolvedValue({
      periods: [{ id: 'period-2026-1', label: '2026-1' }],
      subjects: [],
    });
    mocks.getLatestScheduleImport.mockResolvedValue({
      operationId: 'op-juan-1',
      documentId: 'doc-juan-1',
      documentName: 'Juan_Perez_horario_2026_1.pdf',
      status: 'needs_input',
      statusUrl: '/api/v1/syncacademia/operaciones/op-juan-1',
      errorCode: null,
      errorMessage: null,
      createdAt: '2027-01-02T16:00:00.000Z',
      updatedAt: '2027-01-02T16:00:00.000Z',
    });
    mocks.getScheduleImportDraft.mockResolvedValue({
      data: DRAFT_WITH_ISSUE,
      meta: {
        requestId: 'r1',
        generatedAt: '2027-01-02T16:00:00.000Z',
        completeness: 'partial',
        warnings: [],
        missingFields: ['subjectId'],
      },
    });
  });

  it('recovers the import on reload, shows 3 classes, flags missing fields, does not auto-confirm on edit, and confirms with version', async () => {
    mocks.confirmScheduleImport.mockResolvedValue({
      data: {
        loadId: 'load-1',
        periodId: 'period-2026-1',
        version: 2,
        confirmedAt: '2027-01-02T16:20:00.000Z',
      },
      meta: {
        requestId: 'r2',
        generatedAt: '2027-01-02T16:20:00.000Z',
        completeness: 'complete',
        warnings: [],
        missingFields: [],
      },
    });

    render(<ScheduleImportPanel />);

    // Recovers latest import and shows 3 classes without typing any ID
    await waitFor(() => {
      expect(screen.getByText(/Revisión de clases extraídas \(3\)/i)).toBeTruthy();
    });
    expect(mocks.getLatestScheduleImport).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText(/Falta código de materia/i).length).toBeGreaterThanOrEqual(1);

    // Missing mandatory subjectId blocks confirmation
    const confirmButton = screen.getByRole('button', { name: /Confirmar horario/i });
    expect((confirmButton as HTMLButtonElement).disabled).toBe(true);

    // Editing a field fixes validation without auto-confirming
    const subjectInputs = screen.getAllByLabelText(/Código de materia \*/i);
    fireEvent.change(subjectInputs[0], { target: { value: 'CALC-101' } });
    expect(mocks.confirmScheduleImport).not.toHaveBeenCalled();
    expect((confirmButton as HTMLButtonElement).disabled).toBe(false);

    // Explicit confirm displays confirmed state and version
    fireEvent.click(confirmButton);
    await waitFor(() => {
      expect(screen.getByText(/Horario confirmado/i)).toBeTruthy();
    });
    expect(screen.getByText(/v2/i)).toBeTruthy();
    expect(mocks.confirmScheduleImport).toHaveBeenCalledTimes(1);
  });

  it('shows distinct messages for 409 conflict, 401 session expired, and 503 G1 down', async () => {
    mocks.getScheduleImportDraft.mockRejectedValueOnce(
      new ChatApiError({ kind: ChatApiErrorKind.SERVER, message: 'Conflict', status: 409 }),
    );
    const { unmount } = render(<ScheduleImportPanel />);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(
        SCHEDULE_ERROR_MESSAGES.VERSION_CONFLICT,
      );
    });
    unmount();

    const onSessionExpired = vi.fn();
    mocks.getScheduleImportDraft.mockRejectedValueOnce(
      new ChatApiError({ kind: ChatApiErrorKind.UNAUTHORIZED, message: 'Expired', status: 401 }),
    );
    const second = render(<ScheduleImportPanel onSessionExpired={onSessionExpired} />);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(
        SCHEDULE_ERROR_MESSAGES.SESSION_EXPIRED,
      );
    });
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    second.unmount();

    mocks.getScheduleImportDraft.mockRejectedValueOnce(
      new ChatApiError({ kind: ChatApiErrorKind.SERVER, message: 'Down', status: 503 }),
    );
    render(<ScheduleImportPanel />);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(
        SCHEDULE_ERROR_MESSAGES.G1_UNAVAILABLE,
      );
    });
  });
});
