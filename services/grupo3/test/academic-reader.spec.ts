import { afterEach, expect, it, vi } from 'vitest';
import { academicReader, type AcademicGet } from '../src/chronostudy/academic-reader.js';

afterEach(() => vi.useRealTimers());
const range = { periodId: 'term 1', from: '2027-01-04T08:00:00-04:00', to: '2027-01-05T08:00:00-04:00' };

it('sends only the G1 path and permitted query fields to a scoped GET transport', async () => {
  const transport = vi.fn<AcademicGet>(async () => Response.json({ data: {} }));
  const reader = academicReader(transport);
  const input = { ...range, studentId: 'private', busy: ['home'], mastery: 4 };
  await reader.agenda(input);
  await reader.evaluation('e/2?x=1');
  const paths = transport.mock.calls.map(([path]) => path);
  expect(paths).toEqual([
    '/api/v1/syncacademia/agenda?' + new URLSearchParams(range),
    '/api/v1/syncacademia/evaluaciones/e%2F2%3Fx%3D1',
  ]);
  for (const [, init] of transport.mock.calls) {
    expect(init).toMatchObject({ method: 'GET', redirect: 'error', cache: 'no-store' });
    expect(init.body).toBeUndefined();
  }
  await expect(reader.evaluation('..')).rejects.toMatchObject({ status: 422 });
  expect(transport).toHaveBeenCalledTimes(2);
});

it.each([401, 403, 404, 409, 429, 503])(
  'preserves actionable status %i and keeps provider details private',
  async (status) => {
    const reader = academicReader(async () => new Response('personal data', { status }));
    const error = await reader.agenda(range).catch((e) => e);
    expect(error).toMatchObject({ status });
    expect(String(error)).not.toContain('personal data');
  },
);

it('limits one request to three seconds, including body processing', async () => {
  vi.useFakeTimers();
  const reader = academicReader(async () => new Response(new ReadableStream()));
  const check = expect(reader.agenda(range)).rejects.toMatchObject({ status: 503 });
  await vi.advanceTimersByTimeAsync(3000);
  await check;
});

it('enforces one eight-second budget across reads', async () => {
  vi.useFakeTimers();
  const get = vi.fn<AcademicGet>(async () => {
    await new Promise((resolve) => setTimeout(resolve, 2700));
    return Response.json({ data: {} });
  });
  const reader = academicReader(get);
  for (const query of [() => reader.agenda(range), () => reader.evaluation('1')]) {
    const data = query();
    await vi.advanceTimersByTimeAsync(2700);
    await data;
  }
  const pending = expect(reader.evaluation('2')).rejects.toMatchObject({ status: 503 });
  await vi.advanceTimersByTimeAsync(2600);
  await pending;
  await expect(reader.evaluation('3')).rejects.toMatchObject({ status: 503 });
  expect(get).toHaveBeenCalledTimes(3);
});
