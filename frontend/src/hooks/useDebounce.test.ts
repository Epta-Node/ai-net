import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDebounce, useThrottle } from './useDebounce';

describe('useDebounce', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('fires once after quiescence with the latest args', () => {
    const fn = vi.fn();
    const { result } = renderHook(() => useDebounce(fn, 300));
    result.current('a');
    result.current('b');
    result.current('c');
    vi.advanceTimersByTime(299);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('c');
  });

  it('cancel prevents a late invocation', () => {
    const fn = vi.fn();
    const { result } = renderHook(() => useDebounce(fn, 300));
    result.current('x');
    result.current.cancel();
    vi.advanceTimersByTime(500);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('useThrottle', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('caps invocations across a burst and keeps the trailing call', () => {
    const fn = vi.fn();
    const { result } = renderHook(() => useThrottle(fn, 1000));
    result.current('1');
    result.current('2');
    result.current('3');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('1');
    vi.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(2);
    expect(fn).toHaveBeenLastCalledWith('3');
  });

  it('cancel prevents the trailing invocation', () => {
    const fn = vi.fn();
    const { result } = renderHook(() => useThrottle(fn, 1000));
    result.current('1');
    result.current('2');
    result.current.cancel();
    vi.advanceTimersByTime(2000);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
