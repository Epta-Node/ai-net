/**
 * Agent performance analytics at `/agents/:id/analytics` (#1018).
 *
 * Four charts (success rate, latency percentiles, XLM earned, task volume)
 * over a 7/30/90-day window, with an optional dashed overlay comparing a
 * second agent and a per-chart CSV export.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, GitCompare, X } from 'lucide-react';
import AnalyticsChartCard from '../components/agents/AnalyticsChartCard';
import AgentAnalyticsChart from '../components/agents/AgentAnalyticsChart';
import { SkeletonChart } from '../components/ui/skeleton';
import { useAgentMetrics } from '../hooks/useAgentMetrics';
import { METRICS_PERIODS, type MetricsPeriod } from '../services/agentMetricsService';
import { getAgents } from '../services/api';
import type { AgentRecord } from '../types/api';
import { buildChartCsv, mergeSeries, type AnalyticsChartId } from '../utils/agentAnalytics';
import { downloadTextFile, sanitizeFilenameSegment } from '../utils/download';
import { CSV_MIME_TYPE } from '../utils/csv';
import styles from '../components/agents/AgentAnalytics.module.css';

const CHARTS: Array<{ id: AnalyticsChartId; title: string }> = [
  { id: 'successRate', title: 'Success rate' },
  { id: 'latency', title: 'Latency distribution' },
  { id: 'xlmEarned', title: 'XLM earned per day' },
  { id: 'taskVolume', title: 'Task volume' },
];

const AgentAnalyticsPage: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  const [period, setPeriod] = useState<MetricsPeriod>('7d');
  const [comparisonId, setComparisonId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [agents, setAgents] = useState<AgentRecord[] | null>(null);
  const [agentsError, setAgentsError] = useState<string | null>(null);

  const primary = useAgentMetrics(id, period);
  const comparison = useAgentMetrics(comparisonId, period);

  // The agent list is only needed once the user asks to compare.
  useEffect(() => {
    if (!pickerOpen || agents) return;
    getAgents()
      .then(setAgents)
      .catch((err: unknown) =>
        setAgentsError(err instanceof Error ? err.message : 'Failed to load agents')
      );
  }, [pickerOpen, agents]);

  const comparisonName = useMemo(() => {
    if (!comparisonId) return null;
    return agents?.find((a) => a.id === comparisonId)?.name ?? comparisonId;
  }, [agents, comparisonId]);
  const comparing = Boolean(comparisonId && comparison.data);

  const rows = useMemo(
    () =>
      mergeSeries(
        primary.data?.dailyBreakdown ?? [],
        comparing ? comparison.data?.dailyBreakdown : []
      ),
    [primary.data, comparison.data, comparing]
  );

  const exportChart = useCallback(
    (chart: AnalyticsChartId) => {
      const name = `agent-${sanitizeFilenameSegment(id) || 'unknown'}-${chart}-${period}.csv`;
      downloadTextFile(buildChartCsv(chart, rows, comparing), name, CSV_MIME_TYPE);
    },
    [comparing, id, period, rows]
  );

  const summary = primary.data;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <Link to="/agents" className={styles.backLink}>
            <ArrowLeft size={14} aria-hidden="true" /> Agents
          </Link>
          <h1 className={styles.title}>Agent analytics</h1>
          <p className={styles.subtitle}>{id}</p>
        </div>

        <div className={styles.controls}>
          <div className={styles.periods} role="group" aria-label="Period">
            {METRICS_PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                className={styles.periodButton}
                aria-pressed={period === p}
                onClick={() => setPeriod(p)}
              >
                {p}
              </button>
            ))}
          </div>

          {comparisonId ? (
            <button
              type="button"
              className={styles.compareButton}
              onClick={() => setComparisonId(null)}
            >
              <X size={14} aria-hidden="true" /> Stop comparing
            </button>
          ) : (
            <button
              type="button"
              className={styles.compareButton}
              aria-expanded={pickerOpen}
              onClick={() => setPickerOpen((open) => !open)}
            >
              <GitCompare size={14} aria-hidden="true" /> Compare with another agent
            </button>
          )}
        </div>
      </header>

      {pickerOpen && !comparisonId && (
        <div className={styles.picker}>
          <label>
            <span className={styles.pickerLabel}>Agent to compare</span>
            <select
              defaultValue=""
              disabled={!agents}
              onChange={(e) => {
                if (!e.target.value) return;
                setComparisonId(e.target.value);
                setPickerOpen(false);
              }}
            >
              <option value="" disabled>
                {agents
                  ? 'Choose an agent…'
                  : agentsError
                    ? 'Could not load agents'
                    : 'Loading agents…'}
              </option>
              {agents
                ?.filter((a) => a.id !== id)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
      )}

      {primary.error && (
        <div className={styles.error} role="alert">
          <span>Failed to load metrics: {primary.error}</span>
          <button type="button" className={styles.compareButton} onClick={primary.refetch}>
            Retry
          </button>
        </div>
      )}
      {comparisonId && comparison.error && (
        <p className={styles.notice} role="status">
          Comparison unavailable: {comparison.error}
        </p>
      )}

      {summary && (
        <dl className={styles.kpis}>
          <div>
            <dt>Success rate</dt>
            <dd>{(summary.successRate * 100).toFixed(1)}%</dd>
          </div>
          <div>
            <dt>Avg latency</dt>
            <dd>{Math.round(summary.avgLatencyMs)} ms</dd>
          </div>
          <div>
            <dt>p99 latency</dt>
            <dd>{Math.round(summary.p99LatencyMs)} ms</dd>
          </div>
          <div>
            <dt>Total tasks</dt>
            <dd>{summary.totalTasks}</dd>
          </div>
          <div>
            <dt>XLM earned</dt>
            <dd>{summary.totalXLMEarned.toFixed(2)}</dd>
          </div>
        </dl>
      )}

      <div className={styles.grid}>
        {CHARTS.map(({ id: chart, title }) => (
          <AnalyticsChartCard
            key={chart}
            title={title}
            onExport={() => exportChart(chart)}
            exportDisabled={rows.length === 0}
          >
            {primary.loading && !primary.data ? (
              <SkeletonChart />
            ) : (
              <AgentAnalyticsChart
                chart={chart}
                data={rows}
                comparisonName={comparing ? comparisonName : null}
              />
            )}
          </AnalyticsChartCard>
        ))}
      </div>
    </div>
  );
};

export default AgentAnalyticsPage;
