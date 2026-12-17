import React from 'react';
import styles from './StatusChip.module.css';

export type TaskStatus = 'queued' | 'running' | 'completed' | 'failed';
export type NodeStatus = 'pending' | 'running' | 'completed' | 'failed';
export type AgentStatus = 'active' | 'inactive' | 'online' | 'offline';

export type AllStatus = TaskStatus | NodeStatus | AgentStatus | string;

interface StatusColorMap {
  background: string;
  border: string;
  text: string;
}

const statusColorMap: Record<string, StatusColorMap> = {
  /* Task and Node Statuses */
  queued: {
    background: 'rgba(99, 102, 241, 0.15)',
    border: 'rgba(99, 102, 241, 0.3)',
    text: '#C7D2FE',
  },
  pending: {
    background: 'rgba(99, 102, 241, 0.15)',
    border: 'rgba(99, 102, 241, 0.3)',
    text: '#C7D2FE',
  },
  running: {
    background: 'rgba(34, 211, 238, 0.15)',
    border: 'rgba(34, 211, 238, 0.3)',
    text: '#67E8F9',
  },
  completed: {
    background: 'rgba(16, 185, 129, 0.15)',
    border: 'rgba(16, 185, 129, 0.3)',
    text: '#6EE7B7',
  },
  failed: {
    background: 'rgba(239, 68, 68, 0.15)',
    border: 'rgba(239, 68, 68, 0.3)',
    text: '#FCA5A5',
  },
  /* Agent Statuses */
  active: {
    background: 'rgba(16, 185, 129, 0.15)',
    border: 'rgba(16, 185, 129, 0.3)',
    text: '#6EE7B7',
  },
  online: {
    background: 'rgba(16, 185, 129, 0.15)',
    border: 'rgba(16, 185, 129, 0.3)',
    text: '#6EE7B7',
  },
  inactive: {
    background: 'rgba(239, 68, 68, 0.12)',
    border: 'rgba(239, 68, 68, 0.3)',
    text: '#FCA5A5',
  },
  offline: {
    background: 'rgba(239, 68, 68, 0.12)',
    border: 'rgba(239, 68, 68, 0.3)',
    text: '#FCA5A5',
  },
};

const statusLabelMap: Record<string, string> = {
  queued: 'Queued',
  pending: 'Pending',
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  active: 'Active',
  inactive: 'Inactive',
  online: 'Online',
  offline: 'Offline',
};

export interface StatusChipProps {
  status: AllStatus;
  className?: string;
  style?: React.CSSProperties;
  'data-testid'?: string;
}

export const StatusChip: React.FC<StatusChipProps> = ({
  status,
  className,
  style,
  'data-testid': testId,
}) => {
  const normalizedStatus = String(status).toLowerCase();
  const colorMap = statusColorMap[normalizedStatus] || statusColorMap.pending;
  const label = statusLabelMap[normalizedStatus] || status;

  return (
    <span
      className={[styles.chip, className].filter(Boolean).join(' ')}
      style={{
        backgroundColor: colorMap.background,
        borderColor: colorMap.border,
        color: colorMap.text,
        ...style,
      }}
      data-testid={testId}
    >
      {label}
    </span>
  );
};

export function getStatusColor(status: AllStatus): string {
  const normalizedStatus = String(status).toLowerCase();
  return statusColorMap[normalizedStatus]?.text || statusColorMap.pending.text;
}

export function getStatusLabel(status: AllStatus): string {
  const normalizedStatus = String(status).toLowerCase();
  return statusLabelMap[normalizedStatus] || status;
}
