/**
 * useErrorReporter — reports uncaught render errors back to the backend (#731).
 *
 * The hook is intentionally thin: it adds the current route (and an optional
 * component stack) to a sanitised report and posts it. All sanitisation and the
 * feature-flag / Do-Not-Track gate live in `services/errorReporting` so they can
 * be unit tested without React.
 */

import { useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import {
  buildErrorReport,
  isErrorReportingEnabled,
  sendErrorReport,
  type ErrorReportInput,
} from '../services/errorReporting';

export interface ErrorReporter {
  /** True when the feature flag is on and the visitor has not opted out. */
  enabled: boolean;
  /** Build, sanitise and POST a report. No-op when disabled. */
  reportError: (error: Error, context?: ErrorReportInput['context']) => void;
}

export function useErrorReporter(): ErrorReporter {
  const location = useLocation();
  const enabled = useMemo(() => isErrorReportingEnabled(), []);

  const reportError = useCallback(
    (error: Error, context?: ErrorReportInput['context']) => {
      if (!enabled) return;
      const report = buildErrorReport({
        name: error.name,
        message: error.message,
        route: location.pathname,
        context,
      });
      void sendErrorReport(report);
    },
    [enabled, location.pathname],
  );

  return { enabled, reportError };
}
