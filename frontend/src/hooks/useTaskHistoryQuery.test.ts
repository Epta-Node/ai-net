import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTaskHistoryQuery } from './useTaskHistoryQuery';
import {
  DEFAULT_TASK_SORT,
  EMPTY_TASK_FILTERS,
  type TaskHistoryQueryFilters,
} from '../utils/taskHistoryQuery';

const fetchTaskPage = vi.fn();
vi.mock('../services/taskHistoryService', () => ({
  fetchTaskPage: (...args: unknown[]) => fetchTaskPage(...args),
}));

const page = (tasks: unknown[] = [], total = tasks.length) => ({
  tasks,
  total,
  page: 1,
  pageSize: 20,
});

describe('useTaskHistoryQuery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchTaskPage.mockReset();
    fetchTaskPage.mockResolvedValue(page());
  });
  afterEach(() => vi.useRealTimers());

  it('does not fire a request per keystroke; one request after the 300ms debounce', async () => {
    const { rerender } = renderHook(
      ({ filters }: { filters: TaskHistoryQueryFilters }) =>
        useTaskHistoryQuery(filters, DEFAULT_TASK_SORT, 1),
      { initialProps: { filters: EMPTY_TASK_FILTERS } }
    );
    await act(async () => {});
    expect(fetchTaskPage).toHaveBeenCalledTimes(1); // initial load

    for (const q of ['l', 'li', 'liq', 'liqu']) {
      rerender({ filters: { ...EMPTY_TASK_FILTERS, q } });
      await act(async () => {
        vi.advanceTimersByTime(100);
      });
    }
    expect(fetchTaskPage).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(fetchTaskPage).toHaveBeenCalledTimes(2);
    expect(fetchTaskPage).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'liqu' }));
  });

  it('fetches immediately on sort and page changes', async () => {
    const { rerender } = renderHook(
      ({ p, dir }: { p: number; dir: 'asc' | 'desc' }) =>
        useTaskHistoryQuery(EMPTY_TASK_FILTERS, { key: 'createdAt', dir }, p),
      { initialProps: { p: 1, dir: 'desc' as 'asc' | 'desc' } }
    );
    await act(async () => {});
    rerender({ p: 2, dir: 'desc' });
    await act(async () => {});
    rerender({ p: 2, dir: 'asc' });
    await act(async () => {});
    expect(fetchTaskPage).toHaveBeenCalledTimes(3);
    expect(fetchTaskPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, sort: { key: 'createdAt', dir: 'asc' } })
    );
  });

  it('sends a single selected status to the API and filters the rest client-side', async () => {
    fetchTaskPage.mockResolvedValue(
      page([
        {
          taskId: 'a',
          prompt: '',
          status: 'completed',
          xlmSpent: 1,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '',
        },
        {
          taskId: 'b',
          prompt: '',
          status: 'failed',
          xlmSpent: 1,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '',
        },
      ])
    );
    const { result } = renderHook(() =>
      useTaskHistoryQuery({ ...EMPTY_TASK_FILTERS, statuses: ['completed'] }, DEFAULT_TASK_SORT, 1)
    );
    await act(async () => {});
    expect(fetchTaskPage).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }));
    expect(result.current.rows.map((r) => r.taskId)).toEqual(['a']);
  });

  it('surfaces request errors', async () => {
    fetchTaskPage.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() =>
      useTaskHistoryQuery(EMPTY_TASK_FILTERS, DEFAULT_TASK_SORT, 1)
    );
    await act(async () => {});
    expect(result.current.error).toBe('boom');
    expect(result.current.loading).toBe(false);
  });
});
