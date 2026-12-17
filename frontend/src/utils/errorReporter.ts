/**
 * Client error reporting (#1019).
 *
 * Posts `{ message, stack, componentTree, url, userId }` to `POST /api/errors`.
 * Reporting is best-effort: `report()` never throws or rejects, whatever the
 * endpoint does, so it is safe to call from an error boundary's fallback.
 *
 * It calls `fetch` directly rather than `apiClient`: that client retries 503s
 * and raises toasts, both wrong for a fire-and-forget diagnostic.
 */
import { readWalletSession } from '../services/walletSession';

export interface ErrorReport {
  message: string;
  stack: string | null;
  /** React component stack from the boundary's ErrorInfo, when available. */
  componentTree: string | null;
  url: string;
  /** The connected wallet's public key; null when no wallet is connected. */
  userId: string | null;
}

export const ERROR_REPORT_ENDPOINT = '/api/errors';

function toError(error: unknown): Error {
  if (error instanceof Error) return error;
  return new Error(typeof error === 'string' ? error : 'Unknown error');
}

function currentUserId(): string | null {
  try {
    return readWalletSession()?.publicKey ?? null;
  } catch {
    return null;
  }
}

export function buildErrorReport(error: unknown, componentTree?: string | null): ErrorReport {
  const err = toError(error);
  return {
    message: err.message,
    stack: err.stack ?? null,
    componentTree: componentTree?.trim() || null,
    url: typeof window !== 'undefined' ? window.location.href : '',
    userId: currentUserId(),
  };
}

export const ErrorReporter = {
  /**
   * Send a report. Resolves `true` when the endpoint accepted it and `false`
   * on any failure (network error, non-2xx status, serialisation problem).
   */
  async report(error: unknown, context: { componentTree?: string | null } = {}): Promise<boolean> {
    try {
      const base = import.meta.env.VITE_API_BASE_URL || '';
      const response = await fetch(`${base}${ERROR_REPORT_ENDPOINT}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildErrorReport(error, context.componentTree)),
        keepalive: true,
      });
      return response.ok;
    } catch {
      return false;
    }
  },
};
