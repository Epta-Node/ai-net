/**
 * Aggregated per-agent metrics for the analytics page (#1018).
 * `GET /api/agents/:id/metrics?period=7d|30d|90d`
 */
import { apiClient } from './api';

export const METRICS_PERIODS = ['7d', '30d', '90d'] as const;
export type MetricsPeriod = (typeof METRICS_PERIODS)[number];

/** One day of an agent's activity. */
export interface TimePoint {
  /** `YYYY-MM-DD` (or a full ISO timestamp). */
  date: string;
  /** 0–1 fraction of tasks that succeeded that day. */
  successRate: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
  xlmEarned: number;
  completed: number;
  failed: number;
}

export interface AgentMetrics {
  successRate: number;
  avgLatencyMs: number;
  p99LatencyMs: number;
  totalTasks: number;
  totalXLMEarned: number;
  dailyBreakdown: TimePoint[];
}

export async function getAgentMetrics(
  agentId: string,
  period: MetricsPeriod
): Promise<AgentMetrics> {
  const query = new URLSearchParams({ period });
  const body = await apiClient.get<AgentMetrics | { data: AgentMetrics }>(
    `/api/agents/${encodeURIComponent(agentId)}/metrics?${query.toString()}`
  );
  // Accept the bare object or the `{ data }` envelope used by newer routes.
  const metrics = body && 'data' in body && body.data ? body.data : (body as AgentMetrics);
  return {
    ...metrics,
    dailyBreakdown: Array.isArray(metrics?.dailyBreakdown) ? metrics.dailyBreakdown : [],
  };
}
