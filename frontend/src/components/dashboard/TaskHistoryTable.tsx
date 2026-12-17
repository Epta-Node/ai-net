import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import type { TaskSort, TaskSortKey, TaskSummary } from '../../utils/taskHistoryQuery';
import styles from './TaskHistoryTable.module.css';

export interface TaskHistoryTableProps {
  rows: TaskSummary[];
  selectedIds: ReadonlySet<string>;
  onToggleRow: (task: TaskSummary) => void;
  /** Select (or clear) exactly the rows on the current page. */
  onToggleAllOnPage: (select: boolean) => void;
  sort: TaskSort;
  onSort: (key: TaskSortKey) => void;
}

const SORTABLE: Array<{ key: TaskSortKey; label: string }> = [
  { key: 'createdAt', label: 'Submitted' },
  { key: 'status', label: 'Status' },
  { key: 'xlmSpent', label: 'XLM spent' },
];

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

const TaskHistoryTable: React.FC<TaskHistoryTableProps> = ({
  rows,
  selectedIds,
  onToggleRow,
  onToggleAllOnPage,
  sort,
  onSort,
}) => {
  const selectedOnPage = rows.filter((r) => selectedIds.has(r.taskId)).length;
  const allSelected = rows.length > 0 && selectedOnPage === rows.length;
  const someSelected = selectedOnPage > 0 && !allSelected;

  const selectAllRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected;
  }, [someSelected]);

  const header = (key: TaskSortKey, label: string) => {
    const active = sort.key === key;
    const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
    return (
      <th key={key} aria-sort={ariaSort} scope="col">
        <button type="button" className={styles.sortButton} onClick={() => onSort(key)}>
          {label}
          <span aria-hidden="true" className={styles.sortIcon}>
            {active ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}
          </span>
        </button>
      </th>
    );
  };

  return (
    <div className={styles.wrapper}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col" className={styles.checkCell}>
              <input
                ref={selectAllRef}
                type="checkbox"
                aria-label="Select all on this page"
                checked={allSelected}
                disabled={rows.length === 0}
                onChange={(e) => onToggleAllOnPage(e.target.checked)}
              />
            </th>
            <th scope="col">Prompt</th>
            {SORTABLE.map(({ key, label }) => header(key, label))}
          </tr>
        </thead>
        <tbody>
          {rows.map((task) => {
            const selected = selectedIds.has(task.taskId);
            return (
              <tr key={task.taskId} data-testid="task-history-row" aria-selected={selected}>
                <td className={styles.checkCell}>
                  <input
                    type="checkbox"
                    aria-label={`Select task ${task.taskId}`}
                    checked={selected}
                    onChange={() => onToggleRow(task)}
                  />
                </td>
                <td className={styles.prompt}>
                  <Link to={`/tasks/${encodeURIComponent(task.taskId)}`} title={task.prompt}>
                    {task.prompt || task.taskId}
                  </Link>
                </td>
                <td>{formatDate(task.createdAt)}</td>
                <td>
                  <span className={`${styles.status} ${styles[task.status] ?? ''}`}>
                    {task.status}
                  </span>
                </td>
                <td className={styles.number}>{task.xlmSpent.toFixed(2)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default TaskHistoryTable;
