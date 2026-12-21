/**
 * Deterministic bulk seed data for performance / stats testing.
 *
 * The generator is pure: the same `{ seed, baseTime, counts }` always produces
 * the same rows. The writer clears only its own `seedload_*` rows before
 * inserting, so repeated runs are idempotent and never clobber hand-written
 * data. Payments always reference generated tasks and DAGs always reference
 * generated agents, so the three databases stay logically foreign-key clean.
 */

import type Database from "better-sqlite3";

export const SEED_ID_PREFIX = "seedload_";

export interface SeedLoadOptions {
  agents: number;
  tasks: number;
  payments: number;
  seed: string;
  /** Base timestamp (ms) used to build deterministic, recent createdAt values. */
  baseTime: number;
}

/** FNV-1a — turns an arbitrary seed string into a 32-bit PRNG state. */
export function hashSeed(seed: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** mulberry32: small, fast, and reproducible across Node versions. */
export function createSeedRng(seed: string): () => number {
  let state = hashSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CAPABILITIES = ["research", "risk", "coding", "design", "report"];
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function publicKey(rng: () => number): string {
  let key = "G";
  for (let i = 0; i < 55; i += 1) key += BASE32[Math.floor(rng() * BASE32.length)];
  return key;
}

function rounded(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export interface AgentSeedRow {
  id: string;
  capabilities: string;
  pricingXLM: number;
  endpoint: string;
  stellarPublicKey: string;
  reputationScore: number;
  lastSeenAt: string;
  status: string;
}

export interface TaskSeedRow {
  id: string;
  prompt: string;
  walletPublicKey: string;
  status: string;
  dagJson: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentSeedRow {
  taskId: string;
  nodeId: string;
  balanceId: string;
  status: string;
  amountStroops: string;
  txHash: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SeedLoadData {
  agents: AgentSeedRow[];
  tasks: TaskSeedRow[];
  payments: PaymentSeedRow[];
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Build all rows in memory, without touching a database. */
export function generateSeedData(options: SeedLoadOptions): SeedLoadData {
  const rng = createSeedRng(options.seed);
  const base = options.baseTime;

  const agents: AgentSeedRow[] = [];
  for (let i = 0; i < options.agents; i += 1) {
    const capability = CAPABILITIES[i % CAPABILITIES.length]!;
    agents.push({
      id: `${SEED_ID_PREFIX}agent_${i}`,
      capabilities: JSON.stringify([capability]),
      pricingXLM: rounded(0.1 + rng() * 5, 2),
      endpoint: `http://localhost:${4000 + (i % 100)}`,
      stellarPublicKey: publicKey(rng),
      reputationScore: rounded(3 + rng() * 2, 2),
      lastSeenAt: new Date(base - Math.floor(rng() * HOUR)).toISOString(),
      status: rng() < 0.8 ? "online" : "offline",
    });
  }

  const wallets = [publicKey(rng), publicKey(rng), publicKey(rng), publicKey(rng)];
  const tasks: TaskSeedRow[] = [];
  for (let i = 0; i < options.tasks; i += 1) {
    const createdAt = base - Math.floor(rng() * 23 * HOUR);
    const dagNodes = Array.from({ length: 1 + Math.floor(rng() * 3) }, (_, node) => ({
      id: `node_${node}`,
      agentId: agents.length > 0 ? agents[Math.floor(rng() * agents.length)]!.id : "",
    }));
    const roll = rng();
    tasks.push({
      id: `${SEED_ID_PREFIX}task_${i}`,
      prompt: `Load-test prompt #${i}: analyse market signals`,
      walletPublicKey: wallets[i % wallets.length]!,
      status: roll < 0.85 ? "completed" : roll < 0.95 ? "failed" : "queued",
      dagJson: JSON.stringify(dagNodes),
      createdAt: new Date(createdAt).toISOString(),
      updatedAt: new Date(createdAt + 5 * 60 * 1000).toISOString(),
    });
  }

  const payments: PaymentSeedRow[] = [];
  for (let i = 0; i < options.payments && tasks.length > 0; i += 1) {
    const task = tasks[i % tasks.length]!;
    const nodeOrdinal = Math.floor(i / tasks.length);
    const roll = rng();
    const status = roll < 0.85 ? "released" : roll < 0.95 ? "refunded" : "locked";
    const created = Date.parse(task.createdAt) + Math.floor(rng() * HOUR);
    payments.push({
      taskId: task.id,
      nodeId: `node_${nodeOrdinal}`,
      balanceId: `${SEED_ID_PREFIX}balance_${i}`,
      status,
      amountStroops: String(1_000_000 + Math.floor(rng() * 9_000_000)),
      txHash: status === "locked" ? null : `${SEED_ID_PREFIX}tx_${i}`,
      createdAt: new Date(created).toISOString(),
      updatedAt: new Date(created + 60_000).toISOString(),
    });
  }

  return { agents, tasks, payments };
}

export interface SeedLoadDatabases {
  agents: Database.Database;
  tasks: Database.Database;
  payments: Database.Database;
}

export interface SeedLoadResult {
  agents: number;
  tasks: number;
  payments: number;
  durationMs: number;
}

/**
 * Replace the generated rows in each database with `data`, in FK-safe order.
 * Every insert runs in a single transaction per database.
 */
export function writeSeedData(data: SeedLoadData, dbs: SeedLoadDatabases): SeedLoadResult {
  const started = Date.now();

  const paymentWrite = dbs.payments.transaction(() => {
    dbs.payments.prepare("DELETE FROM payments WHERE taskId LIKE ?").run(`${SEED_ID_PREFIX}%`);
    const insert = dbs.payments.prepare(`
      INSERT OR REPLACE INTO payments
        (taskId, nodeId, balanceId, status, amountStroops, txHash, createdAt, updatedAt)
      VALUES
        (@taskId, @nodeId, @balanceId, @status, @amountStroops, @txHash, @createdAt, @updatedAt)
    `);
    for (const row of data.payments) insert.run(row);
  });

  const taskWrite = dbs.tasks.transaction(() => {
    dbs.tasks.prepare("DELETE FROM tasks WHERE id LIKE ?").run(`${SEED_ID_PREFIX}%`);
    const insert = dbs.tasks.prepare(`
      INSERT OR REPLACE INTO tasks
        (id, prompt, walletPublicKey, status, dagJson, createdAt, updatedAt)
      VALUES
        (@id, @prompt, @walletPublicKey, @status, @dagJson, @createdAt, @updatedAt)
    `);
    for (const row of data.tasks) insert.run(row);
  });

  const agentWrite = dbs.agents.transaction(() => {
    dbs.agents.prepare("DELETE FROM agents WHERE id LIKE ?").run(`${SEED_ID_PREFIX}%`);
    const insert = dbs.agents.prepare(`
      INSERT OR REPLACE INTO agents
        (id, capabilities, pricingXLM, endpoint, stellarPublicKey, reputationScore, lastSeenAt, status)
      VALUES
        (@id, @capabilities, @pricingXLM, @endpoint, @stellarPublicKey, @reputationScore, @lastSeenAt, @status)
    `);
    for (const row of data.agents) insert.run(row);
  });

  paymentWrite();
  taskWrite();
  agentWrite();

  return {
    agents: data.agents.length,
    tasks: data.tasks.length,
    payments: data.payments.length,
    durationMs: Date.now() - started,
  };
}

/**
 * The stats router reads a single handle (`getTaskDb()`), but agents and
 * payments normally live in their own databases. Mirror the few columns the
 * aggregates need into tasks.db so a load-seeded environment reports sane
 * numbers from the real `/api/stats` endpoint. Only generated rows are touched.
 */
export function writeStatsMirror(data: SeedLoadData, db: Database.Database): void {
  const write = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS payments (
        taskId        TEXT NOT NULL,
        nodeId        TEXT NOT NULL,
        balanceId     TEXT NOT NULL,
        status        TEXT NOT NULL,
        amountStroops TEXT NOT NULL,
        txHash        TEXT,
        createdAt     TEXT,
        updatedAt     TEXT,
        PRIMARY KEY (taskId, nodeId)
      );
    `);
    db.prepare("DELETE FROM agents WHERE id LIKE ?").run(`${SEED_ID_PREFIX}%`);
    db.prepare("DELETE FROM payments WHERE taskId LIKE ?").run(`${SEED_ID_PREFIX}%`);

    const insertAgent = db.prepare("INSERT OR REPLACE INTO agents (id) VALUES (?)");
    for (const agent of data.agents) insertAgent.run(agent.id);

    const insertPayment = db.prepare(`
      INSERT OR REPLACE INTO payments
        (taskId, nodeId, balanceId, status, amountStroops, txHash, createdAt, updatedAt)
      VALUES
        (@taskId, @nodeId, @balanceId, @status, @amountStroops, @txHash, @createdAt, @updatedAt)
    `);
    for (const payment of data.payments) insertPayment.run(payment);
  });
  write();
}

/** Current UTC hour — a stable base for back-to-back runs of the same seed. */
export function defaultSeedBaseTime(now: number = Date.now()): number {
  return Math.floor(now / HOUR) * HOUR;
}

export { DAY as SEED_DAY_MS, HOUR as SEED_HOUR_MS };
