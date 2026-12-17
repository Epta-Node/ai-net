/**
 * AuthStatusListener — maps API auth failures to route states (#731).
 *
 * `services/api` cannot navigate itself (it lives outside the router), so it
 * dispatches a DOM event. This component lives inside `<Router>` and turns the
 * event into a client-side redirect:
 *
 * - `401` → the connect-wallet / unauthorized flow
 * - `403` → the forbidden route state
 *
 * A single failure can be reported by several in-flight requests at once, so
 * redirects for the same status are coalesced within a short window.
 */

import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export const AUTH_STATUS_EVENT = 'app-auth-status';

export interface AuthStatusDetail {
  status: 401 | 403;
  path?: string;
}

/** Route that renders the 401 state. */
export const UNAUTHORIZED_ROUTE = '/unauthorized';
/** Route that renders the 403 state. */
export const FORBIDDEN_ROUTE = '/forbidden';

/** How long duplicate events for the same status are ignored, in ms. */
const COALESCE_WINDOW_MS = 1500;

export function AuthStatusListener(): null {
  const navigate = useNavigate();
  const location = useLocation();
  const lastRef = useRef<{ status: number; at: number } | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<AuthStatusDetail>).detail;
      if (!detail || (detail.status !== 401 && detail.status !== 403)) return;

      const now = Date.now();
      if (
        lastRef.current &&
        lastRef.current.status === detail.status &&
        now - lastRef.current.at < COALESCE_WINDOW_MS
      ) {
        return;
      }
      lastRef.current = { status: detail.status, at: now };

      const from = location.pathname + location.search;
      if (detail.status === 401) {
        // Keep the attempted location so the connect flow can return to it.
        if (location.pathname !== UNAUTHORIZED_ROUTE) {
          navigate(UNAUTHORIZED_ROUTE, { replace: true, state: { from } });
        }
        return;
      }

      if (location.pathname !== FORBIDDEN_ROUTE) {
        navigate(FORBIDDEN_ROUTE, { replace: true });
      }
    };

    window.addEventListener(AUTH_STATUS_EVENT, handler as EventListener);
    return () => window.removeEventListener(AUTH_STATUS_EVENT, handler as EventListener);
  }, [navigate, location.pathname, location.search]);

  return null;
}

export default AuthStatusListener;
