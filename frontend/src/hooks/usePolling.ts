import { useCallback, useEffect, useRef } from 'react';

export const MIN_POLL_INTERVAL_MS = 5_000;

export interface UsePollingOptions {
  clampMs?: number;
  lastFetchedAt?: number | null;
  maxStaleMs?: number;
  enabled?: boolean;
  pauseOnHidden?: boolean;
}

export function usePolling(
  fn: () => void | Promise<void>,
  intervalMs: number,
  options: UsePollingOptions = {}
): { refetchIfStale: () => void } {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const interval = Math.max(options.clampMs ?? MIN_POLL_INTERVAL_MS, intervalMs);
  const lastFetchedAtRef = useRef<number | null>(options.lastFetchedAt ?? null);

  const enabled = options.enabled !== false;

  const tick = useCallback(() => {
    lastFetchedAtRef.current = Date.now();
    void fnRef.current();
  }, []);

  const refetchIfStale = useCallback(() => {
    const last = lastFetchedAtRef.current;
    if (last === null || Date.now() - last >= (options.maxStaleMs ?? interval)) {
      tick();
    }
  }, [interval, options.maxStaleMs, tick]);

  useEffect(() => {
    if (typeof document === 'undefined' || !enabled) return;

    const pauseOnHidden = options.pauseOnHidden !== false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const start = () => {
      if (timer !== null) return;
      tick();
      timer = setInterval(() => {
        if (!pauseOnHidden || !document.hidden) tick();
      }, interval);
    };

    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };

    const onVisibility = () => {
      if (pauseOnHidden && document.hidden) {
        stop();
      } else {
        stop();
        start();
      }
    };

    if (!pauseOnHidden || !document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, interval, options.pauseOnHidden, tick]);

  return { refetchIfStale };
}

export default usePolling;
