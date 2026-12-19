import express from "express";
import request from "supertest";
import Database from "better-sqlite3";
import * as taskDbModule from "../../../db/tasks";
import type { DispatchFn, PaymentReleaseFn } from "../../../coordinator/coordinator";
import type { JobQueue } from "../../../queue";
import { errorHandler } from "../../middleware/errorHandler";
import { createV2TasksRouter } from "./tasks";
import { createV1TasksRouter } from "../v1/tasks";

describe("GET /api/tasks cursor pagination", () => {
  let db: Database.Database;
  let app: express.Express;

  beforeEach(() => {
    db = new Database(":memory:");
    db.exec(`
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        prompt TEXT NOT NULL,
        walletPublicKey TEXT NOT NULL,
        status TEXT NOT NULL,
        dagJson TEXT NOT NULL,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL,
        idempotencyKey TEXT
      )
    `);
    jest.spyOn(taskDbModule, "getTaskDb").mockReturnValue(db);
    app = express();
    app.use("/api/tasks", createV2TasksRouter(
      jest.fn() as unknown as DispatchFn,
      jest.fn() as unknown as PaymentReleaseFn,
      {} as JobQueue,
    ));
    app.use(errorHandler);

    const insert = db.prepare(`
      INSERT INTO tasks (id, prompt, walletPublicKey, status, dagJson, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, '[]', ?, ?)
    `);
    for (let i = 1; i <= 3; i++) {
      const createdAt = new Date(Date.UTC(2025, 0, i)).toISOString();
      insert.run(`task_${i}`, `prompt ${i}`, "wallet-cursor", "queued", createdAt, createdAt);
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
    db.close();
  });

  it("keeps traversal stable when a newer task is inserted between pages", async () => {
    const first = await request(app).get("/api/tasks?limit=2").set("walletpublickey", "wallet-cursor");
    expect(first.status).toBe(200);
    expect(first.body.data.items.map((task: { id: string }) => task.id)).toEqual(["task_3", "task_2"]);
    expect(first.body.data.nextCursor).toEqual(expect.any(String));

    const newest = new Date(Date.UTC(2030, 0, 1)).toISOString();
    db.prepare(`
      INSERT INTO tasks (id, prompt, walletPublicKey, status, dagJson, createdAt, updatedAt)
      VALUES ('task_new', 'new', 'wallet-cursor', 'queued', '[]', ?, ?)
    `).run(newest, newest);

    const second = await request(app)
      .get(`/api/tasks?limit=2&cursor=${encodeURIComponent(first.body.data.nextCursor)}`)
      .set("walletpublickey", "wallet-cursor");
    expect(second.status).toBe(200);
    expect(second.body.data.items.map((task: { id: string }) => task.id)).toEqual(["task_1"]);
    expect(second.body.data.items.map((task: { id: string }) => task.id)).not.toContain("task_new");
    expect(second.body.data.nextCursor).toBeNull();
    expect(second.body.data.pagination.nextCursor).toBeNull();
  });

  it("returns 400 INVALID_CURSOR for a tampered token", async () => {
    const token = "eyJjcmVhdGVkQXQiOiIyMDI1LTAxLTAxVDAwOjAwOjAwLjAwMFoiLCJpZCI6InRhc2tfMSJ9.invalid";
    const response = await request(app)
      .get(`/api/tasks?limit=2&cursor=${encodeURIComponent(token)}`)
      .set("walletpublickey", "wallet-cursor");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_CURSOR");
  });

  it("keeps the v1 page fields while adding cursor pagination", async () => {
    const legacyApp = express();
    legacyApp.use("/api/tasks", createV1TasksRouter(
      jest.fn() as unknown as DispatchFn,
      jest.fn() as unknown as PaymentReleaseFn,
      {} as JobQueue,
    ));
    legacyApp.use(errorHandler);

    const first = await request(legacyApp)
      .get("/api/tasks?limit=2")
      .set("walletpublickey", "wallet-cursor");
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ page: 1, pageSize: 2, total: 3 });
    expect(first.body.tasks).toHaveLength(2);
    expect(first.body.nextCursor).toEqual(expect.any(String));

    const last = await request(legacyApp)
      .get(`/api/tasks?limit=2&cursor=${encodeURIComponent(first.body.nextCursor)}`)
      .set("walletpublickey", "wallet-cursor");
    expect(last.body.tasks).toHaveLength(1);
    expect(last.body.nextCursor).toBeNull();
  });
});
