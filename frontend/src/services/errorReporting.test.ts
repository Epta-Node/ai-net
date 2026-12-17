import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildErrorReport,
  createCorrelationId,
  isErrorReportingEnabled,
  sanitizeRoute,
  sendErrorReport,
  CORRELATION_ID_HEADER,
  ERROR_REPORT_ENDPOINT,
  type SanitizedErrorReport,
} from './errorReporting';

const ENABLED_ENV = { DEV: false, VITE_ERROR_REPORTING_ENABLED: 'true' };
const NO_DNT = { doNotTrack: null };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sanitizeRoute', () => {
  it('strips query strings and hashes', () => {
    expect(sanitizeRoute('/tasks/123?token=abc#secret')).toBe('/tasks/123');
    expect(sanitizeRoute('/wallet')).toBe('/wallet');
    expect(sanitizeRoute('')).toBe('/');
  });
});

describe('buildErrorReport', () => {
  it('produces the documented payload shape', () => {
    const report = buildErrorReport({
      name: 'TypeError',
      message: 'Cannot read properties of undefined',
      route: '/tasks/abc?tab=logs',
      componentStack: '  at TaskDetailPage\n  at App',
      correlationId: 'corr-1',
      context: { component: 'TaskDetailPage' },
    });

    expect(report).toMatchObject({
      name: 'TypeError',
      message: 'Cannot read properties of undefined',
      route: '/tasks/abc',
      correlationId: 'corr-1',
      context: { component: 'TaskDetailPage' },
    });
    expect(report.componentStack).toContain('TaskDetailPage');
    expect(typeof report.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(report.timestamp))).toBe(false);
  });

  it('generates a correlation id when none is supplied', () => {
    const a = buildErrorReport({ message: 'boom', route: '/' });
    const b = buildErrorReport({ message: 'boom', route: '/' });
    expect(a.correlationId).toBeTruthy();
    expect(a.correlationId).not.toBe(b.correlationId);
  });

  it('redacts tokens, prompts, wallet keys and personal data from context', () => {
    const report = buildErrorReport({
      message: 'failed',
      route: '/',
      context: {
        token: 'super-secret-token',
        prompt: 'write me a private report about Alice',
        walletAddress: 'GABCDEF',
        email: 'alice@example.com',
        nested: { authorization: 'Bearer abc.def.ghi', safe: 'ok' },
      },
    });

    const context = report.context as Record<string, unknown>;
    expect(context.token).toBe('[redacted]');
    expect(context.prompt).toBe('[redacted]');
    expect(context.walletAddress).toBe('[redacted]');
    expect(context.email).toBe('[redacted]');
    expect((context.nested as Record<string, unknown>).authorization).toBe('[redacted]');
    expect((context.nested as Record<string, unknown>).safe).toBe('ok');

    const serialised = JSON.stringify(report);
    expect(serialised).not.toContain('super-secret-token');
    expect(serialised).not.toContain('alice@example.com');
    expect(serialised).not.toContain('Bearer abc.def.ghi');
    expect(serialised).not.toContain('private report about Alice');
  });

  it('redacts secret-shaped values even under innocuous keys', () => {
    const seed = `S${'A'.repeat(55)}`;
    const report = buildErrorReport({
      message: `request failed with ${seed}`,
      route: '/',
      context: { note: `seed ${seed}` },
    });

    expect(report.message).not.toContain(seed);
    expect(report.message).toContain('[redacted]');
    expect(JSON.stringify(report)).not.toContain(seed);
  });

  it('truncates oversized strings and component stacks', () => {
    const report = buildErrorReport({
      message: 'x'.repeat(1000),
      route: '/',
      componentStack: 'y'.repeat(1000),
    });
    expect(report.message.length).toBeLessThanOrEqual(501);
    expect(report.componentStack?.length).toBeLessThanOrEqual(501);
  });

  it('omits empty context', () => {
    const report = buildErrorReport({ message: 'boom', route: '/' });
    expect(report.context).toBeUndefined();
  });
});

describe('createCorrelationId', () => {
  it('returns a non-empty unique id', () => {
    const a = createCorrelationId();
    const b = createCorrelationId();
    expect(a).toBeTruthy();
    expect(a).not.toBe(b);
  });
});

describe('isErrorReportingEnabled', () => {
  it('is disabled in development', () => {
    expect(isErrorReportingEnabled({ ...ENABLED_ENV, DEV: true }, NO_DNT)).toBe(false);
  });

  it('is disabled when the feature flag is absent or not true', () => {
    expect(isErrorReportingEnabled({ DEV: false }, NO_DNT)).toBe(false);
    expect(
      isErrorReportingEnabled({ DEV: false, VITE_ERROR_REPORTING_ENABLED: 'false' }, NO_DNT),
    ).toBe(false);
  });

  it('is disabled when Do-Not-Track is set', () => {
    expect(isErrorReportingEnabled(ENABLED_ENV, { doNotTrack: '1' })).toBe(false);
  });

  it('is enabled when the flag is on, not in dev, and DNT is unset', () => {
    expect(isErrorReportingEnabled(ENABLED_ENV, NO_DNT)).toBe(true);
  });
});

describe('sendErrorReport', () => {
  const report: SanitizedErrorReport = {
    name: 'Error',
    message: 'boom',
    route: '/',
    correlationId: 'corr-42',
    timestamp: new Date().toISOString(),
  };

  it('does not call fetch when reporting is disabled', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      sendErrorReport(report, { DEV: true, VITE_ERROR_REPORTING_ENABLED: 'true' }, NO_DNT),
    ).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts the sanitised payload with a correlation header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(sendErrorReport(report, ENABLED_ENV, NO_DNT)).resolves.toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(ERROR_REPORT_ENDPOINT);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)[CORRELATION_ID_HEADER]).toBe('corr-42');
    expect(JSON.parse(init.body as string)).toEqual(report);
  });

  it('swallows transport failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(sendErrorReport(report, ENABLED_ENV, NO_DNT)).resolves.toBe(false);
  });
});
