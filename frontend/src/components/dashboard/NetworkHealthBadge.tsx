// src/components/dashboard/NetworkHealthBadge.tsx
import React from 'react';
import { useTranslation } from 'react-i18next';
import styles from './NetworkHealthBadge.module.css';
import { formatPercent } from '../../utils/format';

interface Props {
  uptimePercent: number;
}

export const NetworkHealthBadge: React.FC<Props> = ({ uptimePercent }) => {
  const { i18n } = useTranslation();
  let colorClass = styles.red;
  if (uptimePercent >= 99) colorClass = styles.green;
  else if (uptimePercent >= 95) colorClass = styles.yellow;
  return (
    <div className={styles.container}>
      <span className={`${styles.dot} ${colorClass}`} />
      <span className={styles.label}>{formatPercent(uptimePercent, i18n.language, 2)}</span>
    </div>
  );
};
