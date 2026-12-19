/**
 * Task history table at `/tasks` (#1017): filter, sort, paginate, bulk-cancel
 * queued tasks and export selected rows as CSV.
 *
 * All filter, sort and page state lives in the URL, so a link reproduces the
 * view. The timeline/comparison view stays at `/tasks/history`.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, ListChecks, XCircle } from 'lucide-react';
import TaskHistoryFilterPanel from '../../components/dashboard/TaskHistoryFilterPanel';
import TaskHistoryTable from '../../components/dashboard/TaskHistoryTable';
import EmptyState from '../../components/common/EmptyState';
import { SkeletonTable } from '../../components/ui/skeleton';
import { useTaskHistoryQuery } from '../../hooks/useTaskHistoryQuery';
import { cancelQueuedTasks } from '../../services/taskHistoryService';
import {
  EMPTY_TASK_FILTERS,
  buildTaskCsv,
  parseTaskHistoryParams,
  serializeTaskHistoryParams,
  type TaskHistoryQueryFilters,
  type TaskSortKey,
  type TaskSummary,
} from '../../utils/taskHistoryQuery';
import { downloadTextFile } from '../../utils/download';
import { CSV_MIME_TYPE } from '../../utils/csv';
import styles from './TaskHistoryTablePage.module.css';

const TaskHistoryTablePage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlState = useMemo(() => parseTaskHistoryParams(searchParams), [searchParams]);
  const { filters, sort, page } = urlState;

  const writeUrl = useCallback(
    (next: Partial<typeof urlState>) => {
      setSearchParams(serializeTaskHistoryParams({ ...urlState, ...next }), { replace: true });
    },
    [setSearchParams, urlState]
  );

  // A filter change resets to page 1; the old page may no longer exist.
  const updateFilters = useCallback(
    (patch: Partial<TaskHistoryQueryFilters>) =>
      writeUrl({ filters: { ...filters, ...patch }, page: 1 }),
    [filters, writeUrl]
  );
  const resetFilters = useCallback(
    () => writeUrl({ filters: EMPTY_TASK_FILTERS, page: 1 }),
    [writeUrl]
  );
  const handleSort = useCallback(
    (key: TaskSortKey) =>
      writeUrl({
        sort: { key, dir: sort.key === key && sort.dir === 'desc' ? 'asc' : 'desc' },
      }),
    [sort, writeUrl]
  );

  const { rows, total, pageCount, loading, error, refetch } = useTaskHistoryQuery(
    filters,
    sort,
    page
  );

  // Selection survives paging, so it keeps the row data needed for export.
  const [selected, setSelected] = useState<Map<string, TaskSummary>>(new Map());
  const selectedIds = useMemo(() => new Set(selected.keys()), [selected]);
  const selectedRows = useMemo(() => Array.from(selected.values()), [selected]);
  const selectedQueued = selectedRows.filter((t) => t.status === 'queued').length;

  const toggleRow = useCallback((task: TaskSummary) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(task.taskId)) next.delete(task.taskId);
      else next.set(task.taskId, task);
      return next;
    });
  }, []);

  const toggleAllOnPage = useCallback(
    (select: boolean) => {
      setSelected((prev) => {
        const next = new Map(prev);
        for (const task of rows) {
          if (select) next.set(task.taskId, task);
          else next.delete(task.taskId);
        }
        return next;
      });
    },
    [rows]
  );

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleCancel = useCallback(async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await cancelQueuedTasks(selectedRows);
      setSelected((prev) => {
        const next = new Map(prev);
        result.cancelled.forEach((id) => next.delete(id));
        return next;
      });
      const parts = [
        `Cancelled ${result.cancelled.length} queued task${result.cancelled.length === 1 ? '' : 's'}`,
      ];
      if (result.skipped.length) parts.push(`skipped ${result.skipped.length} not queued`);
      if (result.failed.length) parts.push(`${result.failed.length} failed`);
      setNotice(`${parts.join(', ')}.`);
      refetch();
    } finally {
      setBusy(false);
    }
  }, [refetch, selectedRows]);

  const handleExport = useCallback(() => {
    const stamp = new Date()
      .toISOString()
      .replace(/\.\d{3}Z$/, '')
      .replace(/:/g, '-');
    downloadTextFile(buildTaskCsv(selectedRows), `tasks-${stamp}.csv`, CSV_MIME_TYPE);
  }, [selectedRows]);

  const showSkeleton = loading && rows.length === 0;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Tasks</h1>
          <p className={styles.subtitle} aria-live="polite">
            {loading ? 'Loading…' : `${total} task${total === 1 ? '' : 's'}`}
          </p>
        </div>
      </header>

      <TaskHistoryFilterPanel filters={filters} onChange={updateFilters} onReset={resetFilters} />

      <div className={styles.toolbar} role="toolbar" aria-label="Bulk actions">
        <span className={styles.selectionCount}>
          <ListChecks size={16} aria-hidden="true" /> {selected.size} selected
        </span>
        <button
          type="button"
          className={styles.action}
          onClick={handleCancel}
          disabled={busy || selectedQueued === 0}
          title={selectedQueued === 0 ? 'Only queued tasks can be cancelled' : undefined}
        >
          <XCircle size={16} aria-hidden="true" /> Cancel selected
        </button>
        <button
          type="button"
          className={styles.action}
          onClick={handleExport}
          disabled={selected.size === 0}
        >
          <Download size={16} aria-hidden="true" /> Export selected as CSV
        </button>
        {selected.size > 0 && (
          <button type="button" className={styles.link} onClick={() => setSelected(new Map())}>
            Clear selection
          </button>
        )}
      </div>

      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}

      {error && (
        <div className={styles.error} role="alert">
          <span>Failed to load tasks: {error}</span>
          <button type="button" className={styles.action} onClick={refetch}>
            Retry
          </button>
        </div>
      )}

      {showSkeleton ? (
        <SkeletonTable rows={8} columns={5} data-testid="task-history-table-skeleton" />
      ) : rows.length === 0 && !error ? (
        <EmptyState
          title="No tasks match these filters"
          description="Try widening the filters or reset them."
        />
      ) : (
        <TaskHistoryTable
          rows={rows}
          selectedIds={selectedIds}
          onToggleRow={toggleRow}
          onToggleAllOnPage={toggleAllOnPage}
          sort={sort}
          onSort={handleSort}
        />
      )}

      <nav className={styles.pagination} aria-label="Pagination">
        <button
          type="button"
          className={styles.action}
          onClick={() => writeUrl({ page: page - 1 })}
          disabled={page <= 1 || loading}
        >
          Previous
        </button>
        <span>
          Page {page} of {pageCount}
        </span>
        <button
          type="button"
          className={styles.action}
          onClick={() => writeUrl({ page: page + 1 })}
          disabled={page >= pageCount || loading}
        >
          Next
        </button>
      </nav>
    </div>
  );
};

export default TaskHistoryTablePage;
