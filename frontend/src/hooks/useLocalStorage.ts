import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseLocalStorageResult<T> {
  value: T;
  setValue: (value: T | ((prev: T) => T)) => void;
}

export function useLocalStorage<T>(
  key: string,
  initial: T,
  isValid?: (value: unknown) => value is T
): UseLocalStorageResult<T> {
  const [value, setValueState] = useState<T>(() => {
    if (typeof window === 'undefined') return initial;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null) return initial;
      const parsed = JSON.parse(raw) as unknown;
      return isValid && !isValid(parsed) ? initial : (parsed as T);
    } catch {
      return initial;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Quota or privacy-mode failures are non-fatal; keep the in-memory value.
    }
  }, [key, value]);

  const setValue = useCallback((next: T | ((prev: T) => T)) => {
    setValueState((prev) => (typeof next === 'function' ? (next as (p: T) => T)(prev) : next));
  }, []);

  return { value, setValue };
}

export default useLocalStorage;
