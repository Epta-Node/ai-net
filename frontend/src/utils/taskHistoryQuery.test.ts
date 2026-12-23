import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TASK_SORT,
  EMPTY_TASK_FILTERS,
  buildTaskCsv,
  normalizeTaskRow,
  parseTaskHistoryParams,
  serializeTaskHistoryParams,
  sortTasks,
  taskMatchesQuery,
  type TaskSummary,
} from './taskHistoryQuery';
import { formatCsvField, toCsv } from './csv';

const task = (overrides: Partial<TaskSummary>): TaskSummary => ({
  taskId: 't',
  prompt: 'p',
  status: 'completed',
  xlmSpent: 1,
  createdAt: '2026-06-15T12:00:00.000Z',
  updatedAt: '2026-06-15T12:05:00.000Z',
  ...overrides,
});

describe('URL serialisation', () => {
  it('round-trips every filter, the sort and the page', () => {
    const state = {
      filters: {
        statuses: ['completed' as const, 'failed' as const],
        dateFrom: '2026-06-01',
        dateTo: '2026-06-30',
        xlmMin: 2,
        xlmMax: 10.5,
        q: 'liquidity',
      },
      sort: { key: 'xlmSpent' as const, dir: 'asc' as const },
      page: 3,
    };
    const params = new URLSearchParams(serializeTaskHistoryParams(state));
    expect(parseTaskHistoryParams(params)).toEqual(state);
  });

  it('writes nothing for the default view', () => {
    expect(
      serializeTaskHistoryParams({ filters: EMPTY_TASK_FILTERS, sort: DEFAULT_TASK_SORT, page: 1 })
    ).toEqual({});
  });

  it('drops unknown statuses, malformed dates and bad numbers', () => {
    const parsed = parseTaskHistoryParams(
      new URLSearchParams(
        'status=completed,bogus&from=yesterday&xlmMin=-1&xlmMax=abc&page=0&sort=nope'
      )
    );
    expect(parsed.filters.statuses).toEqual(['completed']);
    expect(parsed.filters.dateFrom).toBe('');
    expect(parsed.filters.xlmMin).toBeNull();
    expect(parsed.filters.xlmMax).toBeNull();
    expect(parsed.page).toBe(1);
    expect(parsed.sort).toEqual(DEFAULT_TASK_SORT);
  });
});

describe('taskMatchesQuery', () => {
  it('keeps only the selected statuses', () => {
    const filters = { ...EMPTY_TASK_FILTERS, statuses: ['completed' as const] };
    expect(taskMatchesQuery(task({ status: 'completed' }), filters)).toBe(true);
    expect(taskMatchesQuery(task({ status: 'failed' }), filters)).toBe(false);
  });

  it('excludes tasks outside the date range, inclusive of both end days', () => {
    const filters = { ...EMPTY_TASK_FILTERS, dateFrom: '2026-06-10', dateTo: '2026-06-20' };
    expect(taskMatchesQuery(task({ createdAt: '2026-06-09T23:59:59.999Z' }), filters)).toBe(false);
    expect(taskMatchesQuery(task({ createdAt: '2026-06-10T00:00:00.000Z' }), filters)).toBe(true);
    expect(taskMatchesQuery(task({ createdAt: '2026-06-20T23:59:59.999Z' }), filters)).toBe(true);
    expect(taskMatchesQuery(task({ createdAt: '2026-06-21T00:00:00.000Z' }), filters)).toBe(false);
  });

  it('applies the XLM range', () => {
    const filters = { ...EMPTY_TASK_FILTERS, xlmMin: 2, xlmMax: 5 };
    expect(taskMatchesQuery(task({ xlmSpent: 1.9 }), filters)).toBe(false);
    expect(taskMatchesQuery(task({ xlmSpent: 2 }), filters)).toBe(true);
    expect(taskMatchesQuery(task({ xlmSpent: 5.1 }), filters)).toBe(false);
  });
});

describe('sortTasks', () => {
  const rows = [
    task({ taskId: 'a', status: 'failed', xlmSpent: 3, createdAt: '2026-01-02T00:00:00Z' }),
    task({ taskId: 'b', status: 'queued', xlmSpent: 1, createdAt: '2026-01-03T00:00:00Z' }),
    task({ taskId: 'c', status: 'completed', xlmSpent: 2, createdAt: '2026-01-01T00:00:00Z' }),
  ];
  const ids = (list: TaskSummary[]) => list.map((t) => t.taskId);

  it('sorts by submission date, newest first by default', () => {
    expect(ids(sortTasks(rows, DEFAULT_TASK_SORT))).toEqual(['b', 'a', 'c']);
  });
  it('sorts by status in lifecycle order', () => {
    expect(ids(sortTasks(rows, { key: 'status', dir: 'asc' }))).toEqual(['b', 'c', 'a']);
  });
  it('sorts by XLM spent', () => {
    expect(ids(sortTasks(rows, { key: 'xlmSpent', dir: 'desc' }))).toEqual(['a', 'c', 'b']);
  });
});

describe('normalizeTaskRow', () => {
  it('maps the API row and falls back to a DAG cost estimate', () => {
    const row = normalizeTaskRow({
      id: 'task_1',
      prompt: 'x',
      status: 'queued',
      dagJson: JSON.stringify([{ agentType: 'research' }, { agentType: 'coding' }]),
      createdAt: '2026-01-01T00:00:00Z',
    });
    expect(row.taskId).toBe('task_1');
    expect(row.xlmSpent).toBeCloseTo(1.7);
    expect(row.updatedAt).toBe('2026-01-01T00:00:00Z');
  });
});

describe('CSV', () => {
  it('quotes per RFC 4180 and uses CRLF', () => {
    expect(formatCsvField('a,b')).toBe('"a,b"');
    expect(formatCsvField('say "hi"')).toBe('"say ""hi"""');
    expect(formatCsvField('line\nbreak')).toBe('"line\nbreak"');
    expect(formatCsvField(-3)).toBe('-3');
    expect(formatCsvField('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(toCsv(['a', 'b'], [[1, 'x']])).toBe('a,b\r\n1,x\r\n');
  });

  it('truncates the prompt to 100 chars and writes ISO 8601 dates', () => {
    const csv = buildTaskCsv([
      task({ prompt: 'p'.repeat(150), createdAt: '2026-06-15T12:00:00Z' }),
    ]);
    const [header, row] = csv.trimEnd().split('\r\n');
    expect(header).toBe('taskId,status,prompt,xlmSpent,createdAt,updatedAt');
    const prompt = row.split(',')[2];
    expect(prompt).toHaveLength(100);
    expect(row).toContain('2026-06-15T12:00:00.000Z');
  });
});
