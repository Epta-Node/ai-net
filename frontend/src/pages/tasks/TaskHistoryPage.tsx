import React, { useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { History, ArrowLeftRight, X } from 'lucide-react';
import {
  useTaskHistory,
  filtersFromSearchParams,
  filtersToSearchParams,
  type TaskHistoryFilters,
} from '../../hooks/useTaskHistory';
import { TaskFilterBar } from '../../components/tasks/TaskFilterBar';
import { TaskTimeline } from '../../components/tasks/TaskTimeline';
import { TaskComparison } from '../../components/tasks/TaskComparison';
import { Skeleton, SkeletonCard, SkeletonTable } from '../../components/common/Skeleton';
import styles from './TaskHistoryPage.module.css';
import { LastUpdated } from '../../components/offline/LastUpdated';

/** Offline-cache keys of the wallet task list (#1023). */
const isTaskListKey = (key: string) => /^\/api\/wallets\/[^/]+\/tasks(\?|$)/.test(key);

/**
 * Context-aware skeleton that mirrors the task history page layout so there is
 * no layout shift between the loading and loaded states.
 */
export const TaskHistoryPageSkeleton: React.FC = () => (
  <div
    className={styles.page}
    data-testid="task-history-skeleton"
    aria-busy="true"
    aria-label="Loading task history"
  >
    {/* Header skeleton */}
    <div className={styles.header}>
      <div className={styles.headerLeft}>
        <Skeleton variant="circular" width={22} height={22} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          <Skeleton width="8rem" height="1.5rem" />
          <Skeleton width="6rem" height="0.75rem" />
        </div>
      </div>
    </div>

    {/* Filter bar skeleton */}
    <SkeletonCard
      style={{ marginBottom: '1rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap' as const }}
    >
      <Skeleton variant="pill" width="6rem" height="2rem" />
      <Skeleton variant="pill" width="8rem" height="2rem" />
      <Skeleton variant="pill" width="7rem" height="2rem" />
      <Skeleton variant="pill" width="9rem" height="2rem" />
    </SkeletonCard>

    {/* Timeline skeleton */}
    <SkeletonTable rows={6} columns={5} />
  </div>
);

const TaskHistoryPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  // Derive filters from URL so the view is shareable / bookmarkable
  const filters = useMemo(() => filtersFromSearchParams(searchParams), [searchParams]);

  const updateFilters = useCallback(
    (next: Partial<TaskHistoryFilters>) => {
      const merged = { ...filters, ...next };
      setSearchParams(filtersToSearchParams(merged), { replace: true });
    },
    [filters, setSearchParams]
  );

  const resetFilters = useCallback(() => {
    setSearchParams({}, { replace: true });
  }, [setSearchParams]);

  const {
    allTasks,
    filteredTasks,
    loading,
    error,
    refetch,
    hasNextPage,
    loadMore,
    selectedIds,
    toggleSelect,
    clearSelection,
    isComparing,
    availableAgentTypes,
  } = useTaskHistory(filters, updateFilters, resetFilters);

  // Resolve the two selected tasks for the comparison panel
  const taskA = useMemo(
    () => allTasks.find((t) => (t.taskId || t.id) === selectedIds[0]) ?? null,
    [allTasks, selectedIds]
  );
  const taskB = useMemo(
    () => allTasks.find((t) => (t.taskId || t.id) === selectedIds[1]) ?? null,
    [allTasks, selectedIds]
  );

  const hasFilters =
    filters.status !== 'all' ||
    filters.agentType !== 'all' ||
    !!filters.dateFrom ||
    !!filters.dateTo ||
    !!filters.search;

  // Show skeleton on initial load (no data yet)
  if (loading && allTasks.length === 0) {
    return <TaskHistoryPageSkeleton />;
  }

  // #879: empty state when user has no task history. Keep errors visible:
  // a failed first load has zero tasks too, and must show the retryable error
  // state rather than pretending the history is empty.
  if (!loading && allTasks.length === 0 && !error) {
    return (
      <div className={styles.page}>
        <div style={{ padding: '4rem 0', textAlign: 'center' }}>
          <History size={48} style={{ opacity: 0.3, marginBottom: 16 }} />
          <h2 style={{ marginBottom: 8 }}>No task history yet</h2>
          <p style={{ color: 'var(--color-text-muted)', marginBottom: 24 }}>
            Run your first agent task to see results here.
          </p>
          <a
            href="/tasks/new"
            style={{ textDecoration: 'underline', color: 'var(--color-primary)' }}
          >
            Create a new task
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      {/* Page header */}
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <History size={22} className={styles.headerIcon} aria-hidden="true" />
          <div>
            <h1 className={styles.title}>Task History</h1>
            {/* #1017: filterable, bulk-actionable table of the same tasks. */}
            <Link to="/tasks" className={styles.subtitle}>
              Table view with bulk actions →
            </Link>
            <p className={styles.subtitle}>
              {loading
                ? 'Loading…'
                : `${filteredTasks.length} of ${allTasks.length} task${
                    allTasks.length === 1 ? '' : 's'
                  }`}
            </p>
            <LastUpdated match={isTaskListKey} />
          </div>
        </div>

        {/* Comparison hint / banner */}
        {(selectedIds[0] !== null || selectedIds[1] !== null) && (
          <div className={styles.selectionBanner} role="status">
            <ArrowLeftRight size={15} aria-hidden="true" />
            <span>
              {selectedIds[0] !== null && selectedIds[1] !== null
                ? 'Ready to compare — click Compare'
                : `${selectedIds[0] !== null || selectedIds[1] !== null ? 1 : 0} of 2 tasks selected`}
            </span>

            {isComparing && (
              <button
                type="button"
                className={styles.compareBtn}
                onClick={() => {
                  /* comparison panel opens automatically when isComparing && taskA && taskB */
                }}
                aria-label="View comparison panel"
              >
                Compare
              </button>
            )}

            <button
              type="button"
              className={styles.clearBtn}
              onClick={clearSelection}
              aria-label="Clear selection"
            >
              <X size={13} />
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Error state */}
      {error && !loading && (
        <div className={styles.errorBox} role="alert">
          <p>Failed to load task history: {error}</p>
          <button type="button" className={styles.retryButton} onClick={refetch}>
            Retry
          </button>
        </div>
      )}

      {/* Filter bar */}
      <TaskFilterBar
        filters={filters}
        availableAgentTypes={availableAgentTypes}
        onChange={updateFilters}
        onReset={resetFilters}
        onRefresh={refetch}
        totalCount={allTasks.length}
        filteredCount={filteredTasks.length}
      />

      {/* Timeline */}
      <TaskTimeline
        tasks={filteredTasks}
        loading={loading}
        selectedIds={selectedIds}
        onToggleSelect={toggleSelect}
        isComparing={isComparing}
        hasFilters={hasFilters}
      />

      {hasNextPage && (
        <div className={styles.loadMoreContainer}>
          <button
            type="button"
            className={styles.loadMoreButton}
            onClick={loadMore}
            disabled={loading}
          >
            {loading ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}

      {/* Comparison panel — shown when both tasks selected */}
      {isComparing && taskA && taskB && (
        <TaskComparison taskA={taskA} taskB={taskB} onClose={clearSelection} />
      )}
    </div>
  );
};

export default TaskHistoryPage;
