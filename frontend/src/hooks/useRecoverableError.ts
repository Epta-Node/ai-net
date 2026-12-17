import { useCallback, useState } from 'react';

export interface RecoverableError {
  hasError: boolean;
  error: Error | null;
  /** Clear the error so the component can try again. */
  retry: () => void;
  /** Record an error from an event handler, effect or promise. */
  captureError: (error: unknown) => void;
}

/**
 * Error state for function components (#1019).
 *
 * Error boundaries only catch errors thrown while rendering. Failures in
 * event handlers, effects and promises need to be captured explicitly; this
 * hook holds that state so the component can render its own recovery UI.
 */
export function useRecoverableError(): RecoverableError {
  const [error, setError] = useState<Error | null>(null);

  const captureError = useCallback((err: unknown) => {
    setError(
      err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Unknown error')
    );
  }, []);

  const retry = useCallback(() => setError(null), []);

  return { hasError: error !== null, error, retry, captureError };
}
