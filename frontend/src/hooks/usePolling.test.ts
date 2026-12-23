import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePolling, MIN_POLL_INTERVAL_MS } from './usePolling';

describe('usePolling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });
  afterEach(() => vi.useRealTimers());

  it('clamps the interval to the minimum', () => {
    const fn = vi.fn();
    renderHook(() => usePolling(fn, 100));
    expect(fn).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(MIN_POLL_INTERVAL_MS - 1));
    expect(fn).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('pauses while hidden and resumes with one immediate tick on focus', () => {
    const fn = vi.fn();
    renderHook(() => usePolling(fn, MIN_POLL_INTERVAL_MS));
    expect(fn).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    act(() => vi.advanceTimersByTime(MIN_POLL_INTERVAL_MS * 3));
    expect(fn).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('refetchIfStale fires only past the stale window', () => {
    const fn = vi.fn();
    const { result } = renderHook(() => usePolling(fn, MIN_POLL_INTERVAL_MS, { maxStaleMs: 1000 }));
    act(() => vi.advanceTimersByTime(999));
    act(() => result.current.refetchIfStale());
    expect(fn).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1));
    act(() => result.current.refetchIfStale());
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
