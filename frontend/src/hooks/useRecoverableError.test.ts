import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useRecoverableError } from './useRecoverableError';

describe('useRecoverableError', () => {
  it('captures an error and clears it on retry', () => {
    const { result } = renderHook(() => useRecoverableError());
    expect(result.current).toMatchObject({ hasError: false, error: null });

    act(() => result.current.captureError(new Error('fetch failed')));
    expect(result.current.hasError).toBe(true);
    expect(result.current.error?.message).toBe('fetch failed');

    act(() => result.current.retry());
    expect(result.current).toMatchObject({ hasError: false, error: null });
  });

  it('wraps non-Error values', () => {
    const { result } = renderHook(() => useRecoverableError());
    act(() => result.current.captureError('nope'));
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.error?.message).toBe('nope');
  });
});
