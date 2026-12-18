/**
 * Named interval job wrapper + registry, and the two production jobs migrated
 * onto it: DLQ retention and idempotency key purge.
 *
 * Every test injects fake timers and a fixed clock, so no real intervals run
 * and `stopAll` is asserted against the fake timer's active-handle count.
 */
import {
  CronJob,
  CronJobRegistry,
  type CronTimerApi,
} from "../src/utils/cronJob";
import { createDlqRetentionJob, DLQ_RETENTION_JOB_NAME } from "../src/queue/dlqRetention";
import { createIdempotencyStore } from "../src/services/idempotency";

const NOW = 1_700_000_000_000;

const silentLogger = {
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

interface FakeTimers {
  api: CronTimerApi;
  intervals: number[];
  activeCount: () => number;
  tick: () => void;
}

function createFakeTimers(): FakeTimers {
  const callbacks = new Map<unknown, () => void>();
  const intervals: number[] = [];
  let nextId = 1;

  return {
    api: {
      setInterval: (callback, ms) => {
        const id = nextId++;
        callbacks.set(id, callback);
        intervals.push(ms);
        return id;
      },
      clearInterval: (handle) => {
        callbacks.delete(handle);
      },
    },
    intervals,
    activeCount: () => callbacks.size,
    tick: () => {
      for (const callback of [...callbacks.values()]) callback();
    },
  };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("CronJob", () => {
  it("registers an interval with the configured ms and clears it on stop", async () => {
    const fake = createFakeTimers();
    const run = jest.fn();
    const job = new CronJob({
      name: "test",
      intervalMs: 5_000,
      run,
      timers: fake.api,
      now: () => NOW,
      logger: silentLogger,
    });

    job.start();
    expect(fake.intervals).toEqual([5_000]);
    expect(job.isRunning()).toBe(true);

    fake.tick();
    await flush();
    expect(run).toHaveBeenCalledTimes(1);

    job.stop();
    expect(fake.activeCount()).toBe(0);
    expect(job.isRunning()).toBe(false);

    fake.tick();
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("uses the injected clock for snapshots and supports runOnStart", async () => {
    const fake = createFakeTimers();
    let now = NOW;
    const job = new CronJob({
      name: "clocked",
      intervalMs: 1_000,
      runOnStart: true,
      run: () => undefined,
      timers: fake.api,
      now: () => now,
      logger: silentLogger,
    });

    job.start();
    await flush();
    expect(job.snapshot().runs).toBe(1);
    expect(job.snapshot().lastRunAt).toBe(new Date(NOW).toISOString());

    now += 2_000;
    fake.tick();
    await flush();

    const snap = job.snapshot();
    expect(snap.runs).toBe(2);
    expect(snap.lastRunAt).toBe(new Date(NOW + 2_000).toISOString());
    expect(snap.startedAt).toBe(new Date(NOW).toISOString());
  });

  it("skips overlapping ticks while an async run is still in flight", async () => {
    const fake = createFakeTimers();
    const pending = deferred<void>();
    const run = jest.fn(() => pending.promise);
    const job = new CronJob({
      name: "slow",
      intervalMs: 1_000,
      run,
      timers: fake.api,
      now: () => NOW,
      logger: silentLogger,
    });

    job.start();
    fake.tick();
    expect(job.isExecuting()).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);

    fake.tick();
    expect(run).toHaveBeenCalledTimes(1);

    pending.resolve();
    await flush();
    expect(job.isExecuting()).toBe(false);
    expect(job.snapshot().runs).toBe(1);
  });

  it("records failures without arming a second timer", async () => {
    const fake = createFakeTimers();
    const onError = jest.fn();
    const run = jest
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(undefined);
    const job = new CronJob({
      name: "flaky",
      intervalMs: 1_000,
      run,
      onError,
      timers: fake.api,
      now: () => NOW,
      logger: silentLogger,
    });

    await job.runNow();
    expect(job.snapshot().failures).toBe(1);
    expect(job.snapshot().lastError).toBe("boom");
    expect(onError).toHaveBeenCalledTimes(1);

    await job.runNow();
    expect(job.snapshot().runs).toBe(1);
    expect(job.snapshot().failures).toBe(1);
  });
});

describe("CronJobRegistry", () => {
  it("lists, starts and stops every named job", () => {
    const fake = createFakeTimers();
    const registry = new CronJobRegistry({
      timers: fake.api,
      now: () => NOW,
      logger: silentLogger,
    });

    const runA = jest.fn();
    const runB = jest.fn();
    registry.add({ name: "alpha", intervalMs: 100, run: runA });
    registry.add({ name: "beta", intervalMs: 200, run: runB });

    expect(registry.size).toBe(2);
    expect(registry.list().map((job) => job.name)).toEqual(["alpha", "beta"]);

    registry.startAll();
    expect(fake.intervals.sort((a, b) => a - b)).toEqual([100, 200]);
    expect(registry.list().every((job) => job.running)).toBe(true);

    fake.tick();
    expect(runA).toHaveBeenCalledTimes(1);
    expect(runB).toHaveBeenCalledTimes(1);

    registry.stopAll();
    expect(fake.activeCount()).toBe(0);
    expect(registry.list().every((job) => !job.running)).toBe(true);
  });

  it("rejects duplicate names and removes jobs cleanly", () => {
    const registry = new CronJobRegistry({
      timers: createFakeTimers().api,
      logger: silentLogger,
    });
    registry.add({ name: "dup", intervalMs: 100, run: () => undefined });

    expect(() =>
      registry.add({ name: "dup", intervalMs: 100, run: () => undefined }),
    ).toThrow(/already registered/);

    expect(registry.remove("dup")).toBe(true);
    expect(registry.remove("dup")).toBe(false);
    expect(registry.has("dup")).toBe(false);
    expect(registry.list()).toEqual([]);
  });
});

describe("migrated background jobs", () => {
  it("DLQ retention job purges the configured age on every tick", async () => {
    const fake = createFakeTimers();
    const queue = { purgeDeadLetters: jest.fn(() => 3) };
    const registry = new CronJobRegistry({ timers: fake.api, logger: silentLogger });

    const job = createDlqRetentionJob(queue, {
      intervalMs: 60_000,
      retentionDays: 30,
      timers: fake.api,
      now: () => NOW,
      logger: silentLogger,
    });
    expect(job.name).toBe(DLQ_RETENTION_JOB_NAME);
    registry.register(job);
    registry.startAll();

    fake.tick();
    await flush();
    expect(queue.purgeDeadLetters).toHaveBeenCalledWith(30);
    expect(registry.list()[0].runs).toBe(1);

    registry.stopAll();
    expect(fake.activeCount()).toBe(0);
  });

  it("idempotency cleanup registers in the registry instead of using its own interval", async () => {
    const fake = createFakeTimers();
    const registry = new CronJobRegistry({ timers: fake.api, logger: silentLogger });
    const store = createIdempotencyStore(":memory:", { cleanupIntervalMs: 1_000 });
    const cleanupSpy = jest.spyOn(store, "cleanup");

    try {
      store.startCleanup(registry);
      expect(cleanupSpy).toHaveBeenCalledTimes(1);
      expect(registry.has("idempotency-purge")).toBe(true);
      expect(registry.list()[0].intervalMs).toBe(1_000);
      expect(fake.activeCount()).toBe(1);

      fake.tick();
      await flush();
      expect(cleanupSpy).toHaveBeenCalledTimes(2);

      store.stopCleanup();
      expect(registry.has("idempotency-purge")).toBe(false);
      expect(fake.activeCount()).toBe(0);
    } finally {
      store.close();
      cleanupSpy.mockRestore();
    }
  });
});
