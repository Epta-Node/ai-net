import type Database from 'better-sqlite3';

export interface DLQItem {
  id: string;
  taskId: string;
  nodeId: string;
  payload: unknown;
  failureReason: string;
  attemptCount: number;
  deadAt: string;
  replayedAt: string | null;
}

interface DLQRow {
  id: string;
  taskId: string;
  nodeId: string;
  payload: string;
  failureReason: string;
  attemptCount: number;
  deadAt: string;
  replayedAt: string | null;
}

export function ensureDlqTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS dlq_items (
      "id" TEXT PRIMARY KEY,
      "taskId" TEXT NOT NULL,
      "nodeId" TEXT NOT NULL,
      "payload" TEXT NOT NULL,
      "failureReason" TEXT NOT NULL,
      "attemptCount" INTEGER NOT NULL,
      "deadAt" TEXT NOT NULL,
      "replayedAt" TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS "idx_dlq_items_task_node"
      ON dlq_items ("taskId", "nodeId");
    CREATE INDEX IF NOT EXISTS "idx_dlq_items_deadAt"
      ON dlq_items ("deadAt");
  `);
}

function toItem(row: DLQRow): DLQItem {
  let payload: unknown = null;
  try {
    payload = JSON.parse(row.payload) as unknown;
  } catch {
    payload = row.payload;
  }
  return {
    id: row.id,
    taskId: row.taskId,
    nodeId: row.nodeId,
    payload,
    failureReason: row.failureReason,
    attemptCount: Number(row.attemptCount),
    deadAt: row.deadAt,
    replayedAt: row.replayedAt,
  };
}

export function insertDlqItem(db: Database.Database, item: DLQItem): boolean {
  ensureDlqTable(db);
  const result = db
    .prepare(
      `INSERT OR IGNORE INTO dlq_items
        ("id", "taskId", "nodeId", "payload", "failureReason", "attemptCount", "deadAt", "replayedAt")
       VALUES (@id, @taskId, @nodeId, @payload, @failureReason, @attemptCount, @deadAt, @replayedAt)`
    )
    .run({
      ...item,
      payload: JSON.stringify(item.payload ?? null),
      replayedAt: item.replayedAt ?? null,
    });
  return result.changes > 0;
}

export function listDlqItems(db: Database.Database, taskId?: string): DLQItem[] {
  ensureDlqTable(db);
  const rows = (taskId === undefined
    ? db.prepare('SELECT * FROM dlq_items ORDER BY "deadAt" DESC').all()
    : db
        .prepare('SELECT * FROM dlq_items WHERE "taskId" = ? ORDER BY "deadAt" DESC')
        .all(taskId)) as DLQRow[];
  return rows.map(toItem);
}

export function getDlqItem(db: Database.Database, id: string): DLQItem | undefined {
  ensureDlqTable(db);
  const row = db.prepare('SELECT * FROM dlq_items WHERE "id" = ?').get(id) as
    | DLQRow
    | undefined;
  return row ? toItem(row) : undefined;
}

export function markDlqReplayed(db: Database.Database, id: string): boolean {
  ensureDlqTable(db);
  const result = db
    .prepare(
      'UPDATE dlq_items SET "replayedAt" = ? WHERE "id" = ? AND "replayedAt" IS NULL'
    )
    .run(new Date().toISOString(), id);
  return result.changes > 0;
}

export function deleteDlqItem(db: Database.Database, id: string): boolean {
  ensureDlqTable(db);
  return db.prepare('DELETE FROM dlq_items WHERE "id" = ?').run(id).changes > 0;
}

export function countDlqItems(db: Database.Database): number {
  const table = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'dlq_items'")
    .get() as { name?: string } | undefined;
  if (!table?.name) return 0;
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM dlq_items WHERE "replayedAt" IS NULL')
    .get() as { count: number };
  return Number(row.count ?? 0);
}

export function purgeDlqItems(db: Database.Database, cutoffIso: string): number {
  ensureDlqTable(db);
  return db
    .prepare('DELETE FROM dlq_items WHERE "deadAt" < ?')
    .run(cutoffIso).changes;
}
