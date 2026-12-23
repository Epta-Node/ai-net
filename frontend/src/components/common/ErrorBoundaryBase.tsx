import React, { Component, type ErrorInfo, type ReactNode } from 'react';

export type BoundaryErrorHandler = (error: Error, info: ErrorInfo) => void;

export interface BoundaryFallbackProps {
  error: Error;
  /** Stable short support code derived from the error (#1146) for fallback copy. */
  supportCode: string;
  /** React component stack for the failed subtree, once known. */
  componentStack: string | null;
  /** Clear the error and re-mount the children. */
  reset: () => void;
}

export interface ErrorBoundaryBaseProps {
  children?: ReactNode;
  fallback: (props: BoundaryFallbackProps) => ReactNode;
  /** Called exactly once per caught error, for telemetry. */
  onError?: BoundaryErrorHandler;
  /** Changing this value clears a caught error (e.g. the route path). */
  resetKey?: unknown;
}

function deriveSupportCode(error: Error): string {
  // Deterministic short code from the message so users can quote it to support (#1146).
  let h = 0;
  const msg = error?.message ?? String(error);
  for (let i = 0; i < msg.length; i++) h = (h * 31 + msg.charCodeAt(i)) >>> 0;
  return `AI-${h.toString(36).toUpperCase().slice(0, 6).padEnd(6, '0')}`;
}
interface State {
  error: Error | null;
  componentStack: string | null;
  /** Bumped on reset so the children re-mount instead of re-rendering. */
  generation: number;
}

/**
 * Shared mechanics of the page, section and widget boundaries (#1019).
 * `onError` runs from `componentDidCatch`, which React calls once per error,
 * so re-renders of the fallback never report the same error twice.
 */
export class ErrorBoundaryBase extends Component<ErrorBoundaryBaseProps, State> {
  public state: State = { error: null, componentStack: null, generation: 0 };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ componentStack: info.componentStack ?? null });
    this.props.onError?.(error, info);
  }

  public componentDidUpdate(prevProps: ErrorBoundaryBaseProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) this.reset();
  }

  public reset = (): void => {
    this.setState((s) => ({ error: null, componentStack: null, generation: s.generation + 1 }));
  };

  public render(): ReactNode {
    const { error, componentStack, generation } = this.state;
    if (error) {
      // Never hand component stacks to fallbacks in production builds (#1146).
      const stack = import.meta.env.DEV ? componentStack : null;
      return this.props.fallback({ error, supportCode: deriveSupportCode(error), componentStack: stack, reset: this.reset });
    }
    return <React.Fragment key={generation}>{this.props.children}</React.Fragment>;
  }
}

export default ErrorBoundaryBase;
