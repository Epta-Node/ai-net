import { useEffect, useState } from 'react';

const canMatchMedia = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function';

/**
 * Subscribes to a CSS media query and returns whether it currently matches.
 *
 * SSR-safe: with no `window` (or no `matchMedia`) it returns `defaultValue`
 * instead of throwing, and re-syncs with the real match once mounted in a
 * browser. The `change` listener is removed on unmount and whenever `query`
 * changes.
 */
export function useMediaQuery(query: string, defaultValue = false): boolean {
  const [matches, setMatches] = useState<boolean>(() =>
    canMatchMedia() ? window.matchMedia(query).matches : defaultValue
  );

  useEffect(() => {
    if (!canMatchMedia()) {
      setMatches(defaultValue);
      return;
    }

    const mql = window.matchMedia(query);
    const handler = (e: MediaQueryListEvent) => setMatches(e.matches);
    mql.addEventListener('change', handler);

    // The query may have changed since the initial state was computed.
    setMatches(mql.matches);

    return () => mql.removeEventListener('change', handler);
  }, [query, defaultValue]);

  return matches;
}
