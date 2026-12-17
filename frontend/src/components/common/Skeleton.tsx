// src/components/common/Skeleton.tsx
import React, { createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './Skeleton.module.css';

/**
 * Loading placeholders are announced as `role="status"` regions (#1024).
 * A page-level placeholder wraps its pieces in `LoadingStatus`, so the
 * nested primitives stay silent and the screen reader hears one label
 * instead of one "Loading" per table or paragraph.
 */
const InsideLoadingStatus = createContext(false);

export interface LoadingStatusProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Accessible name, e.g. "Loading dashboard". Defaults to "Loading". */
  label?: string;
  'data-testid'?: string;
}

export const LoadingStatus: React.FC<LoadingStatusProps> = ({ label, children, ...rest }) => {
  const { t } = useTranslation();
  return (
    <div role="status" aria-busy="true" aria-label={label ?? t('a11y.loading')} {...rest}>
      <InsideLoadingStatus.Provider value={true}>{children}</InsideLoadingStatus.Provider>
    </div>
  );
};

/** status-region props for a standalone placeholder; none when nested in one. */
export function useLoadingStatusProps(): React.HTMLAttributes<HTMLDivElement> {
  const nested = useContext(InsideLoadingStatus);
  const { t } = useTranslation();
  if (nested) return {};
  return { role: 'status', 'aria-busy': true, 'aria-label': t('a11y.loading') };
}

export type SkeletonVariant = 'text' | 'circle' | 'rect' | 'card' | 'pill' | 'circular' | 'rectangular';

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  variant?: SkeletonVariant;
  animate?: boolean;
  className?: string;
  style?: React.CSSProperties;
  'data-testid'?: string;
}

const variantClass = (variant: SkeletonVariant): string => {
  switch (variant) {
    case 'pill':
      return styles.pill;
    case 'circle':
    case 'circular':
      return styles.circular;
    case 'rect':
    case 'rectangular':
      return styles.rectangular;
    case 'card':
      return styles.cardVariant;
    case 'text':
    default:
      return styles.text;
  }
};

export const Skeleton: React.FC<SkeletonProps> = ({
  width = '100%',
  height = '1rem',
  variant = 'text',
  animate = true,
  className,
  style,
  'data-testid': testId,
}) => (
  <div
    className={[styles.skeleton, variantClass(variant), !animate && styles.static, className].filter(Boolean).join(' ')}
    style={{ width, height, ...style }}
    aria-hidden="true"
    data-testid={testId}
  />
);

export interface SkeletonTextProps {
  lines?: number;
  width?: string | number;
  height?: string | number;
  /** Width of the final line, which is typically shorter to mimic prose. */
  lastLineWidth?: string | number;
  className?: string;
  'data-testid'?: string;
}

export const SkeletonText: React.FC<SkeletonTextProps> = ({
  lines = 3,
  width = '100%',
  height = '1rem',
  lastLineWidth = '60%',
  className,
  'data-testid': testId,
}) => {
  const status = useLoadingStatusProps();
  return (
    <div className={[styles.textLines, className].filter(Boolean).join(' ')} data-testid={testId} {...status}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton
          key={i}
          width={i === lines - 1 ? lastLineWidth : width}
          height={height}
          data-testid="skeleton-text-line"
        />
      ))}
    </div>
  );
};

export interface SkeletonCardProps {
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  'data-testid'?: string;
}

export const SkeletonCard: React.FC<SkeletonCardProps> = ({
  children,
  className,
  style,
  'data-testid': testId,
}) => (
  <div className={[styles.card, className].filter(Boolean).join(' ')} style={style} data-testid={testId}>
    {children}
  </div>
);

export interface SkeletonAvatarProps {
  size?: number;
  className?: string;
  'data-testid'?: string;
}

export const SkeletonAvatar: React.FC<SkeletonAvatarProps> = ({
  size = 40,
  className,
  'data-testid': testId,
}) => (
  <Skeleton variant="circular" width={size} height={size} className={className} data-testid={testId} />
);

export interface SkeletonTableProps {
  rows?: number;
  columns?: number;
  className?: string;
  rowTestId?: string;
  'data-testid'?: string;
}

export const SkeletonTable: React.FC<SkeletonTableProps> = ({
  rows = 5,
  columns = 4,
  className,
  rowTestId,
  'data-testid': testId,
}) => {
  const status = useLoadingStatusProps();
  return (
    <div className={[styles.table, className].filter(Boolean).join(' ')} data-testid={testId} {...status}>
      {Array.from({ length: rows }, (_, r) => (
        <div
          key={r}
          className={styles.tableRow}
          style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}
          data-testid={rowTestId ?? 'skeleton-table-row'}
        >
          {Array.from({ length: columns }, (_, c) => (
            <Skeleton key={c} width="100%" height="1rem" />
          ))}
        </div>
      ))}
    </div>
  );
};

export const SkeletonKpiCard: React.FC<{ className?: string }> = ({ className }) => (
  <SkeletonCard className={className}>
    <Skeleton width="55%" height="0.75rem" />
    <Skeleton width="42%" height="1.75rem" />
    <Skeleton variant="rect" width="100%" height="2.5rem" />
  </SkeletonCard>
);

export const SkeletonRow: React.FC<{ columns?: number; className?: string }> = ({ columns = 4, className }) => (
  <div className={`${styles.tableRow} ${className || ''}`} style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
    {Array.from({ length: columns }, (_, c) => (
      <Skeleton key={c} width="100%" height="1rem" />
    ))}
  </div>
);

export const SkeletonChart: React.FC<{ className?: string }> = ({ className }) => (
  <SkeletonCard className={`${styles.dagSkeleton} ${className || ''}`}>
    <Skeleton width="12rem" height="1rem" />
    <div className={styles.dagNodes}>
      {Array.from({ length: 3 }, (_, index) => (
        <Skeleton key={index} variant="rect" width="9rem" height="5.75rem" />
      ))}
    </div>
  </SkeletonCard>
);

export const SkeletonDashboard: React.FC = () => (
  <LoadingStatus className={styles.dashboard} data-testid="skeleton-dashboard">
    <div className={styles.dashboardKpis}>
      {Array.from({ length: 4 }, (_, index) => (
        <SkeletonKpiCard key={index} />
      ))}
    </div>
    <SkeletonTable rows={5} columns={4} />
  </LoadingStatus>
);

export const SkeletonTaskDetail: React.FC = () => (
  <LoadingStatus className={styles.taskDetail} data-testid="skeleton-task-detail">
    <SkeletonCard>
      <Skeleton width="12rem" height="1.75rem" />
      <Skeleton width="16rem" height="0.75rem" />
      <Skeleton width="80%" height="1rem" />
    </SkeletonCard>
    <SkeletonChart />
    <div className={styles.taskPanels}>
      <SkeletonCard><SkeletonText lines={6} /></SkeletonCard>
      <SkeletonCard><SkeletonText lines={4} /></SkeletonCard>
    </div>
  </LoadingStatus>
);
