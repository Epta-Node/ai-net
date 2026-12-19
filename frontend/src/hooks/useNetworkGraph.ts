import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAgents } from '../services/api';
import {
  DISPATCH_EDGE_LINGER_MS,
  EMPTY_LIVE_STATE,
  applyNetworkEvent,
  buildNetworkGraph,
  parseNetworkEvent,
  removeDispatch,
  type NetworkEvent,
  type NetworkLiveState,
} from '../services/networkGraph';
import type { AgentRecord } from '../types/api';
import { getDefaultWsBaseUrl, reconnectDelayMs } from './useTaskWebSocket';

export type NetworkStreamStatus = 'connecting' | 'connected' | 'disconnected';

export interface UseNetworkGraphOptions {
  /** Full stream URL. Defaults to `${wsBase}/network/events`. */
  url?: string;
  /** When false, no socket is opened (e.g. while the dashboard is hidden). */
  enabled?: boolean;
  /** How long a completed dispatch edge lingers. Default 2s. */
  edgeLingerMs?: number;
  /** Maximum automatic reconnect attempts. Default 8. */
  maxReconnectAttempts?: number;
  /** Agent loader; defaults to `GET /api/agents`. */
  loadAgents?: () => Promise<AgentRecord[]>;
}

export function getNetworkEventsUrl(): string {
  return `${getDefaultWsBaseUrl().replace(/\/$/, '')}/network/events`;
}

/**
 * Loads the agent registry and keeps it live from `/network/events`
 * (Issue #1022): `agent_activated` / `agent_deactivated` toggle node state,
 * `dispatch_started` adds an animated Coordinator → agent edge and
 * `dispatch_completed` removes it after `edgeLingerMs`. The socket, pending
 * reconnects and edge-removal timers are all torn down on unmount.
 */
export function useNetworkGraph(options: UseNetworkGraphOptions = {}) {
  const {
    url,
    enabled = true,
    edgeLingerMs = DISPATCH_EDGE_LINGER_MS,
    maxReconnectAttempts = 8,
    loadAgents = getAgents,
  } = options;

  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [live, setLive] = useState<NetworkLiveState>(EMPTY_LIVE_STATE);
  const [status, setStatus] = useState<NetworkStreamStatus>('disconnected');
  const [reloadToken, setReloadToken] = useState(0);

  const removalTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const loadAgentsRef = useRef(loadAgents);
  loadAgentsRef.current = loadAgents;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadAgentsRef
      .current()
      .then((items) => {
        if (!cancelled) setAgents(items);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err : new Error(String(err)));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const handleEvent = useCallback(
    (event: NetworkEvent) => {
      const timers = removalTimers.current;
      if (event.type === 'dispatch_started' || event.type === 'dispatch_completed') {
        // A restarted dispatch must not be removed by an earlier completion.
        const pending = timers.get(event.dispatchId);
        if (pending) {
          clearTimeout(pending);
          timers.delete(event.dispatchId);
        }
      }
      setLive((prev) => applyNetworkEvent(prev, event));
      if (event.type === 'dispatch_completed') {
        const { dispatchId } = event;
        timers.set(
          dispatchId,
          setTimeout(() => {
            timers.delete(dispatchId);
            setLive((prev) => removeDispatch(prev, dispatchId));
          }, edgeLingerMs)
        );
      }
    },
    [edgeLingerMs]
  );

  useEffect(() => {
    if (!enabled || typeof WebSocket === 'undefined') return;
    const target = url ?? getNetworkEventsUrl();
    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let disposed = false;

    const connect = () => {
      setStatus('connecting');
      socket = new WebSocket(target);
      socket.onopen = () => {
        attempts = 0;
        setStatus('connected');
      };
      socket.onmessage = (msg: MessageEvent) => {
        const event = parseNetworkEvent(msg.data);
        if (event) handleEvent(event);
      };
      socket.onclose = () => {
        socket = null;
        if (disposed) return;
        setStatus('disconnected');
        if (attempts < maxReconnectAttempts) {
          retryTimer = setTimeout(connect, reconnectDelayMs(attempts++));
        }
      };
    };
    connect();

    const timers = removalTimers.current;
    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onclose = null;
        socket.close();
      }
      timers.forEach(clearTimeout);
      timers.clear();
      setStatus('disconnected');
    };
  }, [enabled, url, maxReconnectAttempts, handleEvent]);

  const graph = useMemo(() => buildNetworkGraph(agents, live), [agents, live]);
  const reload = useCallback(() => setReloadToken((n) => n + 1), []);

  return { agents, ...graph, loading, error, status, reload };
}
