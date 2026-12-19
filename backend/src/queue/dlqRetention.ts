/**
 * Scheduled dead-letter retention job.
 *
 * Previously dead-letter entries were only purged by an explicit admin API call
 * (`DELETE /api/admin/queue/dlq`) or the operator CLI. This job wires the same
 * `JobQueue.purgeDeadLetters` operation into the named {@link CronJob} registry
 * so retention runs on a fixed cadence and participates in server shutdown.
 */

import { CronJob, type CronJobOptions } from "../utils/cronJob";

/** Minimal queue surface needed by the retention job (keeps tests lightweight). */
export interface DeadLetterPurger {
  purgeDeadLetters(olderThanDays: number): number;
}

export interface DlqRetentionOptions {
  /** How often the purge runs, in ms. */
  intervalMs: number;
  /** Delete dead-letter entries older than this many days. */
  retentionDays: number;
  /** Run one purge immediately on start. Default: false. */
  runOnStart?: boolean;
  timers?: CronJobOptions["timers"];
  now?: () => number;
  logger?: CronJobOptions["logger"];
}

export const DLQ_RETENTION_JOB_NAME = "dlq-retention";

export function createDlqRetentionJob(
  queue: DeadLetterPurger,
  options: DlqRetentionOptions,
): CronJob {
  return new CronJob({
    name: DLQ_RETENTION_JOB_NAME,
    intervalMs: options.intervalMs,
    runOnStart: options.runOnStart ?? false,
    timers: options.timers,
    now: options.now,
    logger: options.logger,
    run: () => {
      queue.purgeDeadLetters(options.retentionDays);
    },
  });
}
