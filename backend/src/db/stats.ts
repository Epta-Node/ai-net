import type { CostTotalsSummary, StatsResponse, TimePoint } from '../types/stats';
import { countDlqItems } from './dlq';

import Database from 'better-sqlite3';

export type DbClient = Database.Database;

const MS_PER_HOUR = 60 * 60 * 1000;
const STROOP_FACTOR = 1e7;

function normalizeDecimal(value: number): number {
  return Math.round(value * STROOP_FACTOR) / STROOP_FACTOR;
}

/**
 * The payments table is named the same in every deployment but its amount
 * column is not: the current schema stores stroops in `amountStroops`, while
 * older/legacy fixtures use `amount`. Probe once per handle so the public
 * stats endpoint works against both.
 */
const paymentAmountColumns = new WeakMap<DbClient, string>();

function paymentAmountColumn(db: DbClient): string {
  const cached = paymentAmountColumns.get(db);
  if (cached) return cached;
  const columns = db.prepare("PRAGMA table_info(payments)").all() as Array<{ name: string }>;
  const column = columns.some((column) => column.name === "amountStroops")
    ? '"amountStroops"'
    : "amount";
  paymentAmountColumns.set(db, column);
  return column;
}

function truncateToHour(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours()));
}

function buildHourlySeries(start: Date, end: Date, rows: Array<{ hour: string; value: number }>): TimePoint[] {
  const points: TimePoint[] = [];
  const map = new Map(rows.map((row) => [truncateToHour(new Date(row.hour)).toISOString(), row.value]));
  for (let timestamp = start.getTime(); timestamp <= end.getTime(); timestamp += MS_PER_HOUR) {
    const iso = new Date(timestamp).toISOString();
    points.push({ timestamp: iso, value: map.get(iso) ?? 0 });
  }
  return points;
}

async function queryCount(db: DbClient, queryText: string, params: unknown[] = []): Promise<number> {
  const result = db.prepare(queryText).get(...params) as { count: number } | undefined;
  return Number(result?.count ?? 0);
}

async function getTotalAgents(db: DbClient): Promise<number> {
  return queryCount(db, 'SELECT COUNT(*) AS count FROM agents');
}

async function getTotalTasks(db: DbClient): Promise<number> {
  return queryCount(db, 'SELECT COUNT(*) AS count FROM tasks');
}

async function getTotalXLMTransacted(db: DbClient): Promise<number> {
  const result = db.prepare(
    `SELECT COALESCE(SUM(CAST(${paymentAmountColumn(db)} AS REAL)), 0) AS amount
       FROM payments WHERE status = 'released'`
  ).get() as { amount: string | number } | undefined;
  const rawAmount = Number(result?.amount ?? 0);
  return normalizeDecimal(rawAmount / STROOP_FACTOR);
}

async function getUptimePercent(db: DbClient, since: Date): Promise<number> {
  const result = db.prepare(
    "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed FROM tasks WHERE \"createdAt\" >= ?"
  ).get(since.toISOString()) as { total: string | number; completed: string | number } | undefined;

  const total = Number(result?.total ?? 0);
  const completed = Number(result?.completed ?? 0);
  if (total === 0) {
    return 100;
  }

  return normalizeDecimal((completed / total) * 100);
}

async function getTasksHourlyCounts(db: DbClient, since: Date): Promise<Array<{ hour: string; value: number }>> {
  const rows = db.prepare(
    "SELECT strftime('%Y-%m-%d %H:00:00Z', \"createdAt\") AS hour, COUNT(*) AS count FROM tasks WHERE \"createdAt\" >= ? GROUP BY hour ORDER BY hour"
  ).all(since.toISOString()) as Array<{ hour: string; count: string | number }>;

  return rows.map((row) => ({ hour: row.hour, value: Number(row.count ?? 0) }));
}

async function getXLMHourlyTotals(db: DbClient, since: Date): Promise<Array<{ hour: string; value: number }>> {
  const rows = db.prepare(
    `SELECT strftime('%Y-%m-%d %H:00:00Z', "createdAt") AS hour,
            COALESCE(SUM(CAST(${paymentAmountColumn(db)} AS REAL)), 0) AS sum
       FROM payments WHERE status = 'released' AND "createdAt" >= ?
      GROUP BY hour ORDER BY hour`
  ).all(since.toISOString()) as Array<{ hour: string; sum: string | number }>;

  return rows.map((row) => ({ hour: row.hour, value: normalizeDecimal(Number(row.sum ?? 0) / STROOP_FACTOR) }));
}

const MS_PER_DAY = 24 * MS_PER_HOUR;

function truncateToDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function buildDailySeries(start: Date, end: Date, rows: Array<{ day: string; value: number }>): TimePoint[] {
  const points: TimePoint[] = [];
  const map = new Map(rows.map((row) => [truncateToDay(new Date(row.day)).toISOString(), row.value]));
  for (let timestamp = start.getTime(); timestamp <= end.getTime(); timestamp += MS_PER_DAY) {
    const iso = new Date(timestamp).toISOString();
    points.push({ timestamp: iso, value: map.get(iso) ?? 0 });
  }
  return points;
}

async function getTasksDailyCounts(db: DbClient, since: Date): Promise<Array<{ day: string; value: number }>> {
  const rows = db.prepare(
    "SELECT strftime('%Y-%m-%d', \"createdAt\") AS day, COUNT(*) AS count FROM tasks WHERE \"createdAt\" >= ? GROUP BY day ORDER BY day"
  ).all(since.toISOString()) as Array<{ day: string; count: string | number }>;
  return rows.map((row) => ({ day: row.day + 'T00:00:00.000Z', value: Number(row.count ?? 0) }));
}

async function getXLMDailyTotals(db: DbClient, since: Date): Promise<Array<{ day: string; value: number }>> {
  const rows = db.prepare(
    `SELECT strftime('%Y-%m-%d', "createdAt") AS day,
            COALESCE(SUM(CAST(${paymentAmountColumn(db)} AS REAL)), 0) AS sum
       FROM payments WHERE status = 'released' AND "createdAt" >= ?
      GROUP BY day ORDER BY day`
  ).all(since.toISOString()) as Array<{ day: string; sum: string | number }>;
  return rows.map((row) => ({ day: row.day + 'T00:00:00.000Z', value: normalizeDecimal(Number(row.sum ?? 0) / STROOP_FACTOR) }));
}

/**
 * Whether the cost tables exist yet.
 *
 * The stats endpoint is public and cached, and it must not start 500ing because
 * a deployment predates migration 005 or the table was never created. One
 * schema probe per call is cheap next to the eight aggregate queries beside it.
 */
/** Columns actually present in `task_costs` (older schemas have fewer). */
const costColumnsCache = new WeakMap<DbClient, Set<string>>();

function costColumns(db: DbClient): Set<string> {
  const cached = costColumnsCache.get(db);
  if (cached) return cached;
  const columns = db.prepare("PRAGMA table_info(task_costs)").all() as Array<{ name: string }>;
  const names = new Set(columns.map((column) => column.name));
  costColumnsCache.set(db, names);
  return names;
}

/** Sum a column only when this schema has it; otherwise report a stable zero. */
function sumIfPresent(db: DbClient, column: string, alias: string): string {
  return costColumns(db).has(column)
    ? `COALESCE(SUM("${column}"), 0) AS ${alias}`
    : `0 AS ${alias}`;
}

function costTablesExist(db: DbClient): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'task_costs'")
    .get() as { name?: string } | undefined;
  return Boolean(row?.name);
}

async function getCostDailyTotals(db: DbClient, since: Date): Promise<Array<{ day: string; value: number }>> {
  if (!costTablesExist(db)) return [];
  // `task_costs` is upserted, so a task contributes exactly one row. Rows are
  // keyed on createdAt, which is the task start time and is therefore stable
  // across the periodic in-flight flushes.
  const rows = db.prepare(
    "SELECT strftime('%Y-%m-%d', \"createdAt\") AS day, COALESCE(SUM(\"costUsd\"), 0) AS sum FROM task_costs WHERE \"createdAt\" >= ? GROUP BY day ORDER BY day"
  ).all(since.toISOString()) as Array<{ day: string; sum: string | number }>;
  return rows.map((row) => ({ day: row.day + 'T00:00:00.000Z', value: Number(row.sum ?? 0) }));
}

const EMPTY_COST_TOTALS: Omit<CostTotalsSummary, 'costLast7d'> = {
  tasks: 0,
  calls: 0,
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  costUsd: 0,
  overBudgetTasks: 0,
};

/**
 * Platform-wide LLM spend rollup (Issue #390).
 *
 * Aggregated from `task_costs` rather than summed live, so the number survives
 * a restart. Returns zeros when the table is empty or absent (fresh install, or
 * before the 005 migration has run) instead of throwing — stats must not 500
 * because cost tracking is unavailable.
 */
async function getCostTotals(db: DbClient): Promise<Omit<CostTotalsSummary, 'costLast7d'>> {
  if (!costTablesExist(db)) return EMPTY_COST_TOTALS;

  const overBudget = costColumns(db).has("exceeded")
    ? "COALESCE(SUM(CASE WHEN exceeded = 1 THEN 1 ELSE 0 END), 0) AS overBudgetTasks"
    : "0 AS overBudgetTasks";
  const row = db.prepare(
    `SELECT
       COUNT(*) AS tasks,
       ${sumIfPresent(db, "calls", "calls")},
       ${sumIfPresent(db, "promptTokens", "promptTokens")},
       ${sumIfPresent(db, "completionTokens", "completionTokens")},
       ${sumIfPresent(db, "totalTokens", "totalTokens")},
       ${sumIfPresent(db, "costUsd", "costUsd")},
       ${overBudget}
     FROM task_costs`
  ).get() as
    | {
        tasks: number;
        calls: number;
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
        costUsd: number;
        overBudgetTasks: number;
      }
    | undefined;

  if (!row) return EMPTY_COST_TOTALS;

  return {
    tasks: Number(row.tasks ?? 0),
    calls: Number(row.calls ?? 0),
    promptTokens: Number(row.promptTokens ?? 0),
    completionTokens: Number(row.completionTokens ?? 0),
    totalTokens: Number(row.totalTokens ?? 0),
    // 6dp: sub-cent totals must not round to a misleadingly round number.
    costUsd: Math.round(Number(row.costUsd ?? 0) * 1e6) / 1e6,
    overBudgetTasks: Number(row.overBudgetTasks ?? 0),
  };
}

export async function getStats(db: DbClient, now: Date = new Date()): Promise<StatsResponse> {
  const currentHour = truncateToHour(now);
  const start24h = new Date(currentHour.getTime() - 23 * MS_PER_HOUR);
  const uptimeSince = new Date(now.getTime() - 7 * 24 * MS_PER_HOUR);
  const today = truncateToDay(now);
  const start7d = new Date(today.getTime() - 6 * MS_PER_DAY);

  const [totalAgents, totalTasks, uptimePercent, taskRows, xlmRows, totalXLMTransacted, taskDayRows, xlmDayRows, costTotals, costDayRows] = await Promise.all([
    getTotalAgents(db),
    getTotalTasks(db),
    getUptimePercent(db, uptimeSince),
    getTasksHourlyCounts(db, start24h),
    getXLMHourlyTotals(db, start24h),
    getTotalXLMTransacted(db),
    getTasksDailyCounts(db, start7d),
    getXLMDailyTotals(db, start7d),
    getCostTotals(db),
    getCostDailyTotals(db, start7d),
  ]);

  return {
    totalAgents,
    totalTasks,
    uptimePercent,
    totalXLMTransacted,
    tasksLast24h: buildHourlySeries(start24h, currentHour, taskRows),
    xlmLast24h: buildHourlySeries(start24h, currentHour, xlmRows),
    tasksLast7d: buildDailySeries(start7d, today, taskDayRows),
    xlmLast7d: buildDailySeries(start7d, today, xlmDayRows),
    cost: { ...costTotals, costLast7d: buildDailySeries(start7d, today, costDayRows) },
    dlqSize: countDlqItems(db),
  };
}
