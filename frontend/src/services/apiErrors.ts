/**
 * Typed errors raised by the API client.
 *
 * They live in their own module so `utils/apiErrors` (the user-message mapping)
 * can depend on them without importing the client, which itself uses the mapping
 * for its toasts. `services/api` re-exports both, so existing imports keep working.
 */

/** Error code stamped on a client-side timeout so it can key the message table. */
export const CLIENT_TIMEOUT_CODE = 'CLIENT_TIMEOUT';

export class ApiError extends Error {
  statusCode: number;
  path: string;
  /** Machine-readable server error code (e.g. `RATE_LIMITED`), when the body carried one. */
  code?: string;

  constructor(statusCode: number, message: string, path: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.path = path;
    this.code = code;
  }
}

/** A request that exceeded its client-side timeout and was aborted. */
export class ApiTimeoutError extends Error {
  readonly code = CLIENT_TIMEOUT_CODE;
  path: string;
  timeoutMs: number;

  constructor(path: string, timeoutMs: number) {
    super(`Request to ${path} timed out after ${timeoutMs}ms`);
    this.name = 'ApiTimeoutError';
    this.path = path;
    this.timeoutMs = timeoutMs;
  }
}
