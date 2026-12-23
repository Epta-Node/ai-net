import { useEffect, useState } from 'react';

/**
 * Returns `value` once it has stopped changing for `delayMs`.
 *
 * Changes are detected by `key` (defaults to `JSON.stringify(value)`), so a
 * caller passing a fresh-but-equal object each render does not restart the
 * timer. The first render returns `value` immediately.
 */
export function useDebouncedValue<T>(
  value: T,
  delayMs: number,
  key: string = JSON.stringify(value)
): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
    // `value` is captured through `key`; listing it would restart the timer
    // on every render for callers that build the object inline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, delayMs]);

  return debounced;
}
