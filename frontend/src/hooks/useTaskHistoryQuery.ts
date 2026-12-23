/**
 * Data hook for the task history table (#1017).
 *
 * The issue calls this `useTaskHistory(filters, sort, page)`; that name is
 * already taken by the timeline/comparison hook behind `/tasks/history`
 * (#816), whose signature and tests other code relies on.
 *
 * Filter changes are debounced (300 ms by default) so typing into the search
 * box issues one request, not one per keystroke. Sort and page changes fetch
 * immediately. Filters the API cannot express are applied to the fetched page.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchTaskPage } from '../services/taskHistoryService';
import {
  TASK_HISTORY_PAGE_SIZE,
  sortTasks,
  taskMatchesQuery,
  type TaskHistoryQueryFilters,
  type TaskSort,
  type TaskSummary,
} from '../utils/taskHistoryQuery';
import { useDebouncedValue } from './useDebouncedValue';

export const TASK_FILTER_DEBOUNCE_MS = 300;

export interface UseTaskHistoryQueryOptions {
  pageSize?: number;
  debounceMs?: number;
}

export interface UseTaskHistoryQueryResult {
  /** Rows on the current page after client-side filtering and sorting. */
  rows: TaskSummary[];
  /** Total matching tasks reported by the API. */
  total: number;
  pageCount: number;
  loading: boolean;
  error: string | null;
  /** True while a filter change is waiting out the debounce window. */
  isDebouncing: boolean;
  refetch: () => void;
}

export function useTaskHistoryQuery(
  filters: TaskHistoryQueryFilters,
  sort: TaskSort,
  page: number,
  options: UseTaskHistoryQueryOptions = {}
): UseTaskHistoryQueryResult {
  const pageSize = options.pageSize ?? TASK_HISTORY_PAGE_SIZE;
  const debounceMs = options.debounceMs ?? TASK_FILTER_DEBOUNCE_MS;

  const filtersKey = JSON.stringify(filters);
  const debouncedFilters = useDebouncedValue(filters, debounceMs, filtersKey);
  const debouncedKey = JSON.stringify(debouncedFilters);

  const [serverRows, setServerRows] = useState<TaskSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const requestSeq = useRef(0);

  useEffect(() => {
    const seq = ++requestSeq.current;
    const singleStatus =
      debouncedFilters.statuses.length === 1 ? debouncedFilters.statuses[0] : undefined;

    setLoading(true);
    setError(null);
    fetchTaskPage({
      page,
      pageSize,
      status: singleStatus,
      q: debouncedFilters.q.trim() || undefined,
      sort,
    })
      .then((result) => {
        if (seq !== requestSeq.current) return; // a newer request superseded this one
        setServerRows(result.tasks);
        setTotal(result.total);
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current) return;
        setServerRows([]);
        setTotal(0);
        setError(err instanceof Error ? err.message : 'Failed to load tasks');
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false);
      });
    // `debouncedKey` stands in for `debouncedFilters`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedKey, sort.key, sort.dir, page, pageSize, reloadToken]);

  const rows = useMemo(
    () =>
      sortTasks(
        serverRows.filter((t) => taskMatchesQuery(t, debouncedFilters)),
        sort
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [serverRows, debouncedKey, sort.key, sort.dir]
  );

  const refetch = useCallback(() => setReloadToken((n) => n + 1), []);

  return {
    rows,
    total,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    loading,
    error,
    isDebouncing: filtersKey !== debouncedKey,
    refetch,
  };
}
