import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { apiClient, ApiError } from './api';

vi.mock('../context/RouteProgressContext', () => ({
  progressStart: vi.fn(),
  progressDone: vi.fn(),
  progressError: vi.fn(),
}));

const PUBKEY = 'GBL3F46SKMWEPN4S5PQHCHFZ5NFPPF2YUFFJUJDT6PEJQJCIDQ3VLKJ';
vi.mock('./walletSession', () => ({
  readWalletSession: () => ({ publicKey: PUBKEY }),
}));

const json = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json', ...headers }),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  }) as Response;

/** Queue of responses served in order; the last one repeats. */
function mockFetch(...responses: Response[]) {
  let i = 0;
  const fn = vi.fn(() => Promise.resolve(responses[Math.min(i++, responses.length - 1)]));
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

const attemptHeaders = (fn: ReturnType<typeof mockFetch>, call: number) =>
  (fn.mock.calls[call] as unknown as [string, RequestInit])[1].headers as Record<string, string>;

describe('apiClient 503 retry matrix', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('503 x2 then 200: succeeds on the third attempt', async () => {
    const fetchMock = mockFetch(json(503), json(503), json(200, { ok: true }));

    const promise = apiClient.get('/api/test');
    await vi.runAllTimersAsync();

    await expect(promise).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('503 x4: makes exactly 3 retries (4 attempts) and then throws the 503', async () => {
    const fetchMock = mockFetch(
      json(503, { error: { code: 'UPSTREAM_UNAVAILABLE', message: 'down' } })
    );

    const promise = apiClient.get('/api/test');
    const assertion = expect(promise).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 503,
      code: 'UPSTREAM_UNAVAILABLE',
    });
    await vi.runAllTimersAsync();

    await assertion;
    await expect(promise).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('does not retry non-503 failures', async () => {
    const fetchMock = mockFetch(json(500, { message: 'boom' }));

    const promise = apiClient.get('/api/test');
    const assertion = expect(promise).rejects.toMatchObject({ statusCode: 500 });
    await vi.runAllTimersAsync();

    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends the Authorization header on every attempt', async () => {
    const fetchMock = mockFetch(json(503), json(503), json(503), json(200, {}));

    const promise = apiClient.get('/api/test');
    await vi.runAllTimersAsync();
    await promise;

    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (let call = 0; call < 4; call++) {
      expect(attemptHeaders(fetchMock, call).Authorization).toBe(`Bearer ${PUBKEY}`);
    }
  });

  it('keeps caller-supplied headers across retries', async () => {
    const fetchMock = mockFetch(json(503), json(200, {}));

    const promise = apiClient.get('/api/test', { headers: { 'X-Custom': 'yes' } });
    await vi.runAllTimersAsync();
    await promise;

    expect(attemptHeaders(fetchMock, 0)['X-Custom']).toBe('yes');
    expect(attemptHeaders(fetchMock, 1)['X-Custom']).toBe('yes');
  });

  it('replays the request body on every POST retry', async () => {
    const fetchMock = mockFetch(json(503), json(503), json(201, { id: 'abc' }));
    const payload = { prompt: 'hello', maxBudgetXLM: 5 };

    const promise = apiClient.post('/api/tasks', payload);
    await vi.runAllTimersAsync();

    await expect(promise).resolves.toEqual({ id: 'abc' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls as unknown as [string, RequestInit][]) {
      expect(init.method).toBe('POST');
      expect(init.body).toBe(JSON.stringify(payload));
    }
  });

  describe('Retry-After', () => {
    it('delays the next attempt by the header value instead of the default backoff', async () => {
      const fetchMock = mockFetch(json(503, {}, { 'Retry-After': '5' }), json(200, { ok: true }));

      const promise = apiClient.get('/api/test');
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // The default first backoff is 1s; the header asks for 5s.
      await vi.advanceTimersByTimeAsync(4999);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await expect(promise).resolves.toEqual({ ok: true });
    });

    it('honours an HTTP-date Retry-After', async () => {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const when = new Date('2026-01-01T00:00:03Z').toUTCString();
      const fetchMock = mockFetch(json(503, {}, { 'Retry-After': when }), json(200, {}));

      const promise = apiClient.get('/api/test');
      await vi.advanceTimersByTimeAsync(2999);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await promise;
    });

    it('caps an excessive Retry-After at 30 seconds', async () => {
      const fetchMock = mockFetch(json(503, {}, { 'Retry-After': '3600' }), json(200, {}));

      const promise = apiClient.get('/api/test');
      await vi.advanceTimersByTimeAsync(29_999);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await promise;
    });

    it('falls back to exponential backoff when the header is unparseable', async () => {
      const fetchMock = mockFetch(json(503, {}, { 'Retry-After': 'soon' }), json(200, {}));

      const promise = apiClient.get('/api/test');
      await vi.advanceTimersByTimeAsync(999);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await promise;
    });
  });
});
