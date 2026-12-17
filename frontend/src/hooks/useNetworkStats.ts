// src/hooks/useNetworkStats.ts
import { useEffect } from 'react';
import { getStats } from '../services/api';
import { CACHE_EVENT, readCache, type CacheEventDetail } from '../services/offlineCache';
import type { NetworkStats } from '../types/api';
import { useFetch } from './useFetch';

export type { NetworkStats };

/** Same cadence as wallet balance polling, so new tasks show up within ~30s. */
export const NETWORK_STATS_REFRESH_MS = 30_000;

/** Offline-cache key of the stats response (#1023). */
export const NETWORK_STATS_CACHE_KEY = '/api/stats/stats';
export const isNetworkStatsKey = (key: string) => key === NETWORK_STATS_CACHE_KEY;

export const useNetworkStats = () => {
  const { data, error, loading, refetch } = useFetch<NetworkStats>(
    (signal) => getStats(signal),
    []
  );

  // Stale-while-revalidate (#1023): paint the last cached stats immediately
  // while the network request is in flight, and pick up the refreshed copy the
  // background sync writes after a reconnect.
  useEffect(() => {
    let cancelled = false;
    void readCache<NetworkStats>(NETWORK_STATS_CACHE_KEY).then((hit) => {
      if (!cancelled && hit) setData((current) => current ?? hit.data);
    });
    const onCache = (event: Event) => {
      const detail = (event as CustomEvent<CacheEventDetail<NetworkStats>>).detail;
      if (detail && isNetworkStatsKey(detail.key) && !detail.fromCache) {
        setData(detail.data);
        setError(null);
      }
    };
    window.addEventListener(CACHE_EVENT, onCache);
    return () => {
      cancelled = true;
      window.removeEventListener(CACHE_EVENT, onCache);
    };
  }, []);

  useEffect(() => {
    const onFocus = () => refetch();
    window.addEventListener('focus', onFocus);
    const interval = setInterval(refetch, NETWORK_STATS_REFRESH_MS);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(interval);
    };
  }, [refetch]);

  return { data, loading, error, retry: refetch };
};
