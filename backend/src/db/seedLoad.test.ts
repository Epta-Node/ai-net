/**
 * Deterministic load seeding.
 */
import path from "path";
import Database from "better-sqlite3";

import {
  createSeedRng,
  generateSeedData,
  hashSeed,
  writeSeedData,
  writeStatsMirror,
  type SeedLoadOptions,
} from "./seedLoad";
import { migrateToLatest } from "./migrator";
import { getStats } from "./stats";

const BASE = Date.UTC(2026, 0, 15, 12, 0, 0);

function options(overrides: Partial<SeedLoadOptions> = {}): SeedLoadOptions {
  return { agents: 5, tasks: 10, payments: 20, seed: "unit-seed", baseTime: BASE, ...overrides };
}

function migratedDb(name: string): Database.Database {
  const db = new Database(":memory:");
  migrateToLatest(db, path.join(__dirname, "migrations", name));
  return db;
}

describe("deterministic seed generation", () => {
  it("hashes a seed string reproducibly", () => {
    expect(hashSeed("ai-net-load")).toBe(hashSeed("ai-net-load"));
    expect(hashSeed("ai-net-load")).not.toBe(hashSeed("other-seed"));
    const rng = createSeedRng("fixed");
    const other = createSeedRng("fixed");
    expect(Array.from({ length: 10 }, () => rng())).toEqual(
      Array.from({ length: 10 }, () => other()),
    );
  });

  it("produces identical rows for the same seed", () => {
    expect(generateSeedData(options())).toEqual(generateSeedData(options()));
  });

  it("produces different rows for a different seed", () => {
    expect(generateSeedData(options()).tasks[0]).not.toEqual(
      generateSeedData(options({ seed: "other" })).tasks[0],
    );
  });

  it("keeps payments and DAGs referencing generated rows", () => {
    const data = generateSeedData(options());
    const taskIds = new Set(data.tasks.map((task) => task.id));
    const agentIds = new Set(data.agents.map((agent) => agent.id));

    expect(data.payments.length).toBe(20);
    for (const payment of data.payments) expect(taskIds.has(payment.taskId)).toBe(true);
    for (const task of data.tasks) {
      for (const node of JSON.parse(task.dagJson) as Array<{ agentId: string }>) {
        expect(agentIds.has(node.agentId)).toBe(true);
      }
    }
    expect(new Set(data.payments.map((p) => `${p.taskId}:${p.nodeId}`)).size).toBe(20);
  });
});

describe("seeded database", () => {
  it("repeats cleanly and yields sane stats aggregates", async () => {
    const dbs = {
      agents: migratedDb("agents"),
      tasks: migratedDb("tasks"),
      payments: migratedDb("payments"),
    };
    try {
      const data = generateSeedData(options());
      const first = writeSeedData(data, dbs);
      writeStatsMirror(data, dbs.tasks);

      const checksum = () =>
        (dbs.tasks.prepare("SELECT group_concat(id || ':' || status) AS c FROM tasks ORDER BY id").get() as { c: string }).c;
      const before = checksum();

      // Same seed, second run: identical rows (no duplicates, no drift).
      writeSeedData(generateSeedData(options()), dbs);
      writeStatsMirror(generateSeedData(options()), dbs.tasks);
      expect(checksum()).toBe(before);
      expect(first.tasks).toBe(10);

      const stats = await getStats(dbs.tasks, new Date(BASE + 60 * 60 * 1000));
      expect(stats.totalAgents).toBe(5);
      expect(stats.totalTasks).toBe(10);
      expect(stats.totalXLMTransacted).toBeGreaterThan(0);
      expect(stats.uptimePercent).toBeGreaterThanOrEqual(0);
      expect(stats.uptimePercent).toBeLessThanOrEqual(100);
      expect(stats.tasksLast24h).toHaveLength(24);
      expect(stats.tasksLast24h.some((point) => point.value > 0)).toBe(true);
      expect(stats.xlmLast24h.some((point) => point.value > 0)).toBe(true);
    } finally {
      for (const db of Object.values(dbs)) db.close();
    }
  });

  it("writes 25k rows well inside the 60s budget", () => {
    const dbs = {
      agents: migratedDb("agents"),
      tasks: migratedDb("tasks"),
      payments: migratedDb("payments"),
    };
    try {
      const started = Date.now();
      const result = writeSeedData(
        generateSeedData(options({ agents: 500, tasks: 5000, payments: 20000 })),
        dbs,
      );
      const elapsed = Date.now() - started;
      expect(result).toMatchObject({ agents: 500, tasks: 5000, payments: 20000 });
      expect(elapsed).toBeLessThan(60_000);
    } finally {
      for (const db of Object.values(dbs)) db.close();
    }
  });
});
