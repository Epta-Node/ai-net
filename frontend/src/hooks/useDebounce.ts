import { useCallback, useEffect, useRef } from 'react';

export interface Debounced<T extends (...args: any[]) => void> {
  (...args: Parameters<T>): void;
  cancel: () => void;
}

export function useDebounce<T extends (...args: any[]) => void>(fn: T, delayMs: number): Debounced<T> {
  const fnRef = useRef(fn);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  fnRef.current = fn;

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const debounced = useCallback(
    (...args: Parameters<T>) => {
      cancel();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        fnRef.current(...args);
      }, delayMs);
    },
    [cancel, delayMs]
  ) as Debounced<T>;

  debounced.cancel = cancel;

  useEffect(() => cancel, [cancel]);

  return debounced;
}

export function useThrottle<T extends (...args: any[]) => void>(fn: T, intervalMs: number): Debounced<T> {
  const fnRef = useRef(fn);
  const lastRunRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trailingArgsRef = useRef<Parameters<T> | null>(null);
  fnRef.current = fn;

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    trailingArgsRef.current = null;
  }, []);

  const throttle = useCallback(
    (...args: Parameters<T>) => {
      const now = Date.now();
      const remaining = intervalMs - (now - lastRunRef.current);
      if (remaining <= 0) {
        lastRunRef.current = now;
        fnRef.current(...args);
        return;
      }
      trailingArgsRef.current = args;
      if (timerRef.current === null) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          const trailing = trailingArgsRef.current;
          trailingArgsRef.current = null;
          if (trailing) {
            lastRunRef.current = Date.now();
            fnRef.current(...trailing);
          }
        }, remaining);
      }
    },
    [intervalMs]
  ) as Debounced<T>;

  throttle.cancel = cancel;

  useEffect(() => cancel, [cancel]);

  return throttle;
}
