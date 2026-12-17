import React, { type ReactNode } from 'react';
import { Download } from 'lucide-react';
import WidgetErrorBoundary from '../common/WidgetErrorBoundary';
import styles from './AgentAnalytics.module.css';

export interface AnalyticsChartCardProps {
  title: string;
  onExport: () => void;
  exportDisabled?: boolean;
  children: ReactNode;
}

/** Card frame for one chart: title, CSV export, and a widget-level boundary. */
const AnalyticsChartCard: React.FC<AnalyticsChartCardProps> = ({
  title,
  onExport,
  exportDisabled,
  children,
}) => (
  <section className={styles.card} aria-label={title}>
    <header className={styles.cardHeader}>
      <h2 className={styles.cardTitle}>{title}</h2>
      <button
        type="button"
        className={styles.exportButton}
        onClick={onExport}
        disabled={exportDisabled}
        aria-label={`Export chart data as CSV: ${title}`}
      >
        <Download size={14} aria-hidden="true" /> Export chart data as CSV
      </button>
    </header>
    <div className={styles.chartBody}>
      <WidgetErrorBoundary label={`${title} chart`}>{children}</WidgetErrorBoundary>
    </div>
  </section>
);

export default AnalyticsChartCard;
