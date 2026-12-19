import { CLIENT_TIMEOUT_CODE } from '../services/apiErrors';

/** User-facing description of an API failure. */
export interface ApiErrorDescription {
  title: string;
  body: string;
  /** True when trying the same request again can reasonably succeed. */
  retryable: boolean;
}

const GENERIC: ApiErrorDescription = {
  title: 'Something went wrong',
  body: 'An unexpected error occurred. Please try again.',
  retryable: true,
};

/**
 * Copy for server error codes (the registry in `backend/src/errors/ErrorCode.ts`)
 * plus the client-only codes. Codes win over status codes: the same 429 reads
 * differently for a daily quota than for a burst limit.
 */
const BY_CODE: Record<string, ApiErrorDescription> = {
  VALIDATION_ERROR: {
    title: 'Check your input',
    body: 'Some of the information you entered is not valid. Review it and try again.',
    retryable: false,
  },
  UNSUPPORTED_API_VERSION: {
    title: 'App update required',
    body: 'This version of the app is no longer supported. Refresh the page to update.',
    retryable: false,
  },
  NOT_FOUND: {
    title: 'Not found',
    body: 'We could not find what you were looking for. It may have been removed.',
    retryable: false,
  },
  CONFLICT: {
    title: 'Out of date',
    body: 'This item changed while you were working on it. Refresh and try again.',
    retryable: false,
  },
  UNAUTHORIZED: {
    title: 'Sign in required',
    body: 'Your wallet session is missing or expired. Reconnect your wallet to continue.',
    retryable: false,
  },
  FORBIDDEN: {
    title: 'Not allowed',
    body: 'Your wallet does not have permission to do this.',
    retryable: false,
  },
  AGENT_CHALLENGE_INVALID: {
    title: 'Ownership check expired',
    body: 'The agent ownership challenge expired or was already used. Start the verification again.',
    retryable: true,
  },
  AGENT_SIGNATURE_INVALID: {
    title: 'Signature rejected',
    body: 'The signature does not match the Stellar key you provided. Sign with the registering wallet.',
    retryable: false,
  },
  RATE_LIMITED: {
    title: 'Slow down',
    body: 'You are sending requests too quickly. Wait a moment and try again.',
    retryable: true,
  },
  QUOTA_EXCEEDED: {
    title: 'Daily limit reached',
    body: 'This wallet has used its daily quota. It resets automatically, so try again later.',
    retryable: false,
  },
  PAYMENT_ERROR: {
    title: 'Payment failed',
    body: 'The payment could not be completed. Check your balance and try again.',
    retryable: false,
  },
  STELLAR_UNAVAILABLE: {
    title: 'Stellar network unavailable',
    body: 'We cannot reach the Stellar network right now. Try again in a few moments.',
    retryable: true,
  },
  UPSTREAM_UNAVAILABLE: {
    title: 'Service unavailable',
    body: 'A service we depend on is unavailable. Try again in a few moments.',
    retryable: true,
  },
  VENICE_UNAVAILABLE: {
    title: 'AI provider unavailable',
    body: 'The AI provider is unavailable right now. Try again in a few moments.',
    retryable: true,
  },
  PROVIDER_ERROR: {
    title: 'AI provider error',
    body: 'The AI provider returned an error. Try again in a few moments.',
    retryable: true,
  },
  PROVIDER_TIMEOUT: {
    title: 'AI provider timed out',
    body: 'The AI provider took too long to respond. Try again.',
    retryable: true,
  },
  PROVIDER_RATE_LIMITED: {
    title: 'AI provider is busy',
    body: 'The AI provider is rate limiting requests. Wait a moment and try again.',
    retryable: true,
  },
  INTERNAL_ERROR: {
    title: 'Server error',
    body: 'Something went wrong on our side. Try again in a few moments.',
    retryable: true,
  },
  REQUEST_TIMEOUT: {
    title: 'Request timed out',
    body: 'The server took too long to finish this request. Try again.',
    retryable: true,
  },
  [CLIENT_TIMEOUT_CODE]: {
    title: 'Request timed out',
    body: 'The server did not respond in time. Check your connection and try again.',
    retryable: true,
  },
  NETWORK_ERROR: {
    title: 'Connection problem',
    body: 'We could not reach the server. Check your internet connection and try again.',
    retryable: true,
  },
};

/** Fallbacks for responses that carry no (or an unknown) error code. */
const BY_STATUS: Record<number, ApiErrorDescription> = {
  400: BY_CODE.VALIDATION_ERROR,
  401: BY_CODE.UNAUTHORIZED,
  402: BY_CODE.PAYMENT_ERROR,
  403: BY_CODE.FORBIDDEN,
  404: BY_CODE.NOT_FOUND,
  409: BY_CODE.CONFLICT,
  429: BY_CODE.RATE_LIMITED,
  500: BY_CODE.INTERNAL_ERROR,
  502: BY_CODE.UPSTREAM_UNAVAILABLE,
  503: {
    title: 'Service unavailable',
    body: 'The service is temporarily unavailable. Try again in a few moments.',
    retryable: true,
  },
  504: BY_CODE.REQUEST_TIMEOUT,
};

interface ErrorLike {
  code?: unknown;
  statusCode?: unknown;
  status?: unknown;
}

const asRecord = (error: unknown): ErrorLike | null =>
  typeof error === 'object' && error !== null ? (error as ErrorLike) : null;

/**
 * True for errors that came from the API client (they carry a server code, an
 * HTTP status, or the client timeout code). Duck-typed on purpose: tests that
 * mock `services/api` replace the error classes, and `instanceof` would then
 * fail on an error that is otherwise identical.
 */
export function isApiErrorLike(error: unknown): boolean {
  const e = asRecord(error);
  if (!e) return false;
  return typeof e.code === 'string' || typeof e.statusCode === 'number';
}

/**
 * Turn any thrown value into copy a user can act on.
 *
 * Resolution order: `error.code` → HTTP status → a generic message. Unknown
 * codes deliberately do not fall back to `error.message`, which can carry
 * internal detail the user should not see.
 */
export function describeApiError(error: unknown): ApiErrorDescription {
  const e = asRecord(error);
  if (!e) return { ...GENERIC };

  if (typeof e.code === 'string' && BY_CODE[e.code]) return { ...BY_CODE[e.code] };

  const status =
    typeof e.statusCode === 'number'
      ? e.statusCode
      : typeof e.status === 'number'
        ? e.status
        : undefined;
  if (status !== undefined) {
    if (BY_STATUS[status]) return { ...BY_STATUS[status] };
    if (status >= 500) return { ...BY_CODE.INTERNAL_ERROR };
    if (status >= 400) return { ...GENERIC, retryable: false };
  }

  // fetch rejects with a TypeError when the network is down.
  if (error instanceof TypeError) return { ...BY_CODE.NETWORK_ERROR };

  return { ...GENERIC };
}

/**
 * Message for an inline error state. API errors get mapped copy; anything else
 * (validation thrown locally, wallet errors, ...) keeps its own message.
 */
export function getErrorMessage(error: unknown, fallback: string): string {
  if (isApiErrorLike(error)) return formatApiErrorMessage(error);
  return error instanceof Error && error.message ? error.message : fallback;
}

/** One-line form for toasts: "Title. Body". */
export function formatApiErrorMessage(error: unknown): string {
  const { title, body } = describeApiError(error);
  return `${title}. ${body}`;
}
