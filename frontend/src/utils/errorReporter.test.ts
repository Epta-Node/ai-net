import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ERROR_REPORT_ENDPOINT, ErrorReporter, buildErrorReport } from './errorReporter';

vi.mock('../services/walletSession', () => ({
  readWalletSession: () => ({ publicKey: 'GUSERWALLET' }),
}));

describe('ErrorReporter', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('POSTs message, stack, componentTree, url and userId to /api/errors', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 204 });
    const error = new Error('render failed');

    const ok = await ErrorReporter.report(error, {
      componentTree: '\n    in Boom\n    in Section',
    });

    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url).endsWith(ERROR_REPORT_ENDPOINT)).toBe(true);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({
      message: 'render failed',
      stack: error.stack,
      componentTree: 'in Boom\n    in Section',
      url: window.location.href,
      userId: 'GUSERWALLET',
    });
  });

  it('does not throw when /api/errors returns 500', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    await expect(ErrorReporter.report(new Error('x'))).resolves.toBe(false);
  });

  it('does not throw when the endpoint is unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(ErrorReporter.report(new Error('x'))).resolves.toBe(false);
  });

  it('normalises non-Error values', () => {
    expect(buildErrorReport('plain string')).toMatchObject({
      message: 'plain string',
      componentTree: null,
    });
    expect(buildErrorReport(42)).toMatchObject({ message: 'Unknown error' });
  });
});
