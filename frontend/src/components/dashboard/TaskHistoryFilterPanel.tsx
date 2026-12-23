import React from 'react';
import {
  TASK_STATUSES,
  XLM_SLIDER_MAX,
  type TaskHistoryQueryFilters,
  type TaskStatus,
} from '../../utils/taskHistoryQuery';
import XlmRangeSlider from './XlmRangeSlider';
import styles from './TaskHistoryFilterPanel.module.css';

export interface TaskHistoryFilterPanelProps {
  filters: TaskHistoryQueryFilters;
  onChange: (next: Partial<TaskHistoryQueryFilters>) => void;
  onReset: () => void;
}

const STATUS_LABELS: Record<TaskStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** Status checkboxes, native date range, XLM budget slider and text search. */
const TaskHistoryFilterPanel: React.FC<TaskHistoryFilterPanelProps> = ({
  filters,
  onChange,
  onReset,
}) => {
  const toggleStatus = (status: TaskStatus) => {
    const statuses = filters.statuses.includes(status)
      ? filters.statuses.filter((s) => s !== status)
      : [...filters.statuses, status];
    onChange({ statuses });
  };

  return (
    <form className={styles.panel} aria-label="Task filters" onSubmit={(e) => e.preventDefault()}>
      <label className={styles.search}>
        <span className={styles.label}>Search</span>
        <input
          type="search"
          value={filters.q}
          placeholder="Prompt or task ID"
          onChange={(e) => onChange({ q: e.target.value })}
        />
      </label>

      <fieldset className={styles.group}>
        <legend className={styles.label}>Status</legend>
        <div className={styles.checkboxes}>
          {TASK_STATUSES.map((status) => (
            <label key={status} className={styles.checkbox}>
              <input
                type="checkbox"
                checked={filters.statuses.includes(status)}
                onChange={() => toggleStatus(status)}
              />
              {STATUS_LABELS[status]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.label}>Submitted</legend>
        <div className={styles.dates}>
          <label>
            <span className={styles.srOnly}>From date</span>
            <input
              type="date"
              aria-label="From date"
              value={filters.dateFrom}
              max={filters.dateTo || undefined}
              onChange={(e) => onChange({ dateFrom: e.target.value })}
            />
          </label>
          <span aria-hidden="true">–</span>
          <label>
            <span className={styles.srOnly}>To date</span>
            <input
              type="date"
              aria-label="To date"
              value={filters.dateTo}
              min={filters.dateFrom || undefined}
              onChange={(e) => onChange({ dateTo: e.target.value })}
            />
          </label>
        </div>
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.label}>XLM budget</legend>
        <XlmRangeSlider
          min={filters.xlmMin}
          max={filters.xlmMax}
          limit={XLM_SLIDER_MAX}
          onChange={({ min, max }) => onChange({ xlmMin: min, xlmMax: max })}
        />
      </fieldset>

      <button type="button" className={styles.reset} onClick={onReset}>
        Reset filters
      </button>
    </form>
  );
};

export default TaskHistoryFilterPanel;
