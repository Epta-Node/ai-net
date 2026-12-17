import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AgentAnalyticsPage from './AgentAnalyticsPage';
import AnalyticsTooltip from '../components/agents/AnalyticsTooltip';
import type { AgentMetrics, TimePoint } from '../services/agentMetricsService';
import { COMPARISON_DASH, SERIES_COLORS } from '../utils/agentAnalytics';

// Each test mounts four SVG charts; under a full parallel run that can take
// longer than the 5s default.
vi.setConfig({ testTimeout: 15_000 });

// jsdom has no layout, so give the charts real pixel dimensions (see
// AgentReputationRadar.test.tsx). The width is switchable per test.
let chartWidth = 1200;
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({
      children,
      height,
    }: {
      children: React.ReactElement;
      height: number;
    }) => (
      <div data-testid="chart-container" style={{ width: chartWidth, height }}>
        {React.cloneElement(children, { width: chartWidth, height })}
      </div>
    ),
  };
});

const getAgentMetrics = vi.fn();
vi.mock('../services/agentMetricsService', async () => {
  const actual = await vi.importActual<typeof import('../services/agentMetricsService')>(
    '../services/agentMetricsService'
  );
  return { ...actual, getAgentMetrics: (...args: unknown[]) => getAgentMetrics(...args) };
});
vi.mock('../services/api', () => ({
  getAgents: vi.fn(async () => [
    { id: 'agent-1', name: 'Research One' },
    { id: 'agent-2', name: 'Coder Two' },
  ]),
}));
const downloadTextFile = vi.fn();
vi.mock('../utils/download', async () => {
  const actual = await vi.importActual<typeof import('../utils/download')>('../utils/download');
  return { ...actual, downloadTextFile: (...args: unknown[]) => downloadTextFile(...args) };
});

const day = (date: string, i: number): TimePoint => ({
  date,
  successRate: 0.8 + i / 100,
  p50LatencyMs: 100 + i,
  p95LatencyMs: 200 + i,
  p99LatencyMs: 300 + i,
  xlmEarned: 1.5 + i,
  completed: 10 + i,
  failed: i,
});

const fixture = (offset = 0): AgentMetrics => ({
  successRate: 0.82,
  avgLatencyMs: 140,
  p99LatencyMs: 310,
  totalTasks: 42,
  totalXLMEarned: 12.5,
  dailyBreakdown: ['2026-06-01', '2026-06-02', '2026-06-03'].map((d, i) => day(d, i + offset)),
});

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/agents/agent-1/analytics']}>
      <Routes>
        <Route path="/agents/:id/analytics" element={<AgentAnalyticsPage />} />
      </Routes>
    </MemoryRouter>
  );
}

const charts = () => screen.getAllByRole('region');

describe('AgentAnalyticsPage (#1018)', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    chartWidth = 1200;
    getAgentMetrics.mockReset();
    getAgentMetrics.mockImplementation(async (id: string) => fixture(id === 'agent-2' ? 5 : 0));
    downloadTextFile.mockReset();
    consoleError = vi.spyOn(console, 'error');
  });
  afterEach(() => consoleError.mockRestore());

  it('renders all 4 charts for a fixture dataset without errors', async () => {
    renderPage();
    await waitFor(() =>
      expect(document.querySelectorAll('.recharts-wrapper > svg.recharts-surface').length).toBe(4)
    );

    expect(charts().map((c) => c.getAttribute('aria-label'))).toEqual([
      'Success rate',
      'Latency distribution',
      'XLM earned per day',
      'Task volume',
    ]);
    // No widget boundary tripped.
    expect(screen.queryByRole('img', { name: /unavailable/ })).not.toBeInTheDocument();
    expect(consoleError).not.toHaveBeenCalled();
    // The latency chart draws one bar per percentile per day.
    expect(within(charts()[1]).getAllByText(/^p(50|95|99)$/).length).toBeGreaterThanOrEqual(3);
  });

  it('re-fetches metrics with the new period param', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(getAgentMetrics).toHaveBeenCalledWith('agent-1', '7d'));

    await user.click(screen.getByRole('button', { name: '30d' }));
    await waitFor(() => expect(getAgentMetrics).toHaveBeenLastCalledWith('agent-1', '30d'));
    expect(screen.getByRole('button', { name: '30d' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: '90d' }));
    await waitFor(() => expect(getAgentMetrics).toHaveBeenLastCalledWith('agent-1', '90d'));
  });

  it('comparison mode adds a dashed overlay in a different colour to all 4 charts', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() =>
      expect(document.querySelectorAll('.recharts-wrapper > svg.recharts-surface').length).toBe(4)
    );
    expect(document.querySelectorAll('.comparison-series')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: /compare with another agent/i }));
    const select = await screen.findByRole('combobox', { name: /agent to compare/i });
    await waitFor(() =>
      expect(within(select).getByRole('option', { name: 'Coder Two' })).toBeInTheDocument()
    );
    // The current agent is not offered as its own comparison.
    expect(within(select).queryByRole('option', { name: 'Research One' })).not.toBeInTheDocument();
    await user.selectOptions(select, 'agent-2');

    await waitFor(() => expect(getAgentMetrics).toHaveBeenCalledWith('agent-2', '7d'));
    await waitFor(() => {
      for (const chart of charts()) {
        const overlay = chart.querySelector('.comparison-series path.recharts-curve');
        expect(overlay).not.toBeNull();
        expect(overlay).toHaveAttribute('stroke-dasharray', COMPARISON_DASH);
        expect(overlay).toHaveAttribute('stroke', SERIES_COLORS.comparison);
      }
    });
    const primaryColours = Object.entries(SERIES_COLORS)
      .filter(([k]) => k !== 'comparison')
      .map(([, v]) => v);
    expect(primaryColours).not.toContain(SERIES_COLORS.comparison);
  });

  it('"Export chart data as CSV" on the latency chart downloads the p50/p95/p99 values', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() =>
      expect(document.querySelectorAll('.recharts-wrapper > svg.recharts-surface').length).toBe(4)
    );

    await user.click(
      screen.getByRole('button', { name: /export chart data as csv: latency distribution/i })
    );

    expect(downloadTextFile).toHaveBeenCalledTimes(1);
    const [csv, filename, mime] = downloadTextFile.mock.calls[0];
    expect(csv).toBe(
      'date,p50LatencyMs,p95LatencyMs,p99LatencyMs\r\n' +
        '2026-06-01,100,200,300\r\n' +
        '2026-06-02,101,201,301\r\n' +
        '2026-06-03,102,202,302\r\n'
    );
    expect(filename).toBe('agent-agent-1-latency-7d.csv');
    expect(mime).toContain('text/csv');
  });

  it.each([400, 1200])('charts fill the available width at %ipx', async (width) => {
    chartWidth = width;
    renderPage();
    await waitFor(() =>
      expect(document.querySelectorAll('.recharts-wrapper > svg.recharts-surface').length).toBe(4)
    );
    for (const svg of Array.from(
      document.querySelectorAll('.recharts-wrapper > svg.recharts-surface')
    )) {
      expect(svg).toHaveAttribute('width', String(width));
    }
  });
});

describe('AnalyticsTooltip', () => {
  it('shows the exact value and the date of the hovered point', () => {
    render(
      <AnalyticsTooltip
        active
        label="2026-06-02"
        formatValue={(v) => `${v} ms`}
        payload={[
          { name: 'p50', value: 101, color: '#000', dataKey: 'p50LatencyMs' },
          { name: 'p99', value: 301, color: '#111', dataKey: 'p99LatencyMs' },
        ]}
      />
    );
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Jun 2, 2026');
    expect(tooltip).toHaveTextContent('p50: 101 ms');
    expect(tooltip).toHaveTextContent('p99: 301 ms');
  });

  it('renders nothing when inactive', () => {
    const { container } = render(<AnalyticsTooltip active={false} payload={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
