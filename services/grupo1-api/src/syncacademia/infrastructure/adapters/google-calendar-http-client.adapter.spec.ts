import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoogleCalendarHttpClientAdapter } from './google-calendar-http-client.adapter.js';

const rejection = (reason: string) =>
  new Response(JSON.stringify({ error: { errors: [{ reason }] } }), { status: 403 });

describe('GoogleCalendarHttpClientAdapter rate limits', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  it('should retry when Google throttles a request', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(rejection('rateLimitExceeded'))
      .mockResolvedValueOnce(new Response('{}'));
    globalThis.fetch = fetchMock;

    const done = new GoogleCalendarHttpClientAdapter().revokeToken('token');
    await vi.advanceTimersByTimeAsync(5000);

    await expect(done).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('should fail at once when the rejection is not throttling', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(rejection('accessNotConfigured'));
    globalThis.fetch = fetchMock;

    await expect(new GoogleCalendarHttpClientAdapter().revokeToken('token')).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
