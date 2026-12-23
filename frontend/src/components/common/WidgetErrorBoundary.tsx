import React, { type ReactNode } from 'react';
import { ImageOff } from 'lucide-react';
import ErrorBoundaryBase, { type BoundaryErrorHandler } from './ErrorBoundaryBase';
import styles from './ErrorBoundaries.module.css';

export interface WidgetErrorBoundaryProps {
  children?: ReactNode;
  /** Accessible name for the placeholder, e.g. "Latency chart". */
  label?: string;
  onError?: BoundaryErrorHandler;
}

/**
 * Wraps a small, non-essential widget (chart, QR code, tooltip). A failure
 * leaves a quiet placeholder icon. There is deliberately no retry control.
 */
const WidgetErrorBoundary: React.FC<WidgetErrorBoundaryProps> = ({
  children,
  label = 'Widget',
  onError,
}) => (
  <ErrorBoundaryBase
    onError={onError}
    fallback={() => (
      <span
        className={styles.widget}
        role="img"
        aria-label={`${label} unavailable`}
        title={`${label} unavailable`}
      >
        <ImageOff size={20} aria-hidden="true" />
      </span>
    )}
  >
    {children}
  </ErrorBoundaryBase>
);

export default WidgetErrorBoundary;
