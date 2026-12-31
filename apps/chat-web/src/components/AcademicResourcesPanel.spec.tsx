import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryAcademicResources } from '../api/chat-api-client';
import {
  AcademicResourceKind,
  ResourceValidationScope,
} from '../api/chat-api.types';
import type { ResourceQueryResponse } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import { AcademicResourcesPanel } from './AcademicResourcesPanel';

vi.mock('../api/chat-api-client', () => ({
  queryAcademicResources: vi.fn(),
  ChatApiError: class ChatApiError extends Error {
    kind = 'network';
    status = 500;
    code = '';
  },
  ChatApiErrorKind: {
    UNAUTHORIZED: 'unauthorized',
    VALIDATION: 'validation',
    NETWORK: 'network',
  },
}));

const mockedQueryAcademicResources = vi.mocked(queryAcademicResources);

const sampleResponseWithWarnings: ResourceQueryResponse = {
  data: {
    items: [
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
          reviewedAt: '2026-11-25T14:00:00.000Z',
          validFrom: '2025-01-01',
          validUntil: '2026-12-25',
          validationScope: ResourceValidationScope.PROJECT_REVIEW,
        },
      },
    ],
    page: { nextCursor: null },
  },
  meta: {
    requestId: 'req-1',
    generatedAt: '2026-12-26T14:00:00.000Z',
    completeness: 'partial',
    warnings: [
      'EXPIRED_REFERENCE: La referencia del recurso está vencida y sus franjas no se muestran como disponibilidad actual.',
      'STALE_REVIEW: La última revisión del recurso supera los 30 días y requiere actualización pendiente.',
    ],
    missingFields: [],
  },
};

describe('AcademicResourcesPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('should render expired and stale review warnings in plain Spanish without technical prefixes', async () => {
    mockedQueryAcademicResources.mockResolvedValueOnce(sampleResponseWithWarnings);

    render(<AcademicResourcesPanel onSessionExpired={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON }));

    await waitFor(() => {
      expect(screen.getByText(CONVERSATION_COPY.RESOURCES_WARNING_EXPIRED_REFERENCE)).toBeTruthy();
    });

    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_WARNING_STALE_REVIEW)).toBeTruthy();
    expect(screen.queryByText(/EXPIRED_REFERENCE/)).toBeNull();
    expect(screen.queryByText(/STALE_REVIEW/)).toBeNull();
  });
});
