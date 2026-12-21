import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { apiClient, ApiError, ApiTimeoutError, DEFAULT_TIMEOUT_MS } from './api';
import { describeApiError, formatApiErrorMessage } from '../utils/apiErrors';

vi.mock('../context/RouteProgressContext', () => ({
  progressStart: vi.fn(),
  progressDone: vi.fn(),
  progressError: vi.fn(),
}));

vi.mock('./walletSession', () => ({
  readWalletSession: () => null,
}));

/** A fetch that never answers; it rejects only when its signal aborts, like the real thing. */
function hangingFetch() {
  const fn = vi.fn(
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) return;
        const onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
      })
  );
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

describe('apiClient timeout handling', () => {
  let toasts: { message: string; type: string }[];
  const onToast = (e: Event) => toasts.push((e as CustomEvent).detail);

  beforeEach(() => {
    toasts = [];
    window.addEventListener('app-toast', onToast);
  });

  afterEach(() => {
    window.removeEventListener('app-toast', onToast);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rejects with ApiTimeoutError within the configured window', async () => {
    hangingFetch();
    const start = Date.now();

    const error = await apiClient.get('/api/slow', { timeoutMs: 50 }).catch((e) => e);

    expect(error).toBeInstanceOf(ApiTimeoutError);
    expect(error).not.toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      name: 'ApiTimeoutError',
      path: '/api/slow',
      timeoutMs: 50,
      code: 'CLIENT_TIMEOUT',
    });
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it('is configurable per call: a longer budget outlasts a shorter one', async () => {
    const fetchMock = hangingFetch();
    const quick = apiClient.get('/api/slow', { timeoutMs: 30 }).catch((e) => e);
    const patient = apiClient.get('/api/slow', { timeoutMs: 400 }).catch((e) => e);

    expect(await quick).toBeInstanceOf(ApiTimeoutError);
    // The patient call is still pending after the quick one has timed out.
    const state = await Promise.race([
      patient,
      new Promise((r) => setTimeout(() => r('pending'), 100)),
    ]);
    expect(state).toBe('pending');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await patient).toBeInstanceOf(ApiTimeoutError);
  });

  it('defaults to a sane timeout and passes an abort signal to fetch', async () => {
    expect(DEFAULT_TIMEOUT_MS).toBe(30_000);
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    const fetchMock = hangingFetch();

    const pending = apiClient.get('/api/slow', { timeoutMs: 20 }).catch((e) => e);
    await pending;
    expect(timeoutSpy).toHaveBeenCalledWith(20);

    const ok = vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () => Promise.resolve({}),
      } as Response)
    );
    global.fetch = ok as unknown as typeof fetch;
    await apiClient.get('/api/fast');
    expect(timeoutSpy).toHaveBeenLastCalledWith(DEFAULT_TIMEOUT_MS);
    expect((ok.mock.calls[0] as unknown as [string, RequestInit])[1].signal).toBeInstanceOf(
      AbortSignal
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not time out a request that answers in time', async () => {
    global.fetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () => Promise.resolve({ ok: true }),
      } as Response)
    ) as unknown as typeof fetch;

    await expect(apiClient.get('/api/fast', { timeoutMs: 1000 })).resolves.toEqual({ ok: true });
    expect(toasts).toHaveLength(0);
  });

  it('lets a caller abort stay an abort, not a timeout', async () => {
    hangingFetch();
    const controller = new AbortController();

    const promise = apiClient
      .get('/api/slow', { signal: controller.signal, timeoutMs: 5000 })
      .catch((e) => e);
    controller.abort();
    const error = await promise;

    expect(error).not.toBeInstanceOf(ApiTimeoutError);
    expect(toasts).toHaveLength(0);
  });

  it('applies the timeout to POST calls too', async () => {
    hangingFetch();
    await expect(apiClient.post('/api/tasks', { a: 1 }, { timeoutMs: 30 })).rejects.toBeInstanceOf(
      ApiTimeoutError
    );
  });

  it('shows a timeout-specific toast, distinct from the generic failure copy', async () => {
    hangingFetch();
    await apiClient.get('/api/slow', { timeoutMs: 20 }).catch(() => undefined);

    const timeoutCopy = describeApiError(new ApiTimeoutError('/api/slow', 20));
    expect(toasts).toHaveLength(1);
    expect(toasts[0].type).toBe('error');
    expect(toasts[0].message).toBe(formatApiErrorMessage(new ApiTimeoutError('/api/slow', 20)));
    expect(toasts[0].message).toContain(timeoutCopy.title);
    expect(toasts[0].message).not.toBe(formatApiErrorMessage(new Error('x')));
  });
});
