import { describe, it, expect } from 'vitest';
import { ApiError, ApiTimeoutError } from '../services/apiErrors';
import { describeApiError, formatApiErrorMessage, isApiErrorLike } from './apiErrors';

const make = (status: number, code?: string) =>
  new ApiError(status, 'raw server detail', '/api/x', code);

/** Every code in backend/src/errors/ErrorCode.ts, with the retryable flag the UI should see. */
const CODE_TABLE: [string, number, boolean][] = [
  ['VALIDATION_ERROR', 400, false],
  ['UNSUPPORTED_API_VERSION', 400, false],
  ['NOT_FOUND', 404, false],
  ['CONFLICT', 409, false],
  ['UNAUTHORIZED', 401, false],
  ['FORBIDDEN', 403, false],
  ['AGENT_CHALLENGE_INVALID', 401, true],
  ['AGENT_SIGNATURE_INVALID', 401, false],
  ['RATE_LIMITED', 429, true],
  ['QUOTA_EXCEEDED', 429, false],
  ['PAYMENT_ERROR', 402, false],
  ['STELLAR_UNAVAILABLE', 503, true],
  ['UPSTREAM_UNAVAILABLE', 502, true],
  ['VENICE_UNAVAILABLE', 503, true],
  ['PROVIDER_ERROR', 502, true],
  ['PROVIDER_TIMEOUT', 504, true],
  ['PROVIDER_RATE_LIMITED', 429, true],
  ['INTERNAL_ERROR', 500, true],
  ['REQUEST_TIMEOUT', 504, true],
];

describe('describeApiError', () => {
  describe('known server codes', () => {
    it.each(CODE_TABLE)(
      '%s (HTTP %i) -> dedicated copy, retryable=%s',
      (code, status, retryable) => {
        const result = describeApiError(make(status, code));
        expect(result.retryable).toBe(retryable);
        expect(result.title).toBeTruthy();
        expect(result.body).toBeTruthy();
        // Never leaks the raw server message.
        expect(`${result.title} ${result.body}`).not.toContain('raw server detail');
      }
    );

    it('gives each code its own copy rather than a shared generic one', () => {
      const generic = describeApiError(new Error('x'));
      for (const [code, status] of CODE_TABLE) {
        expect(describeApiError(make(status, code)).body, code).not.toBe(generic.body);
      }
    });

    it('lets the code override the status: a quota 429 is not retryable, a burst 429 is', () => {
      expect(describeApiError(make(429, 'QUOTA_EXCEEDED')).retryable).toBe(false);
      expect(describeApiError(make(429, 'RATE_LIMITED')).retryable).toBe(true);
      expect(describeApiError(make(429, 'QUOTA_EXCEEDED')).title).not.toBe(
        describeApiError(make(429, 'RATE_LIMITED')).title
      );
    });
  });

  describe('status fallbacks (no code, or an unknown code)', () => {
    it.each([
      [400, false],
      [401, false],
      [402, false],
      [403, false],
      [404, false],
      [409, false],
      [429, true],
      [500, true],
      [502, true],
      [503, true],
      [504, true],
      [599, true],
      [418, false],
    ])('HTTP %i -> retryable=%s', (status, retryable) => {
      expect(describeApiError(make(status)).retryable).toBe(retryable);
      expect(describeApiError(make(status, 'SOME_FUTURE_CODE')).retryable).toBe(retryable);
    });

    it('an unknown code on a known status uses that status copy', () => {
      expect(describeApiError(make(404, 'SOME_FUTURE_CODE'))).toEqual(
        describeApiError(make(404, 'NOT_FOUND'))
      );
    });
  });

  describe('client-side failures', () => {
    it('maps a client timeout to retryable timeout copy', () => {
      const result = describeApiError(new ApiTimeoutError('/api/x', 5000));
      expect(result.title).toMatch(/timed out/i);
      expect(result.retryable).toBe(true);
    });

    it('maps a fetch network failure (TypeError) to connection copy', () => {
      const result = describeApiError(new TypeError('Failed to fetch'));
      expect(result.title).toMatch(/connection/i);
      expect(result.retryable).toBe(true);
    });
  });

  describe('unknown shapes use the generic message', () => {
    it.each([
      ['plain Error', new Error('database password is hunter2')],
      ['string', 'boom'],
      ['null', null],
      ['undefined', undefined],
      ['empty object', {}],
      ['code of the wrong type', { code: 42 }],
    ])('%s', (_label, input) => {
      const result = describeApiError(input);
      expect(result.title).toBe('Something went wrong');
      expect(result.retryable).toBe(true);
      expect(result.body).not.toContain('hunter2');
    });
  });

  it('returns a fresh object each call so callers cannot corrupt the table', () => {
    const first = describeApiError(make(500, 'INTERNAL_ERROR'));
    first.title = 'mutated';
    expect(describeApiError(make(500, 'INTERNAL_ERROR')).title).not.toBe('mutated');
  });
});

describe('formatApiErrorMessage', () => {
  it('joins title and body for toasts', () => {
    const { title, body } = describeApiError(make(429, 'RATE_LIMITED'));
    expect(formatApiErrorMessage(make(429, 'RATE_LIMITED'))).toBe(`${title}. ${body}`);
  });
});

describe('isApiErrorLike', () => {
  it('recognises client errors by shape, not class identity', () => {
    expect(isApiErrorLike(make(500))).toBe(true);
    expect(isApiErrorLike(new ApiTimeoutError('/x', 1))).toBe(true);
    expect(isApiErrorLike({ statusCode: 404 })).toBe(true);
    expect(isApiErrorLike(new Error('x'))).toBe(false);
    expect(isApiErrorLike(null)).toBe(false);
  });
});
