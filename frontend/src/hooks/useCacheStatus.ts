import { useEffect, useState } from 'react'
import { CACHE_EVENT, type CacheEventDetail } from '../services/offlineCache'

export interface CacheStatus {
  /** When the data on screen was last fetched from the network. */
  updatedAt: number | null
  /** Whether the data on screen came from the offline cache. */
  fromCache: boolean
  /**
   * Sticky: true once cached data has been shown in this view. Keeps the
   * "Last updated" label on screen after reconnecting, where it resets to
   * "just now" when the refresh lands.
   */
  hasUsedCache: boolean
}

/**
 * Freshness of the cached response(s) whose key matches `match` (#1023).
 * Driven by the events offlineCache emits on every read-from-cache and write.
 */
export function useCacheStatus(match: (key: string) => boolean): CacheStatus {
  const [status, setStatus] = useState<CacheStatus>({ updatedAt: null, fromCache: false, hasUsedCache: false })

  useEffect(() => {
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<CacheEventDetail>).detail
      if (!detail || !match(detail.key)) return
      setStatus((prev) => ({
        updatedAt: detail.updatedAt,
        fromCache: detail.fromCache,
        hasUsedCache: prev.hasUsedCache || detail.fromCache,
      }))
    }
    window.addEventListener(CACHE_EVENT, onEvent)
    return () => window.removeEventListener(CACHE_EVENT, onEvent)
    // `match` is expected to be a stable module-level predicate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return status
}
