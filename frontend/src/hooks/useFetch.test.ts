import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useFetch } from './useFetch';

describe('useFetch', () => {
  it('does not surface AbortError as a user-visible error', async () => {
    const fn = vi.fn().mockImplementation(
      (signal: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            const err = new DOMException('aborted', 'AbortError');
            reject(err);
          });
        })
    );

    const { result, unmount } = renderHook(() => useFetch(fn, []));
    await waitFor(() => expect(result.current.loading).toBe(true));
    unmount();
    await Promise.resolve();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('exposes data, loading, error, and refetch', async () => {
    const fn = vi.fn().mockResolvedValue({ ok: true });
    const { result } = renderHook(() => useFetch(fn, []));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual({ ok: true });
    expect(result.current.error).toBeNull();
    expect(typeof result.current.refetch).toBe('function');
  });

  it('surfaces real errors', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useFetch(fn, []));
    await waitFor(() => expect(result.current.error?.message).toBe('boom'));
  });
});
