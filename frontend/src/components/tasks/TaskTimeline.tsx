import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatDate, formatDecimal, formatTime } from '../../utils/format';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  AlertCircle,
  Copy,
  Download,
  Play,
} from 'lucide-react';
import type { TaskResponse } from '../../types/api';
import {
  getTaskDuration,
  getTaskCost,
  getTaskAgentTypes,
  formatDuration,
} from '../../hooks/useTaskHistory';
import styles from './TaskTimeline.module.css';
import { Skeleton, SkeletonCard } from '../common/Skeleton';

// ─── Agent icon colours ───────────────────────────────────────────────────────

const AGENT_COLORS: Record<string, string> = {
  research: 'var(--agent-research)',
  risk: 'var(--agent-risk)',
  coding: 'var(--agent-coding)',
  design: 'var(--agent-design)',
  report: 'var(--agent-report)',
};

const AGENT_SURFACES: Record<string, string> = {
  research: 'var(--agent-research-surface)',
  risk: 'var(--agent-risk-surface)',
  coding: 'var(--agent-coding-surface)',
  design: 'var(--agent-design-surface)',
  report: 'var(--agent-report-surface)',
};

const AGENT_BORDERS: Record<string, string> = {
  research: 'var(--agent-research-border)',
  risk: 'var(--agent-risk-border)',
  coding: 'var(--agent-coding-border)',
  design: 'var(--agent-design-border)',
  report: 'var(--agent-report-border)',
};

const AGENT_ABBR: Record<string, string> = {
  research: 'RE',
  risk: 'RI',
  coding: 'CO',
  design: 'DE',
  report: 'RP',
};

// ─── Status helpers ───────────────────────────────────────────────────────────

interface StatusMeta {
  icon: React.ReactNode;
  dotClass: string;
  badgeClass: string;
  label: string;
}

function getStatusMeta(status: TaskResponse['status']): StatusMeta {
  switch (status) {
    case 'completed':
      return {
        icon: <CheckCircle2 size={14} />,
        dotClass: styles.dotCompleted,
        badgeClass: styles.badgeCompleted,
        label: 'Completed',
      };
    case 'failed':
      return {
        icon: <XCircle size={14} />,
        dotClass: styles.dotFailed,
        badgeClass: styles.badgeFailed,
        label: 'Failed',
      };
    case 'running':
      return {
        icon: <Loader2 size={14} className={styles.spinIcon} />,
        dotClass: styles.dotRunning,
        badgeClass: styles.badgeRunning,
        label: 'Running',
      };
    default:
      return {
        icon: <Clock size={14} />,
        dotClass: styles.dotPending,
        badgeClass: styles.badgePending,
        label: 'Pending',
      };
  }
}

// ─── Execution bar ────────────────────────────────────────────────────────────

interface ExecutionBarProps {
  task: TaskResponse;
}

const ExecutionBar: React.FC<ExecutionBarProps> = ({ task }) => {
  if (!task.dag || task.dag.length === 0) return null;

  const total = task.dag.length;
  const width = 100 / total;

  return (
    <div className={styles.execBar} role="img" aria-label="Node execution status breakdown">
      {task.dag.map((node, i) => {
        let cls = styles.execSegmentPending;
        if (node.status === 'completed') cls = styles.execSegmentCompleted;
        else if (node.status === 'running') cls = styles.execSegmentRunning;
        else if (node.status === 'failed') cls = styles.execSegmentFailed;

        return (
          <div
            key={node.nodeId || i}
            className={`${styles.execSegment} ${cls}`}
            style={{ width: `${width}%` }}
            title={`${node.agentType || node.nodeId}: ${node.status}`}
          />
        );
      })}
    </div>
  );
};

// ─── Single timeline entry ────────────────────────────────────────────────────

interface TimelineEntryProps {
  task: TaskResponse;
  isSelected: boolean;
  selectionIndex: 0 | 1 | null;
  onToggleSelect: (id: string) => void;
  isComparing: boolean;
}

const TimelineEntry: React.FC<TimelineEntryProps> = ({
  task,
  isSelected,
  selectionIndex,
  onToggleSelect,
  isComparing,
}) => {
  const navigate = useNavigate();
  const { i18n } = useTranslation();
  const [errorExpanded, setErrorExpanded] = useState(false);
  const [showActions, setShowActions] = useState(false);

  const taskId = task.taskId || task.id || '';
  const meta = getStatusMeta(task.status);
  const duration = getTaskDuration(task);
  const cost = getTaskCost(task);
  const agentTypes = getTaskAgentTypes(task);
  const hasFailed = task.status === 'failed';

  // Find error details from the DAG
  const failedNodes = task.dag?.filter((n) => n.status === 'failed') ?? [];

  const date = new Date(task.createdAt);
  const dateStr = formatDate(date, i18n.language, { month: 'short', day: 'numeric' });
  const timeStr = formatTime(date, i18n.language, { hour: '2-digit', minute: '2-digit' });

  const handleSelect = (e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleSelect(taskId);
  };

  const handleNavigate = () => {
    navigate(`/tasks/${taskId}`);
  };

  const handleResume = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigate('/tasks/new', { state: { previousTask: task } });
  };

  const handleDuplicate = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigate('/tasks/new', { state: { duplicateFrom: task } });
  };

  const handleExport = (e: React.MouseEvent) => {
    e.stopPropagation();
    const json = JSON.stringify(task, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `task-${taskId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className={`${styles.entry} ${isSelected ? styles.entrySelected : ''} ${
        hasFailed ? styles.entryFailed : ''
      }`}
      aria-selected={isSelected}
      onMouseEnter={() => setShowActions(true)}
      onMouseLeave={() => setShowActions(false)}
    >
      {/* Timeline connector */}
      <div className={styles.connectorArea}>
        <div className={`${styles.dot} ${meta.dotClass}`} aria-hidden="true">
          {meta.icon}
        </div>
        <div className={styles.line} aria-hidden="true" />
      </div>

      {/* Card body */}
      <div className={styles.card}>
        {/* Header row */}
        <div className={styles.cardHeader}>
          <div className={styles.cardHeaderLeft}>
            {/* Selection checkbox */}
            <button
              type="button"
              className={`${styles.selectBtn} ${isSelected ? styles.selectBtnActive : ''}`}
              onClick={handleSelect}
              aria-label={isSelected ? 'Deselect task for comparison' : 'Select task for comparison'}
              title={
                isSelected
                  ? 'Deselect'
                  : isComparing && !isSelected
                  ? 'Replace one selection to compare'
                  : 'Select to compare'
              }
            >
              {isSelected && selectionIndex !== null ? (
                <span className={styles.selectIndex}>{selectionIndex + 1}</span>
              ) : (
                <span className={styles.selectEmpty} />
              )}
            </button>

            {/* Prompt / title */}
            <div className={styles.taskTitle}>
              <span className={styles.taskPrompt} title={task.prompt}>
                {task.prompt?.length > 80
                  ? `${task.prompt.slice(0, 80)}…`
                  : task.prompt}
              </span>
              <span className={styles.taskId}>#{taskId.slice(-8)}</span>
            </div>
          </div>

          <div className={styles.cardHeaderRight}>
            {/* Status badge */}
            <span className={`${styles.badge} ${meta.badgeClass}`} aria-label={`Status: ${meta.label}`}>
              {meta.icon}
              {meta.label}
            </span>

            {/* Date */}
            <span className={styles.dateLabel}>
              {dateStr} <span className={styles.timeLabel}>{timeStr}</span>
            </span>

            {/* Navigate to detail */}
            <button
              type="button"
              className={styles.detailBtn}
              onClick={handleNavigate}
              aria-label="View task detail"
              title="View task detail"
            >
              <ExternalLink size={13} />
            </button>

            {/* Row actions (visible on hover) */}
            {showActions && (
              <div className={styles.rowActions}>
                <button
                  type="button"
                  className={styles.actionBtn}
                  onClick={handleResume}
                  title="Resume task"
                  aria-label="Resume task"
                >
                  <Play size={13} />
                </button>
                <button
                  type="button"
                  className={styles.actionBtn}
                  onClick={handleDuplicate}
                  title="Duplicate task"
                  aria-label="Duplicate task"
                >
                  <Copy size={13} />
                </button>
                <button
                  type="button"
                  className={styles.actionBtn}
                  onClick={handleExport}
                  title="Export as JSON"
                  aria-label="Export task as JSON"
                >
                  <Download size={13} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Execution bar */}
        <ExecutionBar task={task} />

        {/* Meta row: agents, duration, cost */}
        <div className={styles.metaRow}>
          {agentTypes.length > 0 && (
            <div className={styles.agentIcons} aria-label="Agents used">
              {agentTypes.map((type) => (
                <span
                  key={type}
                  className={styles.agentBadge}
                  style={{
                    background: AGENT_SURFACES[type] || 'var(--agent-default-surface)',
                    border: `1px solid ${AGENT_BORDERS[type] || 'var(--agent-default-border)'}`,
                    color: AGENT_COLORS[type] || 'var(--agent-default)',
                  }}
                  title={type}
                  aria-label={`${type} agent`}
                >
                  {AGENT_ABBR[type] || type.slice(0, 2).toUpperCase()}
                </span>
              ))}
            </div>
          )}

          <div className={styles.stats}>
            {duration !== undefined && (
              <span className={styles.stat} title="Duration">
                <Clock size={11} aria-hidden="true" />
                {formatDuration(duration)}
              </span>
            )}
            {cost > 0 && (
              <span className={styles.stat} title="Estimated cost">
                <span aria-hidden="true">◎</span>
                {formatDecimal(cost, i18n.language, 2)} XLM
              </span>
            )}
          </div>
        </div>

        {/* Failed node error expander */}
        {hasFailed && failedNodes.length > 0 && (
          <div className={styles.errorSection}>
            <button
              type="button"
              className={styles.errorToggle}
              onClick={() => setErrorExpanded((p) => !p)}
              aria-expanded={errorExpanded}
              aria-controls={`error-${taskId}`}
            >
              <AlertCircle size={13} className={styles.errorIcon} aria-hidden="true" />
              <span>{failedNodes.length} node{failedNodes.length > 1 ? 's' : ''} failed</span>
              {errorExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>

            {errorExpanded && (
              <div id={`error-${taskId}`} className={styles.errorDetails}>
                {failedNodes.map((node) => (
                  <div key={node.nodeId} className={styles.errorItem}>
                    <span className={styles.errorNodeId}>
                      {node.nodeId.replace(/^node[_-]/, '')}
                    </span>
                    <span className={styles.errorMsg}>
                      {node.error || 'Unknown error'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// ─── Date separator ───────────────────────────────────────────────────────────

interface DateBucketProps {
  label: string;
}

const DateBucket: React.FC<DateBucketProps> = ({ label }) => (
  <div className={styles.dateBucket} aria-label={`Tasks for ${label}`}>
    <div className={styles.dateBucketLine} aria-hidden="true" />
    <span className={styles.dateBucketLabel}>{label}</span>
    <div className={styles.dateBucketLine} aria-hidden="true" />
  </div>
);

// ─── Group tasks by bucket ────────────────────────────────────────────────────

function getBucketLabel(date: Date, locale: string): string {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const taskDay = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
  const diff = today - taskDay;

  if (diff === 0) return 'Today';
  if (diff === 86_400_000) return 'Yesterday';
  if (diff < 7 * 86_400_000) {
    return formatDate(date, locale, { weekday: 'long' });
  }
  return formatDate(date, locale, { month: 'long', day: 'numeric', year: 'numeric' });
}

import { EmptyState as CommonEmptyState } from '../common/EmptyState';
import { Plus, History } from 'lucide-react';

// ─── Empty state ──────────────────────────────────────────────────────────────

const EmptyState: React.FC<{ hasFilters: boolean }> = ({ hasFilters }) => (
  <CommonEmptyState
    icon={hasFilters ? <Clock size={32} /> : <History size={32} />}
    title={hasFilters ? 'No tasks match the current filters' : 'No task history yet'}
    headingLevel={2}
    description={
      hasFilters
        ? 'Try adjusting the filters or expanding the date range.'
        : 'Submit a task to see execution steps, agent timelines, and cost breakdowns here.'
    }
    primaryAction={
      hasFilters
        ? undefined
        : {
            label: 'Submit New Task',
            to: '/tasks/new',
            icon: <Plus size={16} />,
          }
    }
    variant="card"
  />
);

// ─── Skeleton loader ──────────────────────────────────────────────────────────

const SkeletonEntry: React.FC = () => (
  <div className={styles.entry}>
    <div className={styles.connectorArea}>
      <div className={`${styles.dot} ${styles.dotSkeleton}`} aria-hidden="true" />
      <div className={styles.line} aria-hidden="true" />
    </div>
    <SkeletonCard className={`${styles.card} ${styles.skeletonCard}`}>
      <Skeleton width="60%" height="1rem" />
      <Skeleton width="40%" height="0.75rem" />
    </SkeletonCard>
  </div>
);

// ─── Main component ───────────────────────────────────────────────────────────

interface TaskTimelineProps {
  tasks: TaskResponse[];
  loading: boolean;
  selectedIds: [string | null, string | null];
  onToggleSelect: (id: string) => void;
  isComparing: boolean;
  hasFilters: boolean;
}

export const TaskTimeline: React.FC<TaskTimelineProps> = ({
  tasks,
  loading,
  selectedIds,
  onToggleSelect,
  isComparing,
  hasFilters,
}) => {
  const { i18n } = useTranslation();

  if (loading) {
    return (
      <div className={styles.timeline} aria-busy="true" aria-label="Loading task history">
        {Array.from({ length: 5 }).map((_, i) => (
          <SkeletonEntry key={i} />
        ))}
      </div>
    );
  }

  if (tasks.length === 0) {
    return <EmptyState hasFilters={hasFilters} />;
  }

  // Group tasks by date bucket
  const buckets: { label: string; items: TaskResponse[] }[] = [];
  let currentBucket: string | null = null;

  for (const task of tasks) {
    const label = getBucketLabel(new Date(task.createdAt), i18n.language);
    if (label !== currentBucket) {
      buckets.push({ label, items: [] });
      currentBucket = label;
    }
    buckets[buckets.length - 1].items.push(task);
  }

  return (
    <div className={styles.timeline} role="feed" aria-label="Task history timeline">
      {buckets.map(({ label, items }) => (
        <React.Fragment key={label}>
          <DateBucket label={label} />
          {items.map((task) => {
            const taskId = task.taskId || task.id || '';
            const selIndex =
              selectedIds[0] === taskId
                ? 0
                : selectedIds[1] === taskId
                ? 1
                : null;

            return (
              <TimelineEntry
                key={taskId}
                task={task}
                isSelected={selIndex !== null}
                selectionIndex={selIndex as 0 | 1 | null}
                onToggleSelect={onToggleSelect}
                isComparing={isComparing}
              />
            );
          })}
        </React.Fragment>
      ))}
    </div>
  );
};
