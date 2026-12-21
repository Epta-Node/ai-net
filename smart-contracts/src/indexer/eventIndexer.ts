/**
 * Soroban event indexer (issue #1030).
 * - Subscribes to Horizon/Soroban RPC getEvents with cursor pagination
 * - Persists events to SQLite
 * - Resumes from last indexed cursor/ledger
 * - Exposes a small REST query API
 *
 * Uses node:sqlite (Node 22+) with no external deps.
 */
import { DatabaseSync } from 'node:sqlite';
import * as http from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface IndexedEvent {
  id: string;
  cursor: string;
  ledger: number;
  contractId: string;
  topic: string;
  taskId: string | null;
  type: string;
  data: string;
  txHash: string | null;
  indexedAt: string;
}

export interface EventIndexerOptions {
  dbPath: string;
  rpcUrl: string;
  contractIds?: string[];
  pollIntervalMs?: number;
  startLedger?: number;
  backfill?: boolean;
  requestTimeoutMs?: number;
}

interface RpcEvent {
  id: string;
  pagingToken?: string;
  cursor?: string;
  ledger?: number;
  ledgerClosedAt?: string;
  contractId?: string;
  type?: string;
  topic?: unknown[];
  value?: unknown;
  txHash?: string;
  inSuccessfulContractCall?: boolean;
}

interface GetEventsResponse {
  events?: RpcEvent[];
  cursor?: string;
  latestLedger?: number;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export class EventIndexer {
  private db: DatabaseSync;
  private opts: Required<Omit<EventIndexerOptions, 'contractIds' | 'startLedger'>> & {
    contractIds: string[];
    startLedger?: number;
  };
  private running = false;
  private lastCursor: string | null = null;
  private lastLedger = 0;
  private server: http.Server | null = null;

  constructor(options: EventIndexerOptions) {
    this.opts = {
      dbPath: options.dbPath,
      rpcUrl: options.rpcUrl.replace(/\/$/, ''),
      contractIds: options.contractIds ?? [],
      pollIntervalMs: options.pollIntervalMs ?? 2000,
      startLedger: options.startLedger,
      backfill: options.backfill ?? false,
      requestTimeoutMs: options.requestTimeoutMs ?? 10000,
    };
    fs.mkdirSync(path.dirname(this.opts.dbPath), { recursive: true });
    this.db = new DatabaseSync(this.opts.dbPath);
    this.initDb();
    this.loadCursor();
  }

  private initDb() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS indexer_events (
        id TEXT PRIMARY KEY,
        cursor TEXT NOT NULL,
        ledger INTEGER NOT NULL,
        contract_id TEXT NOT NULL,
        topic TEXT NOT NULL,
        task_id TEXT,
        type TEXT,
        data TEXT,
        tx_hash TEXT,
        indexed_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_contract_topic ON indexer_events(contract_id, topic);
      CREATE INDEX IF NOT EXISTS idx_events_ledger ON indexer_events(ledger);
      CREATE INDEX IF NOT EXISTS idx_events_task_id ON indexer_events(task_id);
      CREATE TABLE IF NOT EXISTS indexer_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  private loadCursor() {
    const row = this.db.prepare(`SELECT value FROM indexer_state WHERE key = 'cursor'`).get() as { value: string } | undefined;
    if (row?.value) this.lastCursor = row.value;
    const lr = this.db.prepare(`SELECT value FROM indexer_state WHERE key = 'last_ledger'`).get() as { value: string } | undefined;
    if (lr?.value) this.lastLedger = Number(lr.value);
  }

  private saveCursor(cursor: string, ledger: number) {
    this.lastCursor = cursor;
    if (ledger > this.lastLedger) this.lastLedger = ledger;
    this.db.prepare(`INSERT OR REPLACE INTO indexer_state(key,value) VALUES('cursor', ?)`).run(cursor);
    this.db.prepare(`INSERT OR REPLACE INTO indexer_state(key,value) VALUES('last_ledger', ?)`).run(String(this.lastLedger));
  }

  getLastLedger(): number {
    return this.lastLedger;
  }

  private extractTaskId(topic: unknown[], value: unknown): string | null {
    // heuristic: look for numeric/string task id in topics or value
    const scan = (v: unknown): string | null => {
      if (v === null || v === undefined) return null;
      if (typeof v === 'number' && Number.isFinite(v)) return String(v);
      if (typeof v === 'string' && /^\d+$/.test(v)) return v;
      if (Array.isArray(v)) {
        for (const item of v) { const r = scan(item); if (r) return r; }
      } else if (typeof v === 'object') {
        const o = v as Record<string, unknown>;
        for (const k of ['task_id', 'taskId', 'id', 'u64', 'u32']) {
          if (k in o) { const r = scan(o[k]); if (r) return r; }
        }
        for (const item of Object.values(o)) { const r = scan(item); if (r) return r; }
      }
      return null;
    };
    // topics often contain the task id as the 3rd element; scan topics first
    return scan(topic) ?? scan(value);
  }

  private topicName(topic: unknown[]): string {
    if (!Array.isArray(topic) || topic.length === 0) return 'unknown';
    // Soroban topics are XDR/decoded objects; pick a stable string
    const first = topic[0];
    if (typeof first === 'string') return first;
    if (first && typeof first === 'object') {
      const o = first as Record<string, unknown>;
      if (typeof o.symbol === 'string') return o.symbol;
      if (typeof o.Sym === 'string') return o.Sym;
      // fallback: stringify compactly
    }
    try { return JSON.stringify(topic[0]); } catch { return 'unknown'; }
  }

  private insertEvent(ev: IndexedEvent) {
    this.db.prepare(`
      INSERT OR IGNORE INTO indexer_events
        (id, cursor, ledger, contract_id, topic, task_id, type, data, tx_hash, indexed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(ev.id, ev.cursor, ev.ledger, ev.contractId, ev.topic, ev.taskId, ev.type, ev.data, ev.txHash, ev.indexedAt);
  }

  private async rpcGetEvents(body: Record<string, unknown>): Promise<GetEventsResponse> {
    const maxAttempts = 5;
    let delay = 500;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), this.opts.requestTimeoutMs);
      try {
        const res = await fetch(this.opts.rpcUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getEvents', params: body }),
          signal: controller.signal,
        });
        if (res.status === 429) {
          await sleep(delay);
          delay *= 2;
          continue;
        }
        if (!res.ok) throw new Error(`RPC ${res.status}: ${await res.text()}`);
        const json: any = await res.json();
        if (json.error) throw new Error(`RPC error: ${JSON.stringify(json.error)}`);
        return (json.result ?? {}) as GetEventsResponse;
      } catch (err) {
        if (attempt === maxAttempts - 1) throw err;
        await sleep(delay);
        delay *= 2;
      } finally {
        clearTimeout(t);
      }
    }
    return {};
  }

  async pollOnce(): Promise<number> {
    const params: Record<string, unknown> = {
      filters: this.opts.contractIds.length
        ? this.opts.contractIds.map((id) => ({ type: 'contract', contractIds: [id] }))
        : [],
      pagination: { limit: 100 },
    };
    if (this.lastCursor) {
      (params.pagination as any).cursor = this.lastCursor;
    } else {
      const start = this.opts.startLedger ?? (this.lastLedger > 0 ? this.lastLedger + 1 : undefined);
      if (start !== undefined) params.startLedger = start;
    }

    const result = await this.rpcGetEvents(params);
    const events = result.events ?? [];
    let count = 0;
    for (const ev of events) {
      const cursor = ev.pagingToken ?? ev.cursor ?? ev.id;
      const topicArr = Array.isArray(ev.topic) ? ev.topic : [];
      const record: IndexedEvent = {
        id: ev.id ?? cursor,
        cursor,
        ledger: Number(ev.ledger ?? 0),
        contractId: ev.contractId ?? 'unknown',
        topic: this.topicName(topicArr),
        taskId: this.extractTaskId(topicArr, ev.value),
        type: ev.type ?? 'contract',
        data: JSON.stringify(ev.value ?? null),
        txHash: ev.txHash ?? null,
        indexedAt: new Date().toISOString(),
      };
      this.insertEvent(record);
      this.saveCursor(cursor, record.ledger);
      count++;
    }
    if (events.length === 0 && result.cursor) {
      this.saveCursor(result.cursor, this.lastLedger);
    }
    return count;
  }

  async start(): Promise<void> {
    this.running = true;
    // backfill mode: process until caught up (no new events) then continue live
    const backfill = this.opts.backfill;
    while (this.running) {
      try {
        const n = await this.pollOnce();
        if (backfill && n === 0) {
          // caught up; switch to live polling
          // keep running for live mode
        }
        if (n === 0) await sleep(this.opts.pollIntervalMs);
      } catch (err) {
        // log and backoff
        console.error('[indexer] poll error:', (err as Error).message);
        await sleep(this.opts.pollIntervalMs);
      }
    }
  }

  stop(): void {
    this.running = false;
    if (this.server) this.server.close();
  }

  queryEvents(filters: { contract?: string; topic?: string; fromLedger?: number; limit?: number; cursor?: number }): { events: IndexedEvent[]; nextCursor: number | null } {
    const limit = Math.min(Math.max(1, filters.limit ?? 50), 200);
    const offset = Math.max(0, filters.cursor ?? 0);
    const conds: string[] = [];
    const args: any[] = [];
    if (filters.contract) { conds.push('contract_id = ?'); args.push(filters.contract); }
    if (filters.topic) { conds.push('topic = ?'); args.push(filters.topic); }
    if (filters.fromLedger !== undefined) { conds.push('ledger >= ?'); args.push(filters.fromLedger); }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const rows = this.db.prepare(
      `SELECT * FROM indexer_events ${where} ORDER BY ledger ASC, cursor ASC LIMIT ? OFFSET ?`
    ).all(...args, limit + 1, offset) as any[];
    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const events = slice.map((r) => ({
      id: r.id, cursor: r.cursor, ledger: r.ledger, contractId: r.contract_id,
      topic: r.topic, taskId: r.task_id, type: r.type, data: r.data, txHash: r.tx_hash, indexedAt: r.indexed_at,
    }));
    return { events, nextCursor: hasMore ? offset + limit : null };
  }

  getEventsByTask(taskId: string): IndexedEvent[] {
    const rows = this.db.prepare(
      `SELECT * FROM indexer_events WHERE task_id = ? ORDER BY ledger ASC, cursor ASC`
    ).all(taskId) as any[];
    return rows.map((r) => ({
      id: r.id, cursor: r.cursor, ledger: r.ledger, contractId: r.contract_id,
      topic: r.topic, taskId: r.task_id, type: r.type, data: r.data, txHash: r.tx_hash, indexedAt: r.indexed_at,
    }));
  }

  /** Start REST API server. */
  serve(port: number, host = '127.0.0.1'): Promise<http.Server> {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
        res.setHeader('content-type', 'application/json');

        if (req.method === 'GET' && url.pathname === '/indexer/events') {
          const fromLedger = url.searchParams.get('fromLedger');
          const limit = url.searchParams.get('limit');
          const cursor = url.searchParams.get('cursor');
          const result = this.queryEvents({
            contract: url.searchParams.get('contract') ?? undefined,
            topic: url.searchParams.get('topic') ?? undefined,
            fromLedger: fromLedger ? Number(fromLedger) : undefined,
            limit: limit ? Number(limit) : undefined,
            cursor: cursor ? Number(cursor) : undefined,
          });
          res.writeHead(200);
          res.end(JSON.stringify(result));
          return;
        }

        const m = url.pathname.match(/^\/indexer\/events\/task\/(.+)$/);
        if (req.method === 'GET' && m) {
          const taskId = decodeURIComponent(m[1]);
          const events = this.getEventsByTask(taskId);
          res.writeHead(200);
          res.end(JSON.stringify({ events }));
          return;
        }

        if (req.method === 'GET' && url.pathname === '/indexer/health') {
          res.writeHead(200);
          res.end(JSON.stringify({ ok: true, lastLedger: this.lastLedger, cursor: this.lastCursor }));
          return;
        }

        res.writeHead(404);
        res.end(JSON.stringify({ error: 'not_found' }));
      } catch (err) {
        res.writeHead(500);
        res.end(JSON.stringify({ error: (err as Error).message }));
      }
    });

    return new Promise((resolve) => {
      server.listen(port, host, () => {
        this.server = server;
        resolve(server);
      });
    });
  }

  close() {
    this.stop();
    this.db.close();
  }
}

// CLI entrypoint
if (require.main === module) {
  const dbPath = process.env.INDEXER_DB_PATH || path.resolve(process.cwd(), 'indexer-events.sqlite');
  const rpcUrl = process.env.SOROBAN_RPC_URL || process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org';
  const port = Number(process.env.INDEXER_PORT || 8899);
  const startLedger = process.env.INDEXER_START_LEDGER ? Number(process.env.INDEXER_START_LEDGER) : undefined;
  const backfill = process.env.INDEXER_BACKFILL === 'true';
  const contractIds = (process.env.INDEXER_CONTRACT_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const indexer = new EventIndexer({ dbPath, rpcUrl, contractIds, startLedger, backfill });
  indexer.serve(port).then(() => {
    console.log(`[indexer] listening on :${port} db=${dbPath}`);
    return indexer.start();
  }).catch((e) => { console.error(e); process.exit(1); });
}
