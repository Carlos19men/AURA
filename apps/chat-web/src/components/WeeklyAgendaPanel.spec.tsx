import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassModality, ResourceValidationScope } from '../api/chat-api.types';
import type { AgendaQueryResponse } from '../api/chat-api.types';
import { WeeklyAgendaPanel } from './WeeklyAgendaPanel';

const mockGetNotesImportOptions = vi.fn();
const mockQueryAgenda = vi.fn();

vi.mock('../api/chat-api-client', () => ({
  ChatApiError: class ChatApiError extends Error {
    kind: string;
    status: number;
    constructor(message: string, kind: string, status: number) {
      super(message);
      this.kind = kind;
      this.status = status;
    }
  },
  ChatApiErrorKind: {
    UNAUTHORIZED: 'unauthorized',
  },
  getNotesImportOptions: (...args: unknown[]) => mockGetNotesImportOptions(...args),
  queryAgenda: (...args: unknown[]) => mockQueryAgenda(...args),
}));

vi.mock('./CanvasConnectionCard', () => ({
  CanvasConnectionCard: () => null,
}));

vi.mock('./GoogleCalendarConnectionCard', () => ({
  GoogleCalendarConnectionCard: () => null,
}));

vi.mock('./EvaluationPlanCard', () => ({
  EvaluationPlanCard: () => null,
}));

const BASE_META: AgendaQueryResponse['meta'] = {
  requestId: 'req-1',
  generatedAt: '2026-12-30T12:00:00-04:00',
  completeness: 'complete',
  warnings: [],
  missingFields: [],
};

const BASE_SOURCE = {
  sourceId: 'src-1',
  title: 'Horario 2026-1',
  documentId: null,
  version: 1,
  reviewedAt: '2026-12-01T00:00:00Z',
  validFrom: '2026-09-01T00:00:00Z',
  validUntil: null,
  validationScope: ResourceValidationScope.PROJECT_REVIEW,
};

describe('WeeklyAgendaPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetNotesImportOptions.mockResolvedValue({
      periods: [{ id: 'period-2026-1', label: '2026-1' }],
      subjects: [],
    });
  });

  it('should display free windows line when student has classes that week', async () => {
    const response: AgendaQueryResponse = {
      data: {
        periodId: 'period-2026-1',
        classes: [
          {
            classId: 'cls-1',
            subjectId: 'sub-1',
            courseOfferingId: null,
            title: 'Cálculo I',
            startAt: '2026-12-28T09:00:00-04:00',
            endAt: '2026-12-28T13:00:00-04:00',
            room: 'A1',
            teacher: null,
            modality: ClassModality.IN_PERSON,
            source: BASE_SOURCE,
          },
        ],
        evaluations: [],
        academicDates: [],
        freeWindows: [
          { date: '2026-12-28', start: '07:00', end: '09:00' },
          { date: '2026-12-28', start: '13:00', end: '21:00' },
        ],
      },
      meta: BASE_META,
    };
    mockQueryAgenda.mockResolvedValue(response);

    render(<WeeklyAgendaPanel onSessionExpired={vi.fn()} />);

    expect(await screen.findByText('Libre: 07:00-09:00, 13:00-21:00')).toBeTruthy();
  });

  it('should hide free windows line when student has no classes that week', async () => {
    const response: AgendaQueryResponse = {
      data: {
        periodId: 'period-2026-1',
        classes: [],
        evaluations: [
          {
            evaluationId: 'eval-1',
            title: 'Parcial I',
            dueAt: '2026-12-28T10:00:00-04:00',
          },
        ],
        academicDates: [],
        freeWindows: [{ date: '2026-12-28', start: '07:00', end: '21:00' }],
      },
      meta: {
        ...BASE_META,
        completeness: 'partial',
        missingFields: ['classes'],
      },
    };
    mockQueryAgenda.mockResolvedValue(response);

    render(<WeeklyAgendaPanel onSessionExpired={vi.fn()} />);

    expect(await screen.findByText('Parcial I')).toBeTruthy();
    expect(screen.queryByText(/Libre:/)).toBeNull();
  });

  it('should display non-teaching day with title when day has no classes or deadlines', async () => {
    const response: AgendaQueryResponse = {
      data: {
        periodId: 'period-2026-1',
        classes: [],
        evaluations: [],
        academicDates: [
          {
            academicDateId: 'ad-1',
            title: 'Feriado institucional',
            startAt: '2026-12-29T00:00:00-04:00',
            endAt: '2026-12-29T23:59:59-04:00',
            campus: 'Guayana',
            nonTeaching: true,
          },
        ],
        freeWindows: [],
      },
      meta: BASE_META,
    };
    mockQueryAgenda.mockResolvedValue(response);

    render(<WeeklyAgendaPanel onSessionExpired={vi.fn()} />);

    expect(await screen.findByText('Sin clases: Feriado institucional')).toBeTruthy();
  });
});
