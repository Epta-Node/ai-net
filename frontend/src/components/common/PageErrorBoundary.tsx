import React, { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertOctagon } from 'lucide-react';
import ErrorBoundaryBase, {
  type BoundaryErrorHandler,
  type BoundaryFallbackProps,
} from './ErrorBoundaryBase';
import { ErrorReporter } from '../../utils/errorReporter';
import styles from './ErrorBoundaries.module.css';

export interface PageErrorBoundaryProps {
  children?: ReactNode;
  onError?: BoundaryErrorHandler;
  /** Pass the route path so navigating away clears the error. */
  resetKey?: unknown;
}

type ReportState = 'idle' | 'sending' | 'sent' | 'failed';

function PageErrorFallback({ error, componentStack }: BoundaryFallbackProps) {
  const [report, setReport] = useState<ReportState>('idle');

  const sendReport = async () => {
    setReport('sending');
    const ok = await ErrorReporter.report(error, { componentTree: componentStack });
    setReport(ok ? 'sent' : 'failed');
  };

  return (
    <div className={styles.page} role="alert" aria-live="assertive">
      <AlertOctagon size={40} aria-hidden="true" className={styles.pageIcon} />
      <h1 className={styles.pageTitle}>This page ran into a problem</h1>
      <p className={styles.pageText}>
        Something went wrong while showing this page. Your wallet and tasks are not affected.
      </p>
      <div className={styles.actions}>
        <Link to="/dashboard" className={styles.primaryAction}>
          Go to Dashboard
        </Link>
        <button
          type="button"
          className={styles.secondaryAction}
          onClick={sendReport}
          disabled={report === 'sending' || report === 'sent'}
        >
          Report Error
        </button>
      </div>
      <p className={styles.reportStatus} role="status">
        {report === 'sending' && 'Sending report…'}
        {report === 'sent' && 'Thanks, the report was sent.'}
        {report === 'failed' && 'The report could not be sent. Please try again later.'}
      </p>
    </div>
  );
}

/**
 * Wraps a whole route. Its fallback replaces the page with recovery actions.
 * Must render inside a Router, since "Go to Dashboard" is a router link.
 */
const PageErrorBoundary: React.FC<PageErrorBoundaryProps> = ({ children, onError, resetKey }) => (
  <ErrorBoundaryBase
    onError={onError}
    resetKey={resetKey}
    fallback={(props) => <PageErrorFallback {...props} />}
  >
    {children}
  </ErrorBoundaryBase>
);

export default PageErrorBoundary;
