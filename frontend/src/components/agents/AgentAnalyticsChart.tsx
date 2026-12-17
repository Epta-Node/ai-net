import React from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  COMPARISON_DASH,
  SERIES_COLORS,
  formatChartDate,
  type AnalyticsChartId,
  type ChartRow,
} from '../../utils/agentAnalytics';
import AnalyticsTooltip from './AnalyticsTooltip';

export interface AgentAnalyticsChartProps {
  chart: AnalyticsChartId;
  data: ChartRow[];
  /** Name of the comparison agent; when set, a dashed overlay series is drawn. */
  comparisonName?: string | null;
  height?: number;
}

const percent = (v: number) => `${(v * 100).toFixed(1)}%`;
const ms = (v: number) => `${Math.round(v)} ms`;
const xlm = (v: number) => `${v.toFixed(2)} XLM`;
const count = (v: number) => String(v);

const FORMATTERS: Record<AnalyticsChartId, (v: number) => string> = {
  successRate: percent,
  latency: ms,
  xlmEarned: xlm,
  taskVolume: count,
};

const COMPARISON_KEYS: Record<AnalyticsChartId, keyof ChartRow> = {
  successRate: 'cmpSuccessRate',
  latency: 'cmpP99LatencyMs',
  xlmEarned: 'cmpXlmEarned',
  taskVolume: 'cmpTotalTasks',
};

const COMPARISON_LABELS: Record<AnalyticsChartId, string> = {
  successRate: 'success rate',
  latency: 'p99',
  xlmEarned: 'XLM earned',
  taskVolume: 'tasks',
};

/**
 * Draws one of the four analytics charts. All four share a ComposedChart so
 * the comparison agent can be overlaid as a dashed line on any of them.
 * Animations are off: four animated charts mounting together is the main
 * cost on this page.
 */
const AgentAnalyticsChart: React.FC<AgentAnalyticsChartProps> = ({
  chart,
  data,
  comparisonName,
  height = 260,
}) => {
  const format = FORMATTERS[chart];

  const primarySeries = (() => {
    switch (chart) {
      case 'successRate':
        return (
          <Line
            type="monotone"
            dataKey="successRate"
            name="Success rate"
            stroke={SERIES_COLORS.primary}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        );
      case 'latency':
        return [
          <Bar
            key="p50"
            dataKey="p50LatencyMs"
            name="p50"
            fill={SERIES_COLORS.p50}
            isAnimationActive={false}
          />,
          <Bar
            key="p95"
            dataKey="p95LatencyMs"
            name="p95"
            fill={SERIES_COLORS.p95}
            isAnimationActive={false}
          />,
          <Bar
            key="p99"
            dataKey="p99LatencyMs"
            name="p99"
            fill={SERIES_COLORS.p99}
            isAnimationActive={false}
          />,
        ];
      case 'xlmEarned':
        return (
          <Area
            type="monotone"
            dataKey="xlmEarned"
            name="XLM earned"
            stroke={SERIES_COLORS.primary}
            fill={SERIES_COLORS.primary}
            fillOpacity={0.25}
            isAnimationActive={false}
          />
        );
      case 'taskVolume':
        return [
          <Bar
            key="completed"
            dataKey="completed"
            name="Completed"
            stackId="volume"
            fill={SERIES_COLORS.completed}
            isAnimationActive={false}
          />,
          <Bar
            key="failed"
            dataKey="failed"
            name="Failed"
            stackId="volume"
            fill={SERIES_COLORS.failed}
            isAnimationActive={false}
          />,
        ];
    }
  })();

  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
        <XAxis
          dataKey="date"
          tickFormatter={formatChartDate}
          tick={{ fontSize: 11 }}
          minTickGap={16}
        />
        <YAxis
          tickFormatter={format}
          tick={{ fontSize: 11 }}
          width={chart === 'successRate' ? 52 : 64}
          domain={chart === 'successRate' ? [0, 1] : undefined}
        />
        <Tooltip content={<AnalyticsTooltip formatValue={format} />} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {primarySeries}
        {comparisonName && (
          <Line
            type="monotone"
            dataKey={COMPARISON_KEYS[chart]}
            name={`${comparisonName} (${COMPARISON_LABELS[chart]})`}
            stroke={SERIES_COLORS.comparison}
            strokeWidth={2}
            strokeDasharray={COMPARISON_DASH}
            dot={false}
            connectNulls
            isAnimationActive={false}
            className="comparison-series"
          />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
};

export default AgentAnalyticsChart;
