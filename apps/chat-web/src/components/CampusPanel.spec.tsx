import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryAcademicResources } from '../api/chat-api-client';
import {
  AcademicResourceKind,
  ResourceValidationScope,
} from '../api/chat-api.types';
import type { ResourceQueryResponse } from '../api/chat-api.types';
import { APP_COPY, CAMPUS_PANEL_COPY } from '../constants/copy';
import { CampusPanel } from './CampusPanel';

vi.mock('../api/chat-api-client', () => ({
  queryAcademicResources: vi.fn(),
}));

const mockedQueryAcademicResources = vi.mocked(queryAcademicResources);

const sampleResponse: ResourceQueryResponse = {
  data: {
    items: [
      {
        resourceId: 'res-lib-1',
        kind: AcademicResourceKind.LIBRARY,
        name: 'Biblioteca Central',
        campus: 'Guayana',
        location: 'Edificio A',
        capabilities: ['wifi'],
        weeklyWindows: [],
        conditions: [],
        requiresOnSiteConfirmation: true,
        knownExceptions: [],
        source: {
          sourceId: 'src-1',
          title: 'Guía de campus',
          documentId: null,
          version: 1,
          reviewedAt: '2026-01-01T00:00:00.000Z',
          validFrom: '2026-01-01T00:00:00.000Z',
          validUntil: null,
          validationScope: ResourceValidationScope.PROJECT_REVIEW,
        },
      },
      {
        resourceId: 'res-lab-1',
        kind: AcademicResourceKind.LABORATORY,
        name: 'Laboratorio de Redes',
        campus: 'Guayana',
        location: 'Piso 2',
        capabilities: ['pc_linux'],
        weeklyWindows: [],
        conditions: [],
        requiresOnSiteConfirmation: true,
        knownExceptions: [],
        source: {
          sourceId: 'src-2',
          title: 'Guía de laboratorios',
          documentId: null,
          version: 1,
          reviewedAt: '2026-01-01T00:00:00.000Z',
          validFrom: '2026-01-01T00:00:00.000Z',
          validUntil: null,
          validationScope: ResourceValidationScope.PROJECT_REVIEW,
        },
      },
    ],
    page: { nextCursor: null },
  },
  meta: {
    requestId: 'req-1',
    generatedAt: '2026-01-01T00:00:00.000Z',
    completeness: 'complete',
    warnings: [],
    missingFields: [],
  },
};

describe('CampusPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows loading state and then renders returned resources without a fake files section', async () => {
    mockedQueryAcademicResources.mockResolvedValueOnce(sampleResponse);

    render(<CampusPanel enabled />);

    expect(screen.getByRole('complementary', { name: CAMPUS_PANEL_COPY.TITLE })).toBeTruthy();
    expect(screen.getByText(CAMPUS_PANEL_COPY.LOADING)).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText('Biblioteca Central')).toBeTruthy();
    });

    expect(screen.getByText('Guayana · Edificio A')).toBeTruthy();
    expect(screen.getByText('Laboratorio de Redes')).toBeTruthy();
    expect(screen.getByText('Guayana · Piso 2')).toBeTruthy();
    expect(screen.queryByText(/Tus archivos/i)).toBeNull();
    expect(mockedQueryAcademicResources).toHaveBeenCalledWith({ limit: 4 });
  });

  it('renders an empty state when no resources are returned', async () => {
    mockedQueryAcademicResources.mockResolvedValueOnce({
      ...sampleResponse,
      data: { items: [], page: { nextCursor: null } },
    });

    render(<CampusPanel enabled />);

    await waitFor(() => {
      expect(screen.getByText(CAMPUS_PANEL_COPY.EMPTY)).toBeTruthy();
    });
  });

  it('renders an error state and retries when the user clicks retry', async () => {
    mockedQueryAcademicResources
      .mockRejectedValueOnce(new Error('Network failure'))
      .mockResolvedValueOnce(sampleResponse);

    render(<CampusPanel enabled />);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(CAMPUS_PANEL_COPY.ERROR);
    });

    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));

    await waitFor(() => {
      expect(screen.getByText('Biblioteca Central')).toBeTruthy();
    });
    expect(mockedQueryAcademicResources).toHaveBeenCalledTimes(2);
  });

  it('should render expired and stale review warnings in plain Spanish without technical prefixes', async () => {
    mockedQueryAcademicResources.mockResolvedValueOnce({
      ...sampleResponse,
      meta: {
        ...sampleResponse.meta,
        completeness: 'partial',
        warnings: [
          'EXPIRED_REFERENCE: La referencia del recurso está vencida y sus franjas no se muestran como disponibilidad actual.',
          'STALE_REVIEW: La última revisión del recurso supera los 30 días y requiere actualización pendiente.',
        ],
      },
    });

    render(<CampusPanel enabled />);

    await waitFor(() => {
      expect(screen.getByText(CAMPUS_PANEL_COPY.WARNING_EXPIRED_REFERENCE)).toBeTruthy();
    });

    expect(screen.getByText(CAMPUS_PANEL_COPY.WARNING_STALE_REVIEW)).toBeTruthy();
    expect(screen.queryByText(/EXPIRED_REFERENCE/)).toBeNull();
    expect(screen.queryByText(/STALE_REVIEW/)).toBeNull();
  });
});
