/**
 * Every 429 path must answer with a numeric, positive `Retry-After`.
 *
 * Covers the shared helper itself plus the three limiters named in the issue:
 * the per-wallet rate limiter, the daily quota (through the error handler) and
 * the SSE connection cap.
 */
import express from "express";
import request from "supertest";
import Database from "better-sqlite3";

import { errorHandler } from "./errorHandler";
import { normalizeRetryAfterSeconds, tooManyRequests } from "./tooManyRequests";
import {
  createWalletRateLimitMiddleware,
  initializeRateLimitSchema,
} from "./walletRateLimit";
import { RateLimitError, QuotaExceededError } from "../../errors";
import { createTaskEventsSseHandler } from "../routes/taskEventsSse";
import { setFlag } from "../../services/featureFlags";
import type { Task } from "../../types/task";

function retryAfterOf(header: string | undefined): number {
  expect(header).toBeDefined();
  const value = Number(header);
  expect(Number.isInteger(value)).toBe(true);
  expect(value).toBeGreaterThan(0);
  return value;
}

describe("tooManyRequests helper", () => {
  it("always writes a positive integer Retry-After and a 429 body", async () => {
    const app = express();
    app.get("/limited", (_req, res) => {
      tooManyRequests(res, 2.4, { code: "TEST_LIMITED", message: "Slow down" });
    });

    const res = await request(app).get("/limited").expect(429);
    expect(retryAfterOf(res.headers["retry-after"] as string | undefined)).toBe(3);
    expect(res.body).toEqual({
      error: { code: "TEST_LIMITED", message: "Slow down" },
    });
  });

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY, "garbage", undefined])(
    "normalises a broken delay (%p) to a usable fallback",
    async (value) => {
      const app = express();
      app.get("/limited", (_req, res) => tooManyRequests(res, value));
      const res = await request(app).get("/limited").expect(429);
      retryAfterOf(res.headers["retry-after"] as string | undefined);
    },
  );

  it("normalises fractional and sub-second delays upwards", () => {
    expect(normalizeRetryAfterSeconds(0.2)).toBe(1);
    expect(normalizeRetryAfterSeconds(3.01)).toBe(4);
    expect(normalizeRetryAfterSeconds("12")).toBe(12);
  });
});

describe("wallet rate limiter 429 paths", () => {
  function setup() {
    const db = new Database(":memory:");
    initializeRateLimitSchema(db);
    const app = express();
    app.use(express.json());
    app.use("/api/tasks", createWalletRateLimitMiddleware("task", db));
    app.post("/api/tasks", (_req, res) => res.status(201).json({ ok: true }));
    app.use(errorHandler);
    return { app, db };
  }

  it("adds Retry-After when the per-window submission limit is hit", async () => {
    const { app, db } = setup();
    for (let i = 0; i < 10; i += 1) {
      await request(app)
        .post("/api/tasks")
        .set("x-wallet-address", "GWINDOW")
        .expect(201);
    }
    const blocked = await request(app)
      .post("/api/tasks")
      .set("x-wallet-address", "GWINDOW")
      .expect(429);
    expect(blocked.body.error.code).toBe("WALLET_RATE_LIMITED");
    retryAfterOf(blocked.headers["retry-after"] as string | undefined);
    expect(blocked.headers["x-ratelimit-reset"]).toBeDefined();
    db.close();
  });

  it("adds Retry-After when the daily quota is exhausted", async () => {
    const { app, db } = setup();
    const today = new Date().toISOString().slice(0, 10);
    db.prepare(
      "INSERT INTO daily_quotas (wallet, utc_day, task_count) VALUES (?, ?, 50)",
    ).run("GQUOTA", today);

    const blocked = await request(app)
      .post("/api/tasks")
      .set("x-wallet-address", "GQUOTA")
      .expect(429);
    expect(blocked.body.error.code).toBe("WALLET_RATE_LIMITED");
    retryAfterOf(blocked.headers["retry-after"] as string | undefined);
    db.close();
  });
});

describe("daily quota errors through the error handler", () => {
  function setup(error: Error) {
    const app = express();
    app.get("/quota", () => {
      throw error;
    });
    app.use(errorHandler);
    return app;
  }

  it("adds Retry-After to a RateLimitError raised by the daily quota", async () => {
    const app = setup(
      new RateLimitError("Daily task limit reached", {
        limit: 100,
        window: "24h",
        retryAfterSeconds: 3600,
      }),
    );
    const res = await request(app).get("/quota").expect(429);
    expect(retryAfterOf(res.headers["retry-after"] as string | undefined)).toBe(3600);
    expect(res.body.error.code).toBe("RATE_LIMITED");
  });

  it("adds Retry-After to a QuotaExceededError even without explicit details", async () => {
    const app = setup(new QuotaExceededError("Wallet quota exhausted"));
    const res = await request(app).get("/quota").expect(429);
    expect(retryAfterOf(res.headers["retry-after"] as string | undefined)).toBeGreaterThan(0);
    expect(res.body.error.code).toBe("QUOTA_EXCEEDED");
  });

  it("falls back to a positive value for a bare 429 with no reset hint", async () => {
    const app = setup(new RateLimitError("Too many requests"));
    const res = await request(app).get("/quota").expect(429);
    retryAfterOf(res.headers["retry-after"] as string | undefined);
  });
});

describe("SSE connection-limit 429", () => {
  const TASK = { id: "task_sse", walletPublicKey: "GOWNER" } as unknown as Task;

  beforeAll(() => setFlag("streaming_responses", true));
  afterAll(() => setFlag("streaming_responses", null));

  it("answers with 429 and a numeric Retry-After once the cap is reached", () => {
    const handler = createTaskEventsSseHandler({
      // The cap check happens before the hub is touched.
      hub: {} as never,
      getTask: (id) => (id === TASK.id ? TASK : undefined),
      maxConnectionsPerClient: 0,
    });

    const headers = new Map<string, string>();
    let status = 200;
    let body: unknown;
    const res = {
      setHeader: (name: string, value: string) => headers.set(name.toLowerCase(), value),
      status: (code: number) => {
        status = code;
        return { json: (payload: unknown) => { body = payload; } };
      },
    } as never;

    handler(
      {
        params: { id: TASK.id },
        headers: { walletpublickey: "GOWNER" },
        ip: "127.0.0.1",
        socket: { remoteAddress: "127.0.0.1" },
      } as never,
      res,
      (() => undefined) as never,
    );

    expect(status).toBe(429);
    expect((body as { error: { code: string } }).error.code).toBe(
      "SSE_CONNECTION_LIMIT_EXCEEDED",
    );
    retryAfterOf(headers.get("retry-after"));
  });
});
