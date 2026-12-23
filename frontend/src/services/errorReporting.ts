/**
 * Sanitised client-side error reporting (#731).
 *
 * Error reports are sent to the backend so uncaught render errors are visible
 * outside a developer console. The payload is deliberately narrow: it never
 * contains tokens, prompts, wallet keys or other personal data.
 *
 * Everything here is a pure function (or a thin `fetch` wrapper) so the
 * sanitisation and the payload shape can be unit tested without a browser.
 */

/** Header the backend uses to stitch a report to its server-side trace. */
export const CORRELATION_ID_HEADER = 'X-Correlation-Id';

/** Endpoint behind the error-reporting feature flag. */
export const ERROR_REPORT_ENDPOINT = '/api/errors';

/** Fields that must never leave the browser, matched case-insensitively. */
const SENSITIVE_KEY = /(token|auth|secret|private|prompt|email|wallet|address|pubkey|password|credential)/i;

/**
 * Values that look like credentials, regardless of the key they arrived under.
 * - Stellar secret seeds are 56 chars starting with `S`.
 * - Bearer tokens and JWTs are common in error context from fetch layers.
 */
const SECRET_VALUE_PATTERNS: RegExp[] = [
  /\bS[A-Z2-7]{55}\b/g,
  /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
];

const REDACTED = '[redacted]';

/** Longest string kept in a report, to bound payload size and accidental PII. */
const MAX_STRING_LENGTH = 500;
/** How deep `context` is walked before it is flattened to a string. */
const MAX_CONTEXT_DEPTH = 4;
/** Maximum number of context entries retained. */
const MAX_CONTEXT_KEYS = 20;

export interface ErrorReportInput {
  message: string;
  name?: string;
  /** Route pathname only; query strings and hashes are stripped. */
  route: string;
  componentStack?: string;
  correlationId?: string;
  context?: Record<string, unknown>;
}

export interface SanitizedErrorReport {
  name: string;
  message: string;
  route: string;
  componentStack?: string;
  correlationId: string;
  timestamp: string;
  context?: Record<string, unknown>;
}

/** Creates a correlation id without depending on `crypto.randomUUID` (older browsers). */
export function createCorrelationId(): string {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  return `err-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Removes the query string and hash, keeping only the route path. */
export function sanitizeRoute(route: string): string {
  if (!route) return '/';
  const path = route.split(/[?#]/)[0];
  return path || '/';
}

function redactSecrets(value: string): string {
  let out = value;
  for (const pattern of SECRET_VALUE_PATTERNS) {
    out = out.replace(pattern, REDACTED);
  }
  return out;
}

function truncate(value: string): string {
  return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}…` : value;
}

function sanitizeString(value: string): string {
  return truncate(redactSecrets(value));
}

/**
 * Recursively copies `value`, dropping sensitive keys and redacting anything
 * that looks like a credential. Non-plain objects are reduced to a string so a
 * report can never serialise a DOM node or a cyclic structure.
 */
function sanitizeValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) return sanitizeString(value.message);
  if (depth >= MAX_CONTEXT_DEPTH) return REDACTED;

  if (Array.isArray(value)) {
    return value.slice(0, MAX_CONTEXT_KEYS).map((item) => sanitizeValue(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (Object.keys(out).length >= MAX_CONTEXT_KEYS) break;
      if (SENSITIVE_KEY.test(key)) {
        out[key] = REDACTED;
        continue;
      }
      out[key] = sanitizeValue(nested, depth + 1);
    }
    return out;
  }

  return sanitizeString(String(value));
}

/**
 * Builds the payload that is actually sent. This is the single place the
 * "no tokens, prompts or personal data" guarantee is enforced.
 */
export function buildErrorReport(input: ErrorReportInput): SanitizedErrorReport {
  const report: SanitizedErrorReport = {
    name: input.name ? sanitizeString(input.name) : 'Error',
    message: sanitizeString(input.message || 'Unknown error'),
    route: sanitizeRoute(input.route),
    correlationId: input.correlationId || createCorrelationId(),
    timestamp: new Date().toISOString(),
  };

  if (input.componentStack) {
    report.componentStack = sanitizeString(input.componentStack);
  }

  if (input.context) {
    const context = sanitizeValue(input.context) as Record<string, unknown>;
    if (context && Object.keys(context).length > 0) {
      report.context = context;
    }
  }

  return report;
}

export interface ReportingEnvironment {
  DEV?: boolean;
  VITE_ERROR_REPORTING_ENABLED?: string;
}

export interface ReportingNavigator {
  doNotTrack?: string | null;
}

/**
 * Feature flag + privacy gate.
 *
 * Disabled in development (so local errors never reach the backend) and when
 * the visitor sends Do-Not-Track, regardless of the flag.
 */
export function isErrorReportingEnabled(
  env: ReportingEnvironment = (import.meta.env as ReportingEnvironment) ?? {},
  nav: ReportingNavigator = (typeof navigator !== 'undefined' ? navigator : {}),
): boolean {
  if (env.DEV) return false;
  if (env.VITE_ERROR_REPORTING_ENABLED !== 'true') return false;
  if (nav.doNotTrack === '1') return false;
  return true;
}

/**
 * Posts a pre-built report. Returns `false` when reporting is disabled or the
 * request fails; callers must never let telemetry break the render path.
 */
export async function sendErrorReport(
  report: SanitizedErrorReport,
  env?: ReportingEnvironment,
  nav?: ReportingNavigator,
): Promise<boolean> {
  if (!isErrorReportingEnabled(env, nav)) return false;
  if (typeof fetch !== 'function') return false;

  try {
    await fetch(ERROR_REPORT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [CORRELATION_ID_HEADER]: report.correlationId,
      },
      body: JSON.stringify(report),
      keepalive: true,
    });
    return true;
  } catch {
    return false;
  }
}
