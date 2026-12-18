// src/components/dashboard/NetworkHealthBadge.tsx
import React from 'react';
import { useTranslation } from 'react-i18next';
import styles from './NetworkHealthBadge.module.css';
import { formatPercent } from '../../utils/format';

interface Props {
  uptimePercent: number;
}

export const NETWORK_HEALTH_THRESHOLDS = { healthy: 99, degraded: 95 } as const;

export function networkHealthColor(uptimePercent: number): 'green' | 'yellow' | 'red' {
  if (uptimePercent >= NETWORK_HEALTH_THRESHOLDS.healthy) return 'green';
  if (uptimePercent >= NETWORK_HEALTH_THRESHOLDS.degraded) return 'yellow';
  return 'red';
}

export const NetworkHealthBadge: React.FC<Props> = ({ uptimePercent }) => {
  const { i18n } = useTranslation();
  const health = networkHealthColor(uptimePercent);
  const colorClass = styles[health];
  return (
    <div className={styles.container}>
      <span className={`${styles.dot} ${colorClass}`} role="img" aria-label={`${health} network health`} />
      <span className={styles.label}>{formatPercent(uptimePercent, i18n.language, 2)}</span>
    </div>
  );
};
