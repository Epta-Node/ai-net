import { describe, expect, it } from 'vitest';
import { buildChartCsv, mergeSeries } from './agentAnalytics';
import type { TimePoint } from '../services/agentMetricsService';

const point = (date: string, n: number): TimePoint => ({
  date,
  successRate: n / 10,
  p50LatencyMs: n * 100,
  p95LatencyMs: n * 200,
  p99LatencyMs: n * 300,
  xlmEarned: n,
  completed: n,
  failed: 1,
});

describe('mergeSeries', () => {
  it('joins both agents by date in chronological order', () => {
    const rows = mergeSeries(
      [point('2026-06-02', 2), point('2026-06-01', 1)],
      [point('2026-06-03', 5)]
    );
    expect(rows.map((r) => r.date)).toEqual(['2026-06-01', '2026-06-02', '2026-06-03']);
    expect(rows[0].p99LatencyMs).toBe(300);
    expect(rows[0].cmpP99LatencyMs).toBeUndefined();
    expect(rows[2]).toMatchObject({ cmpP99LatencyMs: 1500, cmpTotalTasks: 6 });
    expect(rows[2].p99LatencyMs).toBeUndefined();
  });
});

describe('buildChartCsv', () => {
  const rows = mergeSeries(
    [point('2026-06-01', 1), point('2026-06-02', 2)],
    [point('2026-06-01', 3)]
  );

  it('exports the exact p50/p95/p99 values of the latency chart', () => {
    expect(buildChartCsv('latency', rows, false)).toBe(
      'date,p50LatencyMs,p95LatencyMs,p99LatencyMs\r\n' +
        '2026-06-01,100,200,300\r\n' +
        '2026-06-02,200,400,600\r\n'
    );
  });

  it('adds the comparison column only while comparing', () => {
    const csv = buildChartCsv('taskVolume', rows, true);
    expect(csv.split('\r\n')[0]).toBe('date,completed,failed,comparisonTotalTasks');
    expect(csv.split('\r\n')[1]).toBe('2026-06-01,1,1,4');
    expect(csv.split('\r\n')[2]).toBe('2026-06-02,2,1,');
  });
});
