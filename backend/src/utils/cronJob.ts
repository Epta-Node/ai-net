/**
 * Named interval job wrapper + registry.
 *
 * Background maintenance tasks (idempotency key purge, dead-letter retention,
 * etc.) used to each roll their own `setInterval`/`clearInterval`, which made
 * shutdown easy to miss and tests reach for real timers. `CronJob` centralizes
 * the lifecycle while keeping the clock and timer primitives injectable so
 * tests can drive ticks deterministically.
 */

import type { Logger } from "pino";
import { createLogger } from "./logger";

export interface CronTimerApi {
  setInterval: (callback: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
}

const defaultTimers: CronTimerApi = {
  setInterval: (callback, ms) => setInterval(callback, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

export interface CronJobOptions {
  /** Unique name used by the registry and admin queue status endpoint. */
  name: string;
  /** Delay between runs in milliseconds. Must be positive. */
  intervalMs: number;
  /** Work to execute on each tick. May be synchronous or async. */
  run: () => void | Promise<void>;
  /** Run once immediately when `start()` is called. Default: false. */
  runOnStart?: boolean;
  /** Injectable timer primitives. Defaults to the global `setInterval`. */
  timers?: Partial<CronTimerApi>;
  /** Injectable clock used for snapshot timestamps. Defaults to `Date.now`. */
  now?: () => number;
  /** Logger override, primarily for tests. */
  logger?: Pick<Logger, "info" | "warn" | "error">;
  /** Optional hook invoked after a failed run. */
  onError?: (error: unknown) => void;
}

export interface CronJobSnapshot {
  name: string;
  intervalMs: number;
  running: boolean;
  executing: boolean;
  runs: number;
  failures: number;
  startedAt: string | null;
  lastRunAt: string | null;
  lastFinishedAt: string | null;
  lastError: string | null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class CronJob {
  public readonly name: string;
  public readonly intervalMs: number;

  private readonly run: () => void | Promise<void>;
  private readonly runOnStart: boolean;
  private readonly timers: CronTimerApi;
  private readonly now: () => number;
  private readonly logger: Pick<Logger, "info" | "warn" | "error">;
  private readonly onError?: (error: unknown) => void;

  private timer: unknown = null;
  private executing = false;
  private runs = 0;
  private failures = 0;
  private startedAtMs: number | null = null;
  private lastRunAtMs: number | null = null;
  private lastFinishedAtMs: number | null = null;
  private lastError: string | null = null;

  constructor(options: CronJobOptions) {
    if (!options.name) throw new Error("CronJob requires a non-empty name");
    if (!Number.isFinite(options.intervalMs) || options.intervalMs <= 0) {
      throw new Error(`CronJob "${options.name}" requires a positive intervalMs`);
    }

    this.name = options.name;
    this.intervalMs = options.intervalMs;
    this.run = options.run;
    this.runOnStart = options.runOnStart ?? false;
    this.timers = { ...defaultTimers, ...options.timers };
    this.now = options.now ?? Date.now;
    this.logger = options.logger ?? createLogger({ component: "cron-job", job: options.name });
    this.onError = options.onError;
  }

  /** Whether the interval timer is currently armed. */
  isRunning(): boolean {
    return this.timer !== null;
  }

  /** Whether a run is currently in flight. */
  isExecuting(): boolean {
    return this.executing;
  }

  start(): void {
    if (this.timer !== null) return;

    this.startedAtMs = this.now();
    if (this.runOnStart) {
      void this.execute();
    }

    const handle = this.timers.setInterval(() => {
      void this.execute();
    }, this.intervalMs);
    this.timer = handle;

    // Do not keep the Node process alive solely because a maintenance timer exists.
    if (handle && typeof handle === "object" && "unref" in handle) {
      (handle as { unref?: () => void }).unref?.();
    }
  }

  stop(): void {
    if (this.timer === null) return;
    this.timers.clearInterval(this.timer);
    this.timer = null;
    this.startedAtMs = null;
  }

  /** Execute a tick immediately (used by tests and manual admin triggers). */
  async runNow(): Promise<void> {
    await this.execute();
  }

  snapshot(): CronJobSnapshot {
    const toIso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
    return {
      name: this.name,
      intervalMs: this.intervalMs,
      running: this.isRunning(),
      executing: this.executing,
      runs: this.runs,
      failures: this.failures,
      startedAt: toIso(this.startedAtMs),
      lastRunAt: toIso(this.lastRunAtMs),
      lastFinishedAt: toIso(this.lastFinishedAtMs),
      lastError: this.lastError,
    };
  }

  private async execute(): Promise<void> {
    if (this.executing) {
      // A slow run must not overlap with the next tick.
      return;
    }

    this.executing = true;
    this.lastRunAtMs = this.now();
    try {
      await this.run();
      this.runs += 1;
    } catch (error) {
      this.failures += 1;
      this.lastError = errorMessage(error);
      this.logger.error({ err: error, job: this.name }, "cron job run failed");
      this.onError?.(error);
    } finally {
      this.lastFinishedAtMs = this.now();
      this.executing = false;
    }
  }
}

export interface CronJobRegistryDefaults {
  timers?: Partial<CronTimerApi>;
  now?: () => number;
  logger?: Pick<Logger, "info" | "warn" | "error">;
  runOnStart?: boolean;
  onError?: (error: unknown) => void;
}

/**
 * Named collection of interval jobs. `startAll`/`stopAll` give the server one
 * shutdown hook for every background task, and `list` feeds the admin queue
 * status endpoint.
 */
export class CronJobRegistry {
  private readonly jobs = new Map<string, CronJob>();
  private readonly defaults: CronJobRegistryDefaults;

  constructor(defaults: CronJobRegistryDefaults = {}) {
    this.defaults = defaults;
  }

  add(options: CronJobOptions): CronJob {
    if (this.jobs.has(options.name)) {
      throw new Error(`Cron job "${options.name}" is already registered`);
    }
    const job = new CronJob({
      ...this.defaults,
      ...options,
      timers: { ...this.defaults.timers, ...options.timers },
    });
    this.jobs.set(job.name, job);
    return job;
  }

  register(job: CronJob): CronJob {
    if (this.jobs.has(job.name)) {
      throw new Error(`Cron job "${job.name}" is already registered`);
    }
    this.jobs.set(job.name, job);
    return job;
  }

  remove(name: string): boolean {
    const job = this.jobs.get(name);
    if (!job) return false;
    job.stop();
    this.jobs.delete(name);
    return true;
  }

  get(name: string): CronJob | undefined {
    return this.jobs.get(name);
  }

  has(name: string): boolean {
    return this.jobs.has(name);
  }

  get size(): number {
    return this.jobs.size;
  }

  startAll(): void {
    for (const job of this.jobs.values()) {
      job.start();
    }
  }

  stopAll(): void {
    for (const job of this.jobs.values()) {
      job.stop();
    }
  }

  list(): CronJobSnapshot[] {
    return [...this.jobs.values()]
      .map((job) => job.snapshot())
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}

let defaultRegistry: CronJobRegistry | null = null;

/** Process-wide registry used by the server entrypoint and admin status route. */
export function getCronJobRegistry(): CronJobRegistry {
  if (!defaultRegistry) {
    defaultRegistry = new CronJobRegistry();
  }
  return defaultRegistry;
}

/** Stop and discard the default registry (server shutdown and tests). */
export function resetCronJobRegistry(): void {
  defaultRegistry?.stopAll();
  defaultRegistry = null;
}
