/**
 * Sliding-window wallet rate limiter (Issue #999).
 *
 * The store is a SQLite table keyed by `(wallet, event_type, ts)`. These tests
 * pin the eviction invariants that keep it bounded:
 *
 *   - a burst of 1000 requests leaves at most MAX_API_REQUESTS_PER_WINDOW rows
 *     for that wallet (blocked requests are never inserted);
 *   - once the window elapses, a new request evicts that wallet's stale rows;
 *   - eviction is per-wallet, so one wallet's burst cannot leak into another;
 *   - quota lookups use the composite index and never scan unrelated wallets.
 */
import Database from "better-sqlite3";
import {
  createWalletRateLimitMiddleware,
  getWalletQuota,
  initRateLimitSchema,
  MAX_API_REQUESTS_PER_WINDOW,
  MAX_TASK_SUBMISSIONS_PER_WINDOW,
  WINDOW_MS,
} from "../src/api/middleware/walletRateLimit";

const NOW = 1_700_000_000_000;

function invoke(
  middleware: ReturnType<typeof createWalletRateLimitMiddleware>,
  wallet: string,
) {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    setHeader(key: string, value: string) {
      headers[key] = value;
      return this;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  let nextCalled = false;

  middleware(
    { headers: { "x-wallet-address": wallet }, query: {} } as never,
    res as never,
    () => {
      nextCalled = true;
    },
  );

  return { allowed: nextCalled, statusCode: res.statusCode, headers, body: res.body };
}

describe("wallet sliding-window rate limiter", () => {
  let db: Database.Database;

  beforeEach(() => {
    db = initRateLimitSchema(new Database(":memory:"));
  });

  afterEach(() => {
    db.close();
  });

  it("bounds a 1000-request burst to the window size per wallet", () => {
    const wallet = "GBURSTWALLET00000000000000000000000000000000000000000000";
    const middleware = createWalletRateLimitMiddleware("api", db, { now: () => NOW });

    let allowed = 0;
    let blocked = 0;
    for (let i = 0; i < 1000; i++) {
      const outcome = invoke(middleware, wallet);
      if (outcome.allowed) allowed += 1;
      else blocked += 1;
    }

    // 500 allowed + 500 rejected; rejected requests are never written.
    expect(allowed).toBe(MAX_API_REQUESTS_PER_WINDOW);
    expect(blocked).toBe(500);

    const row = db
      .prepare("SELECT COUNT(*) AS cnt FROM rate_limit_events WHERE wallet = ?")
      .get(wallet) as { cnt: number };
    expect(row.cnt).toBeLessThanOrEqual(MAX_API_REQUESTS_PER_WINDOW);
    expect(row.cnt).toBe(MAX_API_REQUESTS_PER_WINDOW);
  });

  it("evicts stale rows for the wallet when the window rolls over", () => {
    let now = NOW;
    const wallet = "GEVICTWALLET0000000000000000000000000000000000000000000";
    const middleware = createWalletRateLimitMiddleware("api", db, { now: () => now });

    for (let i = 0; i < MAX_API_REQUESTS_PER_WINDOW; i++) {
      expect(invoke(middleware, wallet).allowed).toBe(true);
    }
    expect(
      (
        db
          .prepare("SELECT COUNT(*) AS cnt FROM rate_limit_events WHERE wallet = ?")
          .get(wallet) as { cnt: number }
      ).cnt,
    ).toBe(MAX_API_REQUESTS_PER_WINDOW);

    now += WINDOW_MS + 1;
    expect(invoke(middleware, wallet).allowed).toBe(true);

    // All 500 stale rows were evicted in the same request; only the new event remains.
    const remaining = db
      .prepare("SELECT COUNT(*) AS cnt FROM rate_limit_events WHERE wallet = ?")
      .get(wallet) as { cnt: number };
    expect(remaining.cnt).toBe(1);
  });

  it("evicts across many distinct wallets without cross-wallet interference", () => {
    let now = NOW;
    const middleware = createWalletRateLimitMiddleware("task", db, { now: () => now });
    const wallets = Array.from(
      { length: 25 },
      (_, i) => `GMULTI${String(i).padStart(4, "0")}000000000000000000000000000000000000000000`,
    );

    // Fill every wallet to the task-window limit (10 allowed each).
    for (const wallet of wallets) {
      for (let i = 0; i < MAX_TASK_SUBMISSIONS_PER_WINDOW; i++) {
        expect(invoke(middleware, wallet).allowed).toBe(true);
      }
      // The 11th request for this wallet is rejected; another wallet is unaffected.
      expect(invoke(middleware, wallet).allowed).toBe(false);
    }

    // Wallet 0 is saturated, but a fresh wallet still has its own full window.
    expect(invoke(middleware, "GFRESH0000000000000000000000000000000000000000000000").allowed).toBe(true);

    const perWalletBefore = db
      .prepare(
        "SELECT wallet, COUNT(*) AS cnt FROM rate_limit_events GROUP BY wallet ORDER BY wallet",
      )
      .all() as Array<{ wallet: string; cnt: number }>;
    expect(perWalletBefore).toHaveLength(26);
    for (const row of perWalletBefore) {
      if (row.wallet === "GFRESH0000000000000000000000000000000000000000000000") {
        expect(row.cnt).toBe(1);
      } else {
        expect(row.cnt).toBe(MAX_TASK_SUBMISSIONS_PER_WINDOW);
      }
    }

    // Advance past the window: every wallet's next request evicts its own
    // stale rows, leaving exactly one live row per wallet touched.
    now += WINDOW_MS + 1;
    for (const wallet of wallets) {
      expect(invoke(middleware, wallet).allowed).toBe(true);
    }

    const perWalletAfter = db
      .prepare(
        "SELECT wallet, COUNT(*) AS cnt FROM rate_limit_events GROUP BY wallet ORDER BY wallet",
      )
      .all() as Array<{ wallet: string; cnt: number }>;
    for (const row of perWalletAfter) {
      if (wallets.includes(row.wallet)) {
        expect(row.cnt).toBe(1);
      }
    }
  });

  it("uses the composite per-wallet index for quota lookups", () => {
    const target = "GINDEXED000000000000000000000000000000000000000000000";
    const insert = db.prepare(
      "INSERT INTO rate_limit_events (wallet, event_type, ts) VALUES (?, ?, ?)",
    );
    // Seed unrelated wallets so a naive plan would be tempted to scan them all.
    for (let w = 0; w < 100; w++) {
      const wallet = `GOTHER${String(w).padStart(4, "0")}000000000000000000000000000000000000000000`;
      insert.run(wallet, "api", NOW - 1_000);
      insert.run(wallet, "api", NOW - 2_000);
    }
    insert.run(target, "api", NOW - 1_000);
    insert.run(target, "api", NOW - 2_000);

    const prepareSpy = jest.spyOn(db, "prepare");
    const quota = getWalletQuota(target, db, () => NOW);
    expect(quota.requestsRemaining).toBe(MAX_API_REQUESTS_PER_WINDOW - 2);

    const countSql = prepareSpy.mock.calls
      .map(([sql]) => (typeof sql === "string" ? sql : ""))
      .find((sql) => sql.includes("COUNT(*)") && sql.includes("rate_limit_events"));
    expect(countSql).toBeDefined();

    const plan = db
      .prepare(`EXPLAIN QUERY PLAN ${countSql}`)
      .all(target, NOW - WINDOW_MS) as Array<{ detail: string }>;
    const details = plan.map((row) => row.detail).join(" | ");

    expect(details).toContain("idx_rle_wallet_type_ts");
    // The index lookup is scoped to the requested wallet, not a scan of `wallet = ?` only.
    expect(countSql).toContain("wallet = ?");
    expect(countSql).toMatch(/event_type\s*=\s*(\?|'api')/);
    expect(countSql).toContain("ts > ?");
    prepareSpy.mockRestore();
  });
});
