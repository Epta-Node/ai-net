/**
 * Chart data shaping and CSV export for the agent analytics page (#1018).
 */
import type { TimePoint } from '../services/agentMetricsService';
import { toCsv, type CsvValue } from './csv';

/** One x-axis point: the primary agent's values plus optional `cmp*` overlay values. */
export interface ChartRow {
  date: string;
  successRate?: number;
  p50LatencyMs?: number;
  p95LatencyMs?: number;
  p99LatencyMs?: number;
  xlmEarned?: number;
  completed?: number;
  failed?: number;
  cmpSuccessRate?: number;
  cmpP99LatencyMs?: number;
  cmpXlmEarned?: number;
  cmpTotalTasks?: number;
}

/** Union of both series' dates, in chronological order. */
export function mergeSeries(
  primary: readonly TimePoint[],
  comparison: readonly TimePoint[] = []
): ChartRow[] {
  const rows = new Map<string, ChartRow>();
  const row = (date: string) => {
    let r = rows.get(date);
    if (!r) {
      r = { date };
      rows.set(date, r);
    }
    return r;
  };

  for (const p of primary) {
    Object.assign(row(p.date), {
      successRate: p.successRate,
      p50LatencyMs: p.p50LatencyMs,
      p95LatencyMs: p.p95LatencyMs,
      p99LatencyMs: p.p99LatencyMs,
      xlmEarned: p.xlmEarned,
      completed: p.completed,
      failed: p.failed,
    });
  }
  for (const c of comparison) {
    Object.assign(row(c.date), {
      cmpSuccessRate: c.successRate,
      cmpP99LatencyMs: c.p99LatencyMs,
      cmpXlmEarned: c.xlmEarned,
      cmpTotalTasks: c.completed + c.failed,
    });
  }

  return Array.from(rows.values()).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}

export type AnalyticsChartId = 'successRate' | 'latency' | 'xlmEarned' | 'taskVolume';

interface ChartExportSpec {
  columns: Array<{ header: string; key: keyof ChartRow }>;
  comparison?: { header: string; key: keyof ChartRow };
}

const EXPORT_SPECS: Record<AnalyticsChartId, ChartExportSpec> = {
  successRate: {
    columns: [{ header: 'successRate', key: 'successRate' }],
    comparison: { header: 'comparisonSuccessRate', key: 'cmpSuccessRate' },
  },
  latency: {
    columns: [
      { header: 'p50LatencyMs', key: 'p50LatencyMs' },
      { header: 'p95LatencyMs', key: 'p95LatencyMs' },
      { header: 'p99LatencyMs', key: 'p99LatencyMs' },
    ],
    comparison: { header: 'comparisonP99LatencyMs', key: 'cmpP99LatencyMs' },
  },
  xlmEarned: {
    columns: [{ header: 'xlmEarned', key: 'xlmEarned' }],
    comparison: { header: 'comparisonXlmEarned', key: 'cmpXlmEarned' },
  },
  taskVolume: {
    columns: [
      { header: 'completed', key: 'completed' },
      { header: 'failed', key: 'failed' },
    ],
    comparison: { header: 'comparisonTotalTasks', key: 'cmpTotalTasks' },
  },
};

/** CSV of the values plotted on one chart; comparison column only when comparing. */
export function buildChartCsv(
  chart: AnalyticsChartId,
  rows: readonly ChartRow[],
  comparing: boolean
): string {
  const spec = EXPORT_SPECS[chart];
  const columns = comparing && spec.comparison ? [...spec.columns, spec.comparison] : spec.columns;
  return toCsv(
    ['date', ...columns.map((c) => c.header)],
    rows.map((r) => [r.date, ...columns.map((c) => r[c.key] as CsvValue)])
  );
}

/** Axis/tooltip date label: `Jun 15` style, falling back to the raw string. */
export function formatChartDate(date: string): string {
  const d = new Date(date.length === 10 ? `${date}T00:00:00Z` : date);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export const SERIES_COLORS = {
  primary: '#38bdf8',
  p50: '#38bdf8',
  p95: '#818cf8',
  p99: '#f472b6',
  completed: '#34d399',
  failed: '#f87171',
  /** Dashed overlay for the comparison agent; distinct from every primary colour. */
  comparison: '#f59e0b',
} as const;

export const COMPARISON_DASH = '6 4';
