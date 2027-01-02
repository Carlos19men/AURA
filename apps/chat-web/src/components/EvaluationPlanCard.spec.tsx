import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EvaluationPlanIssueCode } from '../api/chat-api.types';
import type { EvaluationPlan } from '../api/chat-api.types';
import { EVALUATION_PLAN_COPY } from '../constants/copy';
import { EvaluationPlanCard } from './EvaluationPlanCard';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function buildPlan(overrides: Partial<EvaluationPlan> = {}): EvaluationPlan {
  return {
    planId: 'plan-1',
    documentId: 'doc-1',
    courseName: 'Computación en la Nube',
    confirmedAt: new Date().toISOString(),
    evaluations: [
      {
        evaluationId: 'eval-1',
        title: 'Parcial 1',
        date: '2026-10-15',
        time: '14:00',
        weight: 30,
      },
    ],
    ...overrides,
  };
}

function uploadSamplePdf(): void {
  const input = screen.getByLabelText(EVALUATION_PLAN_COPY.FILE_LABEL) as HTMLInputElement;
  const file = new File(['%PDF-1.4 sample'], 'plan.pdf', { type: 'application/pdf' });
  fireEvent.change(input, { target: { files: [file] } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('EvaluationPlanCard', () => {
  it('should render empty confirmed plans state when user has no plans', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ data: { items: [] }, meta: {} })),
    );

    render(<EvaluationPlanCard onSessionExpired={vi.fn()} onChanged={vi.fn()} />);

    expect(await screen.findByText(EVALUATION_PLAN_COPY.CONFIRMED_EMPTY)).toBeTruthy();
  });

  it('should upload PDF, extract evaluations, and show Spanish issue messages', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/evaluation-plans') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ data: { items: [] }, meta: {} });
      }
      if (url.endsWith('/documents') && init?.method === 'POST') {
        return jsonResponse({
          documentId: 'doc-1',
          fileName: 'plan.pdf',
          mediaType: 'application/pdf',
          extension: 'pdf',
          sizeBytes: 120,
          checksumSha256: 'abc',
          purpose: 'study',
          createdAt: new Date().toISOString(),
          expiresAt: new Date().toISOString(),
        });
      }
      if (url.endsWith('/evaluation-plans/extract') && init?.method === 'POST') {
        return jsonResponse({
          data: {
            documentId: 'doc-1',
            courseName: 'Arquitectura',
            evaluations: [
              {
                title: 'Taller 1',
                date: null,
                time: null,
                weight: 20,
                issues: [EvaluationPlanIssueCode.MISSING_DATE],
              },
            ],
            issues: [EvaluationPlanIssueCode.WEIGHT_TOTAL_NOT_100],
          },
          meta: {},
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', mockFetch);

    render(<EvaluationPlanCard onSessionExpired={vi.fn()} onChanged={vi.fn()} />);

    uploadSamplePdf();
    fireEvent.click(screen.getByRole('button', { name: EVALUATION_PLAN_COPY.EXTRACT_BUTTON }));

    expect(await screen.findByText(EVALUATION_PLAN_COPY.ISSUE_MISSING_DATE)).toBeTruthy();
    expect(screen.getByText(EVALUATION_PLAN_COPY.ISSUE_WEIGHT_TOTAL_NOT_100)).toBeTruthy();
    const confirmButton = screen.getByRole('button', {
      name: EVALUATION_PLAN_COPY.CONFIRM_BUTTON,
    }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(true);
  });

  it('should enable confirm after completing missing date and call onChanged when confirmed', async () => {
    const onChanged = vi.fn();
    const savedPlan = buildPlan();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/evaluation-plans') && (!init?.method || init.method === 'GET')) {
          return jsonResponse({ data: { items: [] }, meta: {} });
        }
        if (url.endsWith('/documents') && init?.method === 'POST') {
          return jsonResponse({
            documentId: 'doc-1',
            fileName: 'plan.pdf',
            mediaType: 'application/pdf',
            extension: 'pdf',
            sizeBytes: 120,
            checksumSha256: 'abc',
            purpose: 'study',
            createdAt: new Date().toISOString(),
            expiresAt: new Date().toISOString(),
          });
        }
        if (url.endsWith('/evaluation-plans/extract') && init?.method === 'POST') {
          return jsonResponse({
            data: {
              documentId: 'doc-1',
              courseName: 'Computación en la Nube',
              evaluations: [
                {
                  title: 'Parcial 1',
                  date: null,
                  time: '14:00',
                  weight: 30,
                  issues: [EvaluationPlanIssueCode.MISSING_DATE],
                },
              ],
              issues: [],
            },
            meta: {},
          });
        }
        if (url.endsWith('/evaluation-plans') && init?.method === 'POST') {
          return jsonResponse({ data: savedPlan, meta: {} });
        }
        return jsonResponse({}, 404);
      }),
    );

    render(<EvaluationPlanCard onSessionExpired={vi.fn()} onChanged={onChanged} />);

    uploadSamplePdf();
    fireEvent.click(screen.getByRole('button', { name: EVALUATION_PLAN_COPY.EXTRACT_BUTTON }));

    const dateInput = (await screen.findByLabelText(
      EVALUATION_PLAN_COPY.COLUMN_DATE,
    )) as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: '2026-10-15' } });

    const confirmButton = screen.getByRole('button', {
      name: EVALUATION_PLAN_COPY.CONFIRM_BUTTON,
    }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(false);

    fireEvent.click(confirmButton);
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Computación en la Nube')).toBeTruthy();
  });

  it('should require confirmation before deleting a plan and refresh agenda on confirm', async () => {
    const onChanged = vi.fn();
    let deleteCalled = false;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/evaluation-plans') && (!init?.method || init.method === 'GET')) {
          return jsonResponse({ data: { items: [buildPlan()] }, meta: {} });
        }
        if (url.endsWith('/evaluation-plans/plan-1') && init?.method === 'DELETE') {
          deleteCalled = true;
          return jsonResponse({ data: { planId: 'plan-1', deleted: true }, meta: {} });
        }
        return jsonResponse({}, 404);
      }),
    );

    render(<EvaluationPlanCard onSessionExpired={vi.fn()} onChanged={onChanged} />);

    fireEvent.click(
      await screen.findByRole('button', { name: EVALUATION_PLAN_COPY.DELETE_BUTTON }),
    );
    expect(deleteCalled).toBe(false);
    expect(screen.getByRole('alertdialog')).toBeTruthy();

    fireEvent.click(
      screen.getByRole('button', { name: EVALUATION_PLAN_COPY.DELETE_CONFIRM_BUTTON }),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(deleteCalled).toBe(true);
  });
});
