import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../api/chat-api-client';
import { ChatApiError, ChatApiErrorKind } from '../api/chat-api-client';
import { AcademicResourceKind, ResourceValidationScope } from '../api/chat-api.types';
import type { ResourceItem } from '../api/chat-api.types';
import { ADMIN_FORM_COPY } from '../constants/copy';
import { AdminAcademicDateForm } from './AdminAcademicForms';
import { AdminResourcesSection } from './AdminResourcesSection';

const LABORATORY: ResourceItem = {
  resourceId: 'lab-1',
  kind: AcademicResourceKind.LABORATORY,
  name: 'Laboratorio 1',
  campus: 'Guayana',
  location: 'Módulo 3',
  capacity: 30,
  capabilities: ['equipos_linux'],
  weeklyWindows: [
    { dayOfWeek: 1, startLocalTime: '08:00', endLocalTime: '12:00', timeZone: 'America/Caracas' },
  ],
  conditions: ['Carnet vigente'],
  requiresOnSiteConfirmation: true,
  knownExceptions: [],
  source: {
    sourceId: 'source-1',
    title: 'Horario oficial',
    documentId: null,
    version: 4,
    reviewedAt: '2026-10-01T12:00:00.000Z',
    validFrom: '2026-10-01',
    validUntil: null,
    validationScope: ResourceValidationScope.PROJECT_REVIEW,
  },
};

describe('AdminResourcesSection', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(client, 'queryAcademicResources').mockResolvedValue({
      data: { items: [LABORATORY], page: { nextCursor: null, hasMore: false } },
    } as unknown as Awaited<ReturnType<typeof client.queryAcademicResources>>);
  });

  it('should send the listed version and keep the untouched fields when a resource is edited', async () => {
    const save = vi.spyOn(client, 'saveAcademicReference').mockResolvedValue({});
    render(<AdminResourcesSection />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar Laboratorio 1' }));
    fireEvent.change(screen.getByLabelText(ADMIN_FORM_COPY.CAPACITY), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: ADMIN_FORM_COPY.SAVE }));

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]).toMatchObject([
      'lab-1',
      {
        expectedVersion: 4,
        kind: 'resource',
        record: {
          capacity: 25,
          capabilities: ['equipos_linux'],
          weeklyWindows: LABORATORY.weeklyWindows,
          conditions: ['Carnet vigente'],
          source: { title: 'Horario oficial', validFrom: '2026-10-01', validUntil: null },
        },
      },
    ]);
    expect(await screen.findByRole('button', { name: 'Editar Laboratorio 1' })).toBeTruthy();
  });

  it('should keep the form open and explain it when someone else changed the resource', async () => {
    vi.spyOn(client, 'saveAcademicReference').mockRejectedValue(
      new ChatApiError({ kind: ChatApiErrorKind.SERVER, status: 409, message: 'conflict' }),
    );
    render(<AdminResourcesSection />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar Laboratorio 1' }));
    fireEvent.click(screen.getByRole('button', { name: ADMIN_FORM_COPY.SAVE }));

    expect(await screen.findByText(ADMIN_FORM_COPY.ERROR_CONFLICT)).toBeTruthy();
  });

  it('should send Caracas time as UTC when an academic date is added', async () => {
    const save = vi.spyOn(client, 'saveAcademicReference').mockResolvedValue({});
    render(<AdminAcademicDateForm />);

    const values: [string, string][] = [
      [ADMIN_FORM_COPY.DATE_TITLE, 'Carnaval'],
      [ADMIN_FORM_COPY.CAMPUS, 'Guayana'],
      [ADMIN_FORM_COPY.DATE_START, '2027-02-08T00:00'],
      [ADMIN_FORM_COPY.DATE_END, '2027-02-09T23:59'],
      [ADMIN_FORM_COPY.SOURCE_TITLE, 'Calendario'],
      [ADMIN_FORM_COPY.VALID_FROM, '2027-01-01'],
    ];
    for (const [label, value] of values) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(screen.getByRole('button', { name: ADMIN_FORM_COPY.SAVE }));

    await screen.findByText(ADMIN_FORM_COPY.SAVED);
    expect(save.mock.calls[0]?.[1]).toMatchObject({
      expectedVersion: 0,
      kind: 'academic_date',
      record: {
        startAt: '2027-02-08T04:00:00.000Z',
        endAt: '2027-02-10T03:59:00.000Z',
        nonTeaching: true,
      },
    });
  });
});
