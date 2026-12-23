import React from 'react';
import { formatChartDate } from '../../utils/agentAnalytics';
import styles from './AgentAnalytics.module.css';

export interface AnalyticsTooltipEntry {
  name?: string | number;
  value?: number | string | Array<number | string>;
  color?: string;
  dataKey?: string | number | ((obj: unknown) => unknown);
}

export interface AnalyticsTooltipProps {
  active?: boolean;
  payload?: AnalyticsTooltipEntry[];
  label?: string | number;
  formatValue?: (value: number) => string;
}

/** Recharts tooltip content: the exact date and every series' exact value. */
const AnalyticsTooltip: React.FC<AnalyticsTooltipProps> = ({
  active,
  payload,
  label,
  formatValue = (v) => String(v),
}) => {
  if (!active || !payload?.length) return null;
  return (
    <div className={styles.tooltip} role="tooltip">
      <p className={styles.tooltipDate}>{formatChartDate(String(label ?? ''))}</p>
      <ul className={styles.tooltipList}>
        {payload.map((entry) => (
          <li key={String(entry.dataKey ?? entry.name)}>
            <span
              className={styles.tooltipSwatch}
              style={{ background: entry.color }}
              aria-hidden="true"
            />
            {entry.name}:{' '}
            <strong>
              {typeof entry.value === 'number'
                ? formatValue(entry.value)
                : String(entry.value ?? '—')}
            </strong>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default AnalyticsTooltip;
