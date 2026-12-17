import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useMediaQuery } from './useMediaQuery';

type Listener = (e: MediaQueryListEvent) => void;

/** A matchMedia double whose matches can be flipped from the test. */
function installFakeMatchMedia(initial: Record<string, boolean>) {
  const state = { ...initial };
  const listeners = new Map<string, Set<Listener>>();

  const matchMedia = vi.fn((query: string) => {
    const set = listeners.get(query) ?? new Set<Listener>();
    listeners.set(query, set);
    return {
      get matches() {
        return state[query] ?? false;
      },
      media: query,
      onchange: null,
      addEventListener: vi.fn((_: string, l: Listener) => set.add(l)),
      removeEventListener: vi.fn((_: string, l: Listener) => set.delete(l)),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    };
  });

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: matchMedia,
  });

  return {
    matchMedia,
    listenerCount: (query: string) => listeners.get(query)?.size ?? 0,
    set(query: string, matches: boolean) {
      state[query] = matches;
      listeners.get(query)?.forEach((l) => l({ matches, media: query } as MediaQueryListEvent));
    },
  };
}

describe('useMediaQuery', () => {
  const QUERY = '(max-width: 1023px)';
  let original: typeof window.matchMedia;

  beforeEach(() => {
    original = window.matchMedia;
  });

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: original,
    });
  });

  it('returns true when the query matches', () => {
    installFakeMatchMedia({ [QUERY]: true });
    const { result } = renderHook(() => useMediaQuery(QUERY));
    expect(result.current).toBe(true);
  });

  it('returns false when the query does not match', () => {
    installFakeMatchMedia({ [QUERY]: false });
    const { result } = renderHook(() => useMediaQuery(QUERY));
    expect(result.current).toBe(false);
  });

  it('updates when the media query fires a change event, in both directions', () => {
    const fake = installFakeMatchMedia({ [QUERY]: false });
    const { result } = renderHook(() => useMediaQuery(QUERY));

    act(() => fake.set(QUERY, true));
    expect(result.current).toBe(true);

    act(() => fake.set(QUERY, false));
    expect(result.current).toBe(false);
  });

  it('removes its listener on unmount', () => {
    const fake = installFakeMatchMedia({ [QUERY]: false });
    const { unmount } = renderHook(() => useMediaQuery(QUERY));
    expect(fake.listenerCount(QUERY)).toBe(1);

    unmount();
    expect(fake.listenerCount(QUERY)).toBe(0);
  });

  it('swaps listeners and re-reads the match when the query changes', () => {
    const other = '(min-width: 1200px)';
    const fake = installFakeMatchMedia({ [QUERY]: false, [other]: true });
    const { result, rerender } = renderHook(({ q }) => useMediaQuery(q), {
      initialProps: { q: QUERY },
    });
    expect(result.current).toBe(false);

    rerender({ q: other });
    expect(result.current).toBe(true);
    expect(fake.listenerCount(QUERY)).toBe(0);
    expect(fake.listenerCount(other)).toBe(1);
  });

  describe('without matchMedia (SSR / legacy environments)', () => {
    beforeEach(() => {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: undefined,
      });
    });

    it('falls back to false by default instead of throwing', () => {
      const { result } = renderHook(() => useMediaQuery(QUERY));
      expect(result.current).toBe(false);
    });

    it('honours an explicit default value', () => {
      const { result } = renderHook(() => useMediaQuery(QUERY, true));
      expect(result.current).toBe(true);
    });
  });
});
