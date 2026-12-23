import {
  NetworkStats,
  AgentRecord,
  TaskCost,
  AgentWatchdogAlert,
  QuarantinedAgent,
} from '../types/api';
import { progressStart, progressDone, progressError } from '../context/RouteProgressContext';
import { readWalletSession } from './walletSession';
import { getTraceparent } from './tracing';
import { isCacheablePath, readCache, writeCache, markServedFromCache } from './offlineCache';

import { ApiError, ApiTimeoutError } from './apiErrors';
import { formatApiErrorMessage } from '../utils/apiErrors';

export { ApiError, ApiTimeoutError };

/** Per-attempt timeout applied when a call does not set `timeoutMs`. */
export const DEFAULT_TIMEOUT_MS = 30_000;

/** Longest `Retry-After` we will sleep for, so a hostile header cannot stall the UI. */
const MAX_RETRY_AFTER_MS = 30_000;

/** `RequestInit` plus the client's own per-call options. */
export type RequestOptions = RequestInit & {
  /** Abort and reject with `ApiTimeoutError` if an attempt takes longer than this. */
  timeoutMs?: number;
};

/** Parses `Retry-After` (delta-seconds or HTTP date) into milliseconds, or null. */
function parseRetryAfter(value: string | null | undefined): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.min(Math.max(seconds * 1000, 0), MAX_RETRY_AFTER_MS);
  const date = Date.parse(value);
  if (Number.isNaN(date)) return null;
  return Math.min(Math.max(date - Date.now(), 0), MAX_RETRY_AFTER_MS);
}

function createTimeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

/** Aborts when either the caller's signal or the timeout fires. */
function combineSignals(caller: AbortSignal | null | undefined, timeout: AbortSignal): AbortSignal {
  if (!caller) return timeout;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([caller, timeout]);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (caller.aborted || timeout.aborted) abort();
  caller.addEventListener('abort', abort, { once: true });
  timeout.addEventListener('abort', abort, { once: true });
  return controller.signal;
}

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

const notifyToast = (message: string, type: 'success' | 'error' | 'warning' | 'info' = 'info', duration?: number) => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('app-toast', { detail: { message, type, duration } }));
};

// Reads through the same session layer as WalletContext (#477), so a session
// restored on page load authenticates requests without a second storage key.
const getAuthHeader = (): Record<string, string> => {
  const pubKey = readWalletSession()?.publicKey;
  return pubKey ? { 'Authorization': `Bearer ${pubKey}` } : {};
};

async function request<T>(path: string, options?: RequestOptions): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, ...init } = options ?? {};
  let timeoutSignal: AbortSignal | undefined;
  const baseDelay = 1000;
  const maxRetries = 3;
  let retryCount = 0;
  
  const fullUrl = `${BASE_URL}${path}`;

  progressStart();
  try {
    while (true) {
      const headers = {
        'Content-Type': 'application/json',
        traceparent: getTraceparent(),
        ...getAuthHeader(),
        ...(init?.headers || {}),
      };
      // A fresh timeout per attempt: the budget is for one request, not the
      // whole retry sequence.
      timeoutSignal = createTimeoutSignal(timeoutMs);
      const signal = combineSignals(init.signal, timeoutSignal);
      const response = await fetch(fullUrl, { ...init, headers, signal });

      if (response.status === 503 && retryCount < maxRetries) {
        const retryAfter = parseRetryAfter(response.headers?.get?.('retry-after'));
        const waitTime = retryAfter ?? baseDelay * Math.pow(2, retryCount);
        retryCount++;
        notifyToast('Service is temporarily unavailable. Retrying...', 'warning', 4000);
        await new Promise(resolve => setTimeout(resolve, waitTime));
        continue;
      }

      if (response.status === 401) {
        notifyToast('Your wallet session expired. Please reconnect.', 'warning', 5000);
        window.dispatchEvent(new CustomEvent('wallet_disconnected'));
      }

      // Auth failures are mapped to dedicated route states by
      // `AuthStatusListener` (inside the router). The event is dispatched for
      // both statuses before the error is thrown so a caught `ApiError` still
      // leaves the user on the right page.
      if (response.status === 401 || response.status === 403) {
        window.dispatchEvent(
          new CustomEvent('app-auth-status', {
            detail: { status: response.status, path },
          }),
        );
      }

      if (!response.ok) {
        let message = `HTTP error! status: ${response.status}`;
        let code: string | undefined;
        try {
          const errorData = await response.json();
          message = errorData.error?.message || errorData.message || errorData.error || message;
          const rawCode = errorData.error?.code ?? errorData.code;
          if (typeof rawCode === 'string') code = rawCode;
        } catch {
          try {
            const errorText = await response.text();
            message = errorText || message;
          } catch {
            // Body already consumed or unreadable — keep the default message.
          }
        }
        throw new ApiError(response.status, message, path, code);
      }

      if (response.status === 204) {
        progressDone();
        return {} as T;
      }

      const contentType = response.headers?.get('content-type');
      const isJson = (contentType && contentType.includes('application/json')) || (typeof response.json === 'function' && typeof response.text !== 'function');

      if (isJson && typeof response.json === 'function') {
        const body = await response.json() as T;
        progressDone();
        return body;
      }
      if (typeof response.text === 'function') {
        const body = await response.text();
        progressDone();
        return body as T;
      }
      if (typeof response.json === 'function') {
        const body = await response.json() as T;
        progressDone();
        return body;
      }
      progressDone();
      return {} as T;
    }
  } catch (err) {
    // Every request settles the progress counter exactly once, including body errors.
    progressError();
    // Our timeout fired (not the caller's own signal): surface a typed error.
    if (!(err instanceof ApiError) && timeoutSignal?.aborted && !init.signal?.aborted) {
      const timeoutError = new ApiTimeoutError(path, timeoutMs);
      notifyToast(formatApiErrorMessage(timeoutError), 'error', 6000);
      throw timeoutError;
    }
    throw err;
  }
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * GET with the IndexedDB offline cache (#1023), for the read endpoints listed
 * in offlineCache.ts.
 *
 * Online, the network answers and the cache is refreshed. Offline (or when the
 * request fails at the network level) the last cached copy is returned and
 * listeners are told it came from the cache, so the UI can show how stale it
 * is. HTTP errors (4xx/5xx) are never masked by cached data.
 */
async function getWithOfflineCache<T>(path: string, init?: Omit<RequestInit, 'method'>): Promise<T> {
  if (isOffline()) {
    const hit = await readCache<T>(path);
    if (hit) {
      markServedFromCache(hit);
      return hit.data;
    }
  }
  try {
    const data = await request<T>(path, { ...init, method: 'GET' });
    void writeCache(path, data);
    return data;
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    if (!(err instanceof ApiError) && !aborted) {
      const hit = await readCache<T>(path);
      if (hit) {
        markServedFromCache(hit);
        return hit.data;
      }
    }
    throw err;
  }
}

export const apiClient = {
  get: <T>(path: string, init?: Omit<RequestInit, 'method'>) =>
    isCacheablePath(path)
      ? getWithOfflineCache<T>(path, init)
      : request<T>(path, { ...init, method: 'GET' }),
    
  post: <T>(path: string, body?: unknown, init?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, {
      ...init,
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    
  delete: <T>(path: string, init?: Omit<RequestOptions, 'method'>) =>
    request<T>(path, { ...init, method: 'DELETE' }),
};

export const getStats = async (signal?: AbortSignal): Promise<NetworkStats> => {
  // The stats router is mounted at /api/stats and defines its own /stats route.
  return apiClient.get<NetworkStats>('/api/stats/stats', { signal });
};

/**
 * Token budget and LLM spend for one task (Issue #390).
 *
 * The backend scopes this to the calling wallet, so the session's public key is
 * attached via the shared auth header.
 */
export const getTaskCost = async (taskId: string): Promise<TaskCost> => {
  return apiClient.get<TaskCost>(`/api/tasks/${taskId}/cost`);
};

/** Recent watchdog alerts, newest first (Issue #379). */
export const getWatchdogAlerts = async (options: {
  limit?: number;
  unresolvedOnly?: boolean;
} = {}): Promise<AgentWatchdogAlert[]> => {
  const params = new URLSearchParams();
  if (options.limit !== undefined) params.set('limit', String(options.limit));
  if (options.unresolvedOnly) params.set('unresolvedOnly', 'true');
  const query = params.toString();
  return apiClient.get<AgentWatchdogAlert[]>(
    `/api/agent-watchdog/alerts${query ? `?${query}` : ''}`,
  );
};

/** Agents currently inside their heartbeat grace period (Issue #379). */
export const getQuarantinedAgents = async (): Promise<QuarantinedAgent[]> => {
  return apiClient.get<QuarantinedAgent[]>('/api/agent-watchdog/quarantine');
};

export interface AgentPage {
  items: AgentRecord[];
  pagination: { limit: number; nextCursor: string | null; hasNextPage: boolean };
}

export const getAgentsPage = async (cursor?: string): Promise<AgentPage> => {
  const query = new URLSearchParams({ limit: '100' });
  if (cursor) query.set('cursor', cursor);
  const response = await apiClient.get<{ data: AgentPage }>(`/api/agents?${query}`);
  return response.data;
};

/** Bounded convenience read; use getAgentsPage to traverse the registry. */
export const getAgents = async (): Promise<AgentRecord[]> => {
  return (await getAgentsPage()).items;
};

/**
 * Fetch reputation data for a single agent by id (Issue #629).
 *
 * Returns dimensions scores plus a chronological score history so the
 * reputation hook and the AgentReputationTrend chart can render without
 * importing a non-existent symbol.
 */
export const getAgentReputation = async (agentId: string, signal?: AbortSignal): Promise<import('../types/agent').AgentReputation> => {
  return apiClient.get<import('../types/agent').AgentReputation>(`/api/agents/${agentId}/reputation`, { signal });
};
