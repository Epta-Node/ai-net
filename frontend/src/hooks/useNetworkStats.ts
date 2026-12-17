// src/hooks/useNetworkStats.ts
import { useEffect } from 'react';
import { getStats } from '../services/api';
import type { NetworkStats } from '../types/api';
import { useFetch } from './useFetch';

export type { NetworkStats };

/** Same cadence as wallet balance polling, so new tasks show up within ~30s. */
export const NETWORK_STATS_REFRESH_MS = 30_000;

export const useNetworkStats = () => {
  const { data, error, loading, refetch } = useFetch<NetworkStats>(
    (signal) => getStats(signal),
    []
  );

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
