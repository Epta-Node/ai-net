import { apiClient } from './api'
import { keysNeedingRefresh } from './offlineCache'

/** Fired after a reconnect refresh, with the keys that were re-fetched. */
export const OFFLINE_SYNC_EVENT = 'ai-net:offline-sync'

/**
 * Re-fetch every stale cache entry, plus anything shown from the cache while
 * offline (#1023). Each successful fetch rewrites its IndexedDB entry through
 * the API client, which also notifies views showing that data. Failures are
 * ignored: the entry stays cached and is retried on the next reconnect.
 */
export async function refreshStaleCache(
  fetcher: (key: string) => Promise<unknown> = (key) => apiClient.get(key),
): Promise<string[]> {
  const keys = await keysNeedingRefresh()
  await Promise.allSettled(keys.map((key) => fetcher(key)))
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_EVENT, { detail: { keys } }))
  }
  return keys
}
