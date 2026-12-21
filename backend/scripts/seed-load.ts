#!/usr/bin/env ts-node
/**
 * Bulk, reproducible load seeder.
 *
 *   npm run db:seed:load -- --agents 500 --tasks 5000 --payments 20000
 *
 * Runs the same migrations as `db:migrate` first, then writes deterministic
 * rows into agents.db / tasks.db / payments.db. Re-running with the same
 * `--seed` replaces only the generated rows, so the result is byte-for-byte
 * identical (within one UTC hour — see `--now` for a fixed clock).
 */

import path from "path";
import Database from "better-sqlite3";
import { migrateToLatest } from "../src/db/migrator";
import {
  defaultSeedBaseTime,
  generateSeedData,
  writeSeedData,
  writeStatsMirror,
  type SeedLoadOptions,
} from "../src/db/seedLoad";

export interface SeedLoadCliOptions {
  options: SeedLoadOptions;
  dbDir: string;
}

const USAGE = `Usage: npm run db:seed:load -- [options]
  --agents N      number of agents         (default 0)
  --tasks N       number of tasks          (default 0)
  --payments N    number of payments       (default 0)
  --seed VALUE    deterministic seed       (default "ai-net-load")
  --now ISO       fixed base timestamp     (default: current UTC hour)
  --db-dir DIR    database directory       (default: cwd)`;

function value(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

function nonNegativeInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative integer (got "${raw}")`);
  }
  return parsed;
}

export function parseSeedLoadArgs(argv: string[]): SeedLoadCliOptions {
  if (argv.includes("--help") || argv.includes("-h")) {
    throw new Error(USAGE);
  }
  const nowRaw = value(argv, "--now");
  const baseTime = nowRaw === undefined ? defaultSeedBaseTime() : Date.parse(nowRaw);
  if (!Number.isFinite(baseTime)) {
    throw new Error(`--now must be an ISO-8601 timestamp (got "${nowRaw}")`);
  }

  return {
    options: {
      agents: nonNegativeInt(value(argv, "--agents"), 0, "--agents"),
      tasks: nonNegativeInt(value(argv, "--tasks"), 0, "--tasks"),
      payments: nonNegativeInt(value(argv, "--payments"), 0, "--payments"),
      seed: value(argv, "--seed") ?? "ai-net-load",
      baseTime,
    },
    dbDir: value(argv, "--db-dir") ? path.resolve(value(argv, "--db-dir")!) : process.cwd(),
  };
}

function main(): void {
  try {
    const { options, dbDir } = parseSeedLoadArgs(process.argv.slice(2));
    if (options.agents === 0 && options.tasks === 0 && options.payments === 0) {
      process.stderr.write(`${USAGE}\n`);
      process.exit(1);
    }

    const migrationsRoot = path.resolve(__dirname, "../src/db/migrations");
    const paths = {
      agents: path.join(dbDir, "agents.db"),
      tasks: path.join(dbDir, "tasks.db"),
      payments: path.join(dbDir, "payments.db"),
    };

    const dbs = {
      agents: new Database(paths.agents),
      tasks: new Database(paths.tasks),
      payments: new Database(paths.payments),
    };
    try {
      for (const [name, db] of Object.entries(dbs)) {
        db.pragma("journal_mode = WAL");
        db.pragma("synchronous = NORMAL");
        const { applied } = migrateToLatest(db, path.join(migrationsRoot, name));
        if (applied.length > 0) {
          console.log(`[seed-load][${name}] migrations applied: ${applied.join(", ")}`);
        }
      }

      const data = generateSeedData(options);
      const result = writeSeedData(data, dbs);
      // /api/stats aggregates from the tasks DB handle; keep its mirror fresh.
      writeStatsMirror(data, dbs.tasks);
      console.log(
        `[seed-load] inserted ${result.agents} agents, ${result.tasks} tasks, ` +
          `${result.payments} payments in ${result.durationMs}ms (seed=${options.seed})`,
      );
    } finally {
      for (const db of Object.values(dbs)) db.close();
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

if (require.main === module) main();
