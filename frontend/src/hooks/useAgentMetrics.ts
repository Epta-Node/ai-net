import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getAgentMetrics,
  type AgentMetrics,
  type MetricsPeriod,
} from '../services/agentMetricsService';

export interface UseAgentMetricsResult {
  data: AgentMetrics | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

/**
 * Fetches metrics for `agentId` over `period`, re-fetching whenever either
 * changes (#1018). A null `agentId` disables the hook, which the comparison
 * series uses until another agent is picked.
 */
export function useAgentMetrics(
  agentId: string | null,
  period: MetricsPeriod
): UseAgentMetricsResult {
  const [data, setData] = useState<AgentMetrics | null>(null);
  const [loading, setLoading] = useState(agentId !== null);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const requestSeq = useRef(0);

  useEffect(() => {
    const seq = ++requestSeq.current;
    if (!agentId) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    getAgentMetrics(agentId, period)
      .then((metrics) => {
        if (seq === requestSeq.current) setData(metrics);
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current) return;
        setData(null);
        setError(err instanceof Error ? err.message : 'Failed to load metrics');
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false);
      });
  }, [agentId, period, reloadToken]);

  const refetch = useCallback(() => setReloadToken((n) => n + 1), []);

  return { data, loading, error, refetch };
}
