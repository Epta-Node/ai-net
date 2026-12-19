import Database from "better-sqlite3";
import { readFileSync } from "fs";
import path from "path";

const migrationsDir = path.join(__dirname, "migrations", "tasks");
const upSql = readFileSync(path.join(migrationsDir, "009_add_task_list_indexes.up.sql"), "utf8");
const downSql = readFileSync(path.join(migrationsDir, "009_add_task_list_indexes.down.sql"), "utf8");

function explain(db: Database.Database, sql: string, value: string): string[] {
  return (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(value) as Array<{ detail: string }>).map(
    (row) => row.detail,
  );
}

describe("task-list indexes", () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(":memory:");
    db.pragma("automatic_index = OFF");
    db.exec(`
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        prompt TEXT NOT NULL,
        walletPublicKey TEXT NOT NULL,
        status TEXT NOT NULL,
        createdAt TEXT NOT NULL
      );
    `);

    const insert = db.prepare(
      "INSERT INTO tasks (id, prompt, walletPublicKey, status, createdAt) VALUES (?, ?, ?, ?, ?)",
    );
    const insertFixture = db.transaction(() => {
      for (let i = 0; i < 50_000; i += 1) {
        insert.run(
          `task-${i}`,
          `fixture prompt ${i}`,
          `wallet-${i % 500}`,
          i % 4 === 0 ? "completed" : "queued",
          new Date(Date.UTC(2025, 0, 1) + i * 1_000).toISOString(),
        );
      }
    });
    insertFixture();
  });

  afterEach(() => db.close());

  it("uses indexes for wallet and status list scans on a 50k-row fixture", () => {
    const walletQuery = "SELECT id FROM tasks WHERE walletPublicKey = ? ORDER BY createdAt DESC LIMIT 20";
    const statusQuery = "SELECT id FROM tasks WHERE status = ? ORDER BY createdAt DESC LIMIT 20";

    expect(explain(db, walletQuery, "wallet-42").join(" ")).toMatch(/SCAN tasks/);
    expect(explain(db, statusQuery, "completed").join(" ")).toMatch(/SCAN tasks/);

    db.exec(upSql);

    const walletPlan = explain(db, walletQuery, "wallet-42").join(" ");
    const statusPlan = explain(db, statusQuery, "completed").join(" ");
    expect(walletPlan).toContain("idx_tasks_wallet_created_at");
    expect(statusPlan).toContain("idx_tasks_status_created_at");
    expect(walletPlan).not.toMatch(/SCAN tasks/);
    expect(statusPlan).not.toMatch(/SCAN tasks/);

    db.exec(downSql);
    const indexNames = (db.pragma("index_list(tasks)") as Array<{ name: string }>).map((i) => i.name);
    expect(indexNames).not.toContain("idx_tasks_wallet_created_at");
    expect(indexNames).not.toContain("idx_tasks_status_created_at");
  });
});