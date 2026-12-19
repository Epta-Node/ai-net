import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useLocalStorage } from './useLocalStorage';

describe('useLocalStorage', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('falls back to the initial value on corrupt JSON', () => {
    window.localStorage.setItem('key', '{bad json');
    const { result } = renderHook(() => useLocalStorage('key', 'fallback'));
    expect(result.current.value).toBe('fallback');
  });

  it('writes once per state change', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { result } = renderHook(() => useLocalStorage('count', 0));
    act(() => result.current.setValue(1));
    expect(setItem).toHaveBeenCalledTimes(2);
    expect(window.localStorage.getItem('count')).toBe('1');
  });

  it('surfaces no unhandled error on quota failure', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    const { result } = renderHook(() => useLocalStorage('key', 'a'));
    expect(() => act(() => result.current.setValue('b'))).not.toThrow();
    expect(result.current.value).toBe('b');
  });
});
