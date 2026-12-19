/**
 * Shared `429 Too Many Requests` response helper.
 *
 * Every rate-limit / quota path in the backend answers through this module so
 * a client never has to blind-retry: `Retry-After` is always present and is
 * always a positive integer number of seconds.
 */

import type { Response } from "express";

/** Fallback used when a limiter reports a missing or nonsensical delay. */
export const DEFAULT_RETRY_AFTER_SECONDS = 5;

/**
 * Coerce any limiter-reported delay into a positive integer.
 *
 * Fractional seconds are rounded up (a client must never retry *before* the
 * window actually opens), and non-finite / negative / zero values fall back to
 * {@link DEFAULT_RETRY_AFTER_SECONDS}.
 */
export function normalizeRetryAfterSeconds(
  value: unknown,
  fallback: number = DEFAULT_RETRY_AFTER_SECONDS,
): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return Math.max(1, Math.ceil(fallback));
  return Math.max(1, Math.ceil(numeric));
}

export interface TooManyRequestsOptions {
  /** Machine-readable error code. Defaults to `RATE_LIMITED`. */
  code?: string;
  /** Human-readable message. Defaults to `Too many requests`. */
  message?: string;
  /** Structured details attached to `error.details`. */
  details?: Record<string, unknown>;
  /**
   * Full response body override. Used by the central error handler, which
   * already built a canonical envelope and must not have it replaced.
   */
  body?: unknown;
  /** Unix timestamp (seconds) for the optional `X-RateLimit-Reset` header. */
  resetAtSeconds?: number;
}

/**
 * Set a valid `Retry-After` header and send the canonical 429 JSON response.
 *
 * @returns the normalised number of seconds that was written to the header —
 * useful to callers that also log the backoff they handed to the client.
 */
export function tooManyRequests(
  res: Response,
  retryAfterSeconds: unknown,
  options: TooManyRequestsOptions = {},
): number {
  const seconds = normalizeRetryAfterSeconds(retryAfterSeconds);
  res.setHeader("Retry-After", String(seconds));

  if (
    options.resetAtSeconds !== undefined &&
    Number.isFinite(options.resetAtSeconds) &&
    options.resetAtSeconds > 0
  ) {
    res.setHeader("X-RateLimit-Reset", String(Math.floor(options.resetAtSeconds)));
  }

  const body =
    options.body ??
    ({
      error: {
        code: options.code ?? "RATE_LIMITED",
        message: options.message ?? "Too many requests",
        ...(options.details ? { details: options.details } : {}),
      },
    } satisfies Record<string, unknown>);

  res.status(429).json(body);
  return seconds;
}
