import React, { type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import ErrorBoundaryBase, { type BoundaryErrorHandler } from './ErrorBoundaryBase';
import styles from './ErrorBoundaries.module.css';

export interface SectionErrorBoundaryProps {
  children?: ReactNode;
  /** Human name of the section, e.g. "DAG preview". */
  title?: string;
  onError?: BoundaryErrorHandler;
}

/**
 * Wraps a major section (DAG preview, agent table, payment timeline). A
 * failure shows an inline card in the section's place; the rest of the page
 * keeps working. "Retry" re-mounts the section from scratch.
 */
const SectionErrorBoundary: React.FC<SectionErrorBoundaryProps> = ({
  children,
  title = 'This section',
  onError,
}) => (
  <ErrorBoundaryBase
    onError={onError}
    fallback={({ reset }) => (
      <div className={styles.section} role="alert">
        <AlertTriangle size={18} aria-hidden="true" className={styles.sectionIcon} />
        <div className={styles.sectionBody}>
          <p className={styles.sectionTitle}>{title} failed to load.</p>
          <p className={styles.sectionText}>The rest of the page is still available.</p>
        </div>
        <button type="button" className={styles.secondaryAction} onClick={reset}>
          <RotateCcw size={14} aria-hidden="true" /> Retry
        </button>
      </div>
    )}
  >
    {children}
  </ErrorBoundaryBase>
);

export default SectionErrorBoundary;
