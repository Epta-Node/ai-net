/**
 * Filter, sort and export logic for the task history table (#1017).
 *
 * Kept free of React so the URL round-trip, the client-side refinements and
 * the CSV format are unit-testable on their own.
 */
import type { DAGNode } from '../types/api';
import { getTaskCost } from '../hooks/useTaskHistory';
import { toCsv, toIsoDate, truncate } from './csv';

// ─── Types ───────────────────────────────────────────────────────────────────

export const TASK_STATUSES = ['queued', 'running', 'completed', 'failed', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface TaskSummary {
  taskId: string;
  prompt: string;
  status: TaskStatus | string;
  /** XLM spent (or committed) on the task. */
  xlmSpent: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskHistoryQueryFilters {
  statuses: TaskStatus[];
  /** `YYYY-MM-DD`, inclusive; '' for no bound. */
  dateFrom: string;
  /** `YYYY-MM-DD`, inclusive; '' for no bound. */
  dateTo: string;
  xlmMin: number | null;
  xlmMax: number | null;
  /** Free-text search, sent to the server as `q`. */
  q: string;
}

export type TaskSortKey = 'createdAt' | 'status' | 'xlmSpent';
export type SortDirection = 'asc' | 'desc';

export interface TaskSort {
  key: TaskSortKey;
  dir: SortDirection;
}

export const EMPTY_TASK_FILTERS: TaskHistoryQueryFilters = {
  statuses: [],
  dateFrom: '',
  dateTo: '',
  xlmMin: null,
  xlmMax: null,
  q: '',
};

export const DEFAULT_TASK_SORT: TaskSort = { key: 'createdAt', dir: 'desc' };

export const TASK_HISTORY_PAGE_SIZE = 20;

/** Upper end of the XLM budget slider. */
export const XLM_SLIDER_MAX = 100;

// ─── URL serialisation ───────────────────────────────────────────────────────

const SORT_KEYS: readonly TaskSortKey[] = ['createdAt', 'status', 'xlmSpent'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseNumber(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export interface TaskHistoryUrlState {
  filters: TaskHistoryQueryFilters;
  sort: TaskSort;
  page: number;
}

export function parseTaskHistoryParams(params: URLSearchParams): TaskHistoryUrlState {
  const statuses = (params.get('status') ?? '')
    .split(',')
    .filter((s): s is TaskStatus => (TASK_STATUSES as readonly string[]).includes(s));

  const dateFrom = params.get('from') ?? '';
  const dateTo = params.get('to') ?? '';

  const [rawKey, rawDir] = (params.get('sort') ?? '').split(':');
  const sort: TaskSort = SORT_KEYS.includes(rawKey as TaskSortKey)
    ? { key: rawKey as TaskSortKey, dir: rawDir === 'asc' ? 'asc' : 'desc' }
    : DEFAULT_TASK_SORT;

  const page = Number(params.get('page'));

  return {
    filters: {
      statuses: Array.from(new Set(statuses)),
      dateFrom: DATE_RE.test(dateFrom) ? dateFrom : '',
      dateTo: DATE_RE.test(dateTo) ? dateTo : '',
      xlmMin: parseNumber(params.get('xlmMin')),
      xlmMax: parseNumber(params.get('xlmMax')),
      q: params.get('q') ?? '',
    },
    sort,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** Only non-default values are written, so a clean view has a clean URL. */
export function serializeTaskHistoryParams(state: TaskHistoryUrlState): Record<string, string> {
  const { filters, sort, page } = state;
  const out: Record<string, string> = {};
  if (filters.statuses.length) out.status = filters.statuses.join(',');
  if (filters.dateFrom) out.from = filters.dateFrom;
  if (filters.dateTo) out.to = filters.dateTo;
  if (filters.xlmMin !== null) out.xlmMin = String(filters.xlmMin);
  if (filters.xlmMax !== null) out.xlmMax = String(filters.xlmMax);
  if (filters.q) out.q = filters.q;
  if (sort.key !== DEFAULT_TASK_SORT.key || sort.dir !== DEFAULT_TASK_SORT.dir) {
    out.sort = `${sort.key}:${sort.dir}`;
  }
  if (page > 1) out.page = String(page);
  return out;
}

// ─── Normalisation ───────────────────────────────────────────────────────────

/** Loose shape of a row from `GET /api/tasks`; fields vary by API version. */
export interface RawTaskRow {
  id?: string;
  taskId?: string;
  prompt?: string;
  status?: string;
  xlmSpent?: number;
  totalCostXlm?: number;
  maxBudgetXLM?: number;
  dag?: DAGNode[];
  dagJson?: string;
  createdAt?: string;
  updatedAt?: string;
}

function parseDag(row: RawTaskRow): DAGNode[] {
  if (Array.isArray(row.dag)) return row.dag;
  if (typeof row.dagJson === 'string') {
    try {
      const parsed = JSON.parse(row.dagJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function normalizeTaskRow(row: RawTaskRow): TaskSummary {
  const explicit = row.xlmSpent ?? row.totalCostXlm ?? row.maxBudgetXLM;
  const xlmSpent =
    typeof explicit === 'number' && Number.isFinite(explicit)
      ? explicit
      : getTaskCost({ dag: parseDag(row) } as Parameters<typeof getTaskCost>[0]);

  return {
    taskId: row.taskId ?? row.id ?? '',
    prompt: row.prompt ?? '',
    status: row.status ?? 'queued',
    xlmSpent,
    createdAt: row.createdAt ?? '',
    updatedAt: row.updatedAt ?? row.createdAt ?? '',
  };
}

// ─── Client-side refinement ──────────────────────────────────────────────────

const DAY_MS = 86_400_000;

/** Start of `YYYY-MM-DD` in UTC, or null. */
function dayStartUtc(day: string): number | null {
  if (!DATE_RE.test(day)) return null;
  const t = Date.parse(`${day}T00:00:00.000Z`);
  return Number.isNaN(t) ? null : t;
}

/**
 * Applies the filters the API cannot express (multiple statuses, date range,
 * XLM range). Date bounds are whole UTC days and both are inclusive.
 */
export function taskMatchesQuery(task: TaskSummary, filters: TaskHistoryQueryFilters): boolean {
  if (filters.statuses.length && !filters.statuses.includes(task.status as TaskStatus)) {
    return false;
  }

  const created = Date.parse(task.createdAt);
  const from = dayStartUtc(filters.dateFrom);
  const to = dayStartUtc(filters.dateTo);
  if (from !== null && (Number.isNaN(created) || created < from)) return false;
  if (to !== null && (Number.isNaN(created) || created >= to + DAY_MS)) return false;

  if (filters.xlmMin !== null && task.xlmSpent < filters.xlmMin) return false;
  if (filters.xlmMax !== null && task.xlmSpent > filters.xlmMax) return false;

  return true;
}

const STATUS_ORDER: Record<string, number> = {
  queued: 0,
  running: 1,
  completed: 2,
  failed: 3,
  cancelled: 4,
};

export function sortTasks(tasks: readonly TaskSummary[], sort: TaskSort): TaskSummary[] {
  const sign = sort.dir === 'asc' ? 1 : -1;
  const value = (t: TaskSummary): number => {
    switch (sort.key) {
      case 'status':
        return STATUS_ORDER[t.status] ?? Number.MAX_SAFE_INTEGER;
      case 'xlmSpent':
        return t.xlmSpent;
      case 'createdAt':
      default:
        return Date.parse(t.createdAt) || 0;
    }
  };
  // Stable: ties keep server order.
  return tasks
    .map((task, index) => ({ task, index }))
    .sort((a, b) => (value(a.task) - value(b.task)) * sign || a.index - b.index)
    .map(({ task }) => task);
}

// ─── CSV export ──────────────────────────────────────────────────────────────

export const TASK_CSV_HEADERS = [
  'taskId',
  'status',
  'prompt',
  'xlmSpent',
  'createdAt',
  'updatedAt',
];
export const CSV_PROMPT_MAX_CHARS = 100;

/** RFC 4180 CSV; prompt truncated to 100 chars, dates as ISO 8601. */
export function buildTaskCsv(tasks: readonly TaskSummary[]): string {
  return toCsv(
    TASK_CSV_HEADERS,
    tasks.map((t) => [
      t.taskId,
      t.status,
      truncate(t.prompt, CSV_PROMPT_MAX_CHARS),
      t.xlmSpent,
      toIsoDate(t.createdAt),
      toIsoDate(t.updatedAt),
    ])
  );
}
