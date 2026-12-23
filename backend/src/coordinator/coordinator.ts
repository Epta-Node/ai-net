import type pino from 'pino';
import { randomUUID } from 'crypto';
import type { AgentRegistration, AgentRegistry } from '../types/agent';
import type { PaymentService } from '../types/payment';
import { eventBus } from './eventBus';
import { updateNode, updateTask, getTask, registerTaskController, unregisterTaskController } from './taskStore';
import { createTaskDb, getTaskDb } from '../db/tasks';
import type { DAGNode, Task } from '../types/task';
import {
  QualityScorer,
  recordQualityScore,
  reputationDeltaForScore,
  updateAgentReputation,
} from '../services/qualityScorer';
import type { QualityScore } from '../services/qualityScorer.types';
import { createLogger } from '../utils/logger';
import { tracingService } from '../services/tracing';
import type { Job } from '../queue/jobStore';
import { selectFallbackAgent } from './dispatch';
import { topoSort } from './topoSort';
import {
  BudgetExhaustedError,
  assertDailyCostBudgetAvailable,
  budgetLimitsFromEnv,
  estimateTokens,
  ledgerFor,
  persistNodeUsage,
  settleTaskCost,
  type BudgetLimits,
  type LlmUsage,
  type TaskBudgetLedger,
} from '../services/budget';
import {
  currentTraceId,
  currentSpanId,
  runWithTraceContext,
  childSpanContext,
} from '../services/traceContext';

/**
 * The exact string budgeted agents return when they halt themselves. Kept in
 * sync with `BaseAgent` / `ResearchAgent`; it is a wire value, so it lives here
 * as a named constant rather than an inline literal.
 */
const BUDGET_EXHAUSTED_MARKER = 'BUDGET_EXHAUSTED';

const DEFAULT_CONCURRENCY = 3;
const DEFAULT_TIMEOUT_MS = 30_000;
const PRIMARY_ATTEMPTS = 3;

export type DispatchFn = (
  taskId: string,
  node: DAGNode,
  context: string
) => Promise<unknown>;

export type PaymentReleaseFn = (
  taskId: string,
  nodeId: string
) => Promise<string>;

export interface CoordinatorOptions {
  agentRegistry?: AgentRegistry;
  paymentService?: PaymentService;
  eventBus?: typeof eventBus;
  concurrency?: number;
  timeoutMs?: number;
  fetch?: typeof fetch;
  dispatch?: DispatchFn;
  /** Structured logger bound with correlation context (e.g. { taskId, requestId }) */
  logger?: pino.Logger;
  /** Custom quality scorer; defaults to the built-in scorer with per-type rules. */
  qualityScorer?: QualityScorer;
  /** Correlation ID propagated to downstream HTTP requests and used for tracing spans. */
  correlationId?: string;
  /** Token budget limits; defaults to the TASK_TOKEN_BUDGET env config. */
  budgetLimits?: Partial<BudgetLimits>;
}

export class ConcurrencyLimiter {
  private readonly queue: Array<() => void> = [];
  private active = 0;

  constructor(private readonly limit: number) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error('Concurrency limit must be a positive integer');
    }
  }

  run<T>(work: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = (): void => {
        this.active += 1;
        Promise.resolve()
          .then(work)
          .then(resolve, reject)
          .finally(() => {
            this.active -= 1;
            this.queue.shift()?.();
          });
      };

      if (this.active < this.limit) {
        start();
      } else {
        this.queue.push(start);
      }
    });
  }
}

class RetryableAgentError extends Error {}
class NonRetryableAgentError extends Error {}

function now(): string {
  return new Date().toISOString();
}

/** W3C traceparent traceId must be exactly 32 lowercase hex chars (16 bytes). */
function padTraceId(traceId: string): string {
  const hex = traceId.replace(/-/g, '').toLowerCase();
  return hex.length >= 32 ? hex.slice(0, 32) : hex.padStart(32, '0');
}

/** W3C spanId must be exactly 16 lowercase hex chars (8 bytes). */
function dehyphenate(uuid: string): string {
  const hex = uuid.replace(/-/g, '');
  return hex.length >= 16 ? hex.slice(0, 16) : hex.padStart(16, '0');
}

function asErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'unknown';
}

/**
 * Pull the agent's actual output out of its response envelope.
 *
 * A budget-aware agent returns `{ result, usage }`; a legacy one returns the
 * result directly. Accepting both means the budget work does not require every
 * agent to be redeployed in lockstep.
 */
function unwrapAgentResult(payload: unknown): unknown {
  if (payload && typeof payload === 'object' && 'result' in (payload as Record<string, unknown>)) {
    return (payload as Record<string, unknown>).result;
  }
  return payload;
}

/** Read the model an agent says it used, for accurate per-model pricing. */
function readAgentModel(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const model = (payload as Record<string, unknown>).model;
  return typeof model === 'string' && model.length > 0 ? model : undefined;
}

/** Read provider-reported usage off an agent response, if it sent any. */
function readAgentUsage(payload: unknown): LlmUsage | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const usage = (payload as Record<string, unknown>).usage as Record<string, unknown> | undefined;
  if (!usage || typeof usage !== 'object') return undefined;

  const promptTokens = Number(usage.promptTokens ?? usage.prompt_tokens);
  const completionTokens = Number(usage.completionTokens ?? usage.completion_tokens);
  if (!Number.isFinite(promptTokens) || !Number.isFinite(completionTokens)) return undefined;

  const total = Number(usage.totalTokens ?? usage.total_tokens);
  return {
    promptTokens,
    completionTokens,
    totalTokens: Number.isFinite(total) ? total : promptTokens + completionTokens,
  };
}

function isRetryable(err: unknown): boolean {
  return err instanceof RetryableAgentError;
}

/**
 * Detect an agent-side budget halt.
 *
 * A budgeted agent cannot throw across the HTTP boundary, so when its budget
 * runs out it returns `{ error: "BUDGET_EXHAUSTED" }` as an ordinary 200
 * response. Without this check the coordinator would unwrap that into a
 * "successful" node whose result is the string `BUDGET_EXHAUSTED` — the run
 * would appear to succeed while producing no output, and downstream nodes would
 * happily consume the error text as if it were a result.
 */
function isBudgetHalt(result: unknown): boolean {
  if (typeof result === 'string') return result === BUDGET_EXHAUSTED_MARKER;
  if (!result || typeof result !== 'object') return false;
  const error = (result as Record<string, unknown>).error;
  return typeof error === 'string' && error === BUDGET_EXHAUSTED_MARKER;
}

function sortByCost(agents: AgentRegistration[]): AgentRegistration[] {
  return [...agents].sort((a, b) => a.cost - b.cost);
}

export class Coordinator {
  private readonly bus: typeof eventBus;
  private readonly limiter: ConcurrencyLimiter;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly dispatchOverride?: DispatchFn;
  private readonly agentRegistry?: AgentRegistry;
  private readonly paymentService: PaymentService;
  private readonly qualityScorer: QualityScorer;
  private readonly log: pino.Logger;
  private correlationId: string;
  /**
   * Per-task token budget. Resolved lazily on first use so constructing a
   * Coordinator in a test never needs a config module.
   */
  private readonly budgetLimits: BudgetLimits;
  private readonly ledgers = new Map<string, TaskBudgetLedger>();
  /**
   * Task ids whose escrow release failed after the node's work already
   * completed (#852). Checked when the DAG settles so the task lands on the
   * distinct `payment_failed` status instead of a generic `failed`, and
   * cleared once the final status has been written.
   */
  private readonly paymentFailedTasks = new Set<string>();

  constructor(options: CoordinatorOptions = {}) {
    this.bus = options.eventBus ?? eventBus;
    this.limiter = new ConcurrencyLimiter(options.concurrency ?? DEFAULT_CONCURRENCY);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetch ?? fetch;
    this.dispatchOverride = options.dispatch;
    this.agentRegistry = options.agentRegistry;
    this.paymentService = options.paymentService ?? { release: async () => 'mock-hash' };
    this.qualityScorer = options.qualityScorer ?? new QualityScorer();
    this.log = options.logger ?? createLogger();
    this.budgetLimits = { ...budgetLimitsFromEnv(), ...options.budgetLimits };
    // Resolve correlationId: explicit option > AsyncLocalStorage > empty string
    this.correlationId = options.correlationId ?? currentTraceId() ?? '';
  }

  /**
   * The token ledger for a task, created on first access.
   *
   * The owning wallet is read from the task row so the persisted cost snapshot
   * records who was billed. Without it every `task_costs` row would carry an
   * empty `walletPublicKey`, and an operator could not attribute spend to a
   * payer from the database alone.
   */
  private ledgerForTask(taskId: string): TaskBudgetLedger {
    let ledger = this.ledgers.get(taskId);
    if (!ledger) {
      let walletPublicKey = '';
      try {
        walletPublicKey = createTaskDb(getTaskDb()).findById(taskId)?.walletPublicKey ?? '';
      } catch (err) {
        // Accounting must not be the reason a task cannot start. A ledger with
        // an unknown owner still enforces the cap correctly.
        this.log.child({ taskId }).warn({ err }, 'could not resolve task owner for cost accounting');
      }
      ledger = ledgerFor(taskId, { walletPublicKey, limits: this.budgetLimits });
      this.ledgers.set(taskId, ledger);
    }
    return ledger;
  }

  /**
   * Tokens the given task's node may still spend.
   *
   * Falls back to the per-call ceiling when the task has no ledger (a
   * standalone `dispatchNode` call), so the agent always receives a sane cap
   * rather than an unbounded one.
   */
  private currentAllowance(taskId: string | undefined): number {
    if (taskId === undefined) return this.budgetLimits.maxTokensPerCall;
    return this.ledgerForTask(taskId).allowanceFor();
  }

  /**
   * Fold a node's LLM spend into the task ledger and the database.
   *
   * Prefers the agent's own reported usage; falls back to estimating from the
   * serialized result, so a legacy agent that reports nothing still shows up in
   * the cost breakdown instead of costing nothing.
   */
  private recordNodeUsage(
    node: DAGNode,
    agentId: string,
    payload: unknown,
    result: unknown,
    taskId: string
  ): void {
    const ledger = this.ledgerForTask(taskId);
    const model = readAgentModel(payload) ?? node.type;

    const reported = readAgentUsage(payload);
    const promptText = typeof node.prompt === 'string' ? node.prompt : '';
    const resultText = typeof result === 'string' ? result : JSON.stringify(result ?? '');

    ledger.record(node.nodeId, {
      agentId,
      agentType: node.type,
      model,
      usage: reported,
      prompt: promptText,
      completion: resultText,
    });

    const entry = ledger
      .agents()
      .find(candidate => candidate.nodeId === node.nodeId);
    if (!entry) return;

    persistNodeUsage(taskId, node.nodeId, entry);
  }

  async executeDAG(
    taskId: string,
    dag: DAGNode[],
    onProgress?: (percentage: number) => void,
    signal?: AbortSignal
  ): Promise<void> {
    const nodesById = new Map(dag.map(node => [node.nodeId, node]));
    const orderedDag = topoSort(dag).map(nodeId => nodesById.get(nodeId)!);

    // Register an AbortController so DELETE /api/tasks/:id can abort this run.
    // We create our own controller and link it to any externally supplied signal
    // so the caller can also abort by aborting an upstream controller.
    const controller = new AbortController();
    if (signal) {
      signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
    registerTaskController(taskId, controller);

    try {
      // Establish an AsyncLocalStorage trace context (if not already present)
      // so downstream logging, span creation, and agent dispatch all share the
      // same traceId — regardless of whether we're invoked from an HTTP request
      // (context already set) or the background job worker (no context).
      const existing = currentTraceId();
      const taskLog = this.log.child({ taskId });
      if (existing) {
        await this.executeDAGInContext(taskId, dag, onProgress, controller.signal, taskLog);
        return;
      }
      const child = childSpanContext();
      const context = child ?? { traceId: this.correlationId || randomUUID(), spanId: randomUUID(), taskId };
      await runWithTraceContext(context, () =>
        this.executeDAGInContext(taskId, dag, onProgress, controller.signal, taskLog),
      );
    } finally {
      unregisterTaskController(taskId);
    }
  }

  private async executeDAGInContext(
    taskId: string,
    dag: DAGNode[],
    onProgress?: (percentage: number) => void,
    abortSignal?: AbortSignal,
    taskLog: pino.Logger = this.log.child({ taskId }),
  ): Promise<void> {
    // Re-resolve correlationId from AsyncLocalStorage in case it was not
    // available when the coordinator was constructed (e.g. job-worker path).
    if (!this.correlationId) {
      this.correlationId = currentTraceId() ?? '';
    }
    const completed = new Set<string>();
    const failed = new Set<string>();
    const scheduled = new Set<string>();

    // Account for any nodes that were already completed in a previous attempt
    for (const node of dag) {
      if (node.status === 'completed') {
        completed.add(node.nodeId);
        scheduled.add(node.nodeId);
      }
    }

    const nodeById = new Map(dag.map(node => [node.nodeId, node]));
    let inFlight = 0;
    let settled = false;

    const reportProgress = () => {
      if (dag.length === 0) {
        onProgress?.(100);
        return;
      }
      const pct = Math.round((completed.size / dag.length) * 100);
      onProgress?.(pct);
    };

    reportProgress();

    taskLog.info({ totalNodes: dag.length }, 'DAG execution started');

    // Open a tracing span for the full DAG execution.
    const dagSpan = this.correlationId
      ? tracingService.startSpan(this.correlationId, 'coordinator', 'executeDAG', {
          taskId,
          totalNodes: dag.length,
        })
      : null;

    updateTaskIfPresent(taskId, { status: 'running' });

    await new Promise<void>(resolve => {
      const finishIfSettled = (): void => {
        if (settled) return;

        // ── Cancellation path ──────────────────────────────────────────────
        // When aborted, mark the task cancelled as soon as all in-flight nodes
        // have resolved (we cannot forcibly stop already-dispatched HTTP
        // requests, but we stop scheduling new ones).
        if (abortSignal?.aborted && inFlight === 0) {
          settled = true;
          updateTaskIfPresent(taskId, { status: 'cancelled', dag });
          this.settleCost(taskId, 'failed', taskLog);
          this.bus.emit(taskId, {
            type: 'task_cancelled' as any,
            taskId,
            timestamp: now(),
          });
          taskLog.info(
            { completedCount: completed.size, cancelledCount: dag.filter(n => n.status === 'cancelled').length },
            'DAG execution cancelled'
          );
          if (dagSpan) {
            tracingService.endSpan(dagSpan.spanId, 'cancelled', {
              completedCount: completed.size,
            });
          }
          resolve();
          return;
        }

        if (completed.size + failed.size !== dag.length) return;
        settled = true;

        // Agent failures stay primary — a broken node means the task failed
        // on its merits. Otherwise a recorded payment fault outranks a clean
        // DAG, landing on the distinct `payment_failed` status (#852).
        const status =
          failed.size > 0
            ? 'failed'
            : this.paymentFailedTasks.has(taskId)
              ? 'payment_failed'
              : 'completed';
        updateTaskIfPresent(taskId, { status, dag });
        this.paymentFailedTasks.delete(taskId);

        // Settle the billing snapshot before emitting task_completed/failed:
        // a client that reacts to the event and immediately reads /cost should
        // not race the write.
        this.settleCost(taskId, status === 'completed' ? 'completed' : 'failed', taskLog);

        if (status === 'completed') {
          onProgress?.(100);
        }
        this.bus.emit(taskId, {
          type: status === 'completed' ? 'task_completed' : 'task_failed',
          taskId,
          timestamp: now(),
        });

        taskLog.info(
          { status, completedCount: completed.size, failedCount: failed.size },
          'DAG execution finished'
        );

        // Close the DAG span.
        if (dagSpan) {
          tracingService.endSpan(
            dagSpan.spanId,
            status === 'completed' ? 'completed' : 'failed',
            {
              completedCount: completed.size,
              failedCount: failed.size,
            }
          );
        }

        resolve();
      };

      /**
       * Cancel all pending nodes when an abort signal fires.
       * Nodes that are already running are allowed to finish; only those that
       * have not yet been scheduled are marked cancelled so the task can settle.
       */
      const cancelPendingNodes = (): void => {
        for (const node of dag) {
          if (node.status !== 'pending') continue;
          node.status = 'cancelled' as any;
          node.error = 'task_cancelled';
          // Mark as failed in the accounting sets so finishIfSettled can settle
          failed.add(node.nodeId);
          updateNode(taskId, node.nodeId, { status: 'failed' as any, error: 'task_cancelled' });
          this.bus.emit(taskId, {
            type: 'node_failed',
            taskId,
            nodeId: node.nodeId,
            timestamp: now(),
            payload: { error: 'task_cancelled' },
          });
        }
      };

      // Also listen for the abort signal mid-flight (e.g. fired while nodes
      // are executing) so we stop scheduling the moment it fires.
      if (abortSignal) {
        abortSignal.addEventListener('abort', () => {
          cancelPendingNodes();
          finishIfSettled();
        }, { once: true });
      }

      const failBlockedNodes = (includeDeadlocked: boolean): void => {
        for (const node of dag) {
          if (node.status !== 'pending') {
            continue;
          }

          const hasFailedDependency = node.dependencies.some(dep => failed.has(dep));
          const hasUnresolvedDependency = node.dependencies.some(dep => !nodeById.has(dep));
          const isDeadlocked =
            includeDeadlocked &&
            inFlight === 0 &&
            !node.dependencies.every(dep => completed.has(dep));

          if (!hasFailedDependency && !hasUnresolvedDependency && !isDeadlocked) {
            continue;
          }

          node.status = 'failed';
          node.error = hasUnresolvedDependency ? 'dependency_not_found' : 'upstream_failed';
          failed.add(node.nodeId);
          updateNode(taskId, node.nodeId, { status: 'failed', error: node.error });

          // Decrement reputation for blocked node's agent (#1108)
          if (node.agentId) {
            try {
              updateAgentReputation(node.agentId, -1);
            } catch (repErr) {
              taskLog.warn({ agentId: node.agentId, err: repErr }, 'failed to decrement agent reputation on node block');
            }
          }

          this.bus.emit(taskId, {
            type: 'node_failed',
            taskId,
            nodeId: node.nodeId,
            timestamp: now(),
            payload: { error: node.error },
          });

          taskLog.warn(
            { nodeId: node.nodeId, error: node.error },
            'node blocked by upstream failure'
          );
        }
      };

      const scheduleReadyNodes = (): void => {
        // ── Abort check ────────────────────────────────────────────────────
        // If the task has been cancelled while nodes were in-flight, cancel
        // all pending nodes immediately without dispatching new work.
        if (abortSignal?.aborted) {
          cancelPendingNodes();
          finishIfSettled();
          return;
        }

        let scheduledAny = false;

        for (const node of dag) {
          if (
            node.status !== 'pending' ||
            scheduled.has(node.nodeId) ||
            !node.dependencies.every(dep => completed.has(dep))
          ) {
            continue;
          }

          scheduledAny = true;
          scheduled.add(node.nodeId);
          inFlight += 1;
          this.limiter.run(() => this.runNode(taskId, node, nodeById, taskLog))
            .then(status => {
              if (status === 'completed') {
                completed.add(node.nodeId);
                reportProgress();
              } else {
                failed.add(node.nodeId);
              }
            })
            .catch(err => {
              taskLog.error({ err, nodeId: node.nodeId }, "runNode threw unexpectedly");
              failed.add(node.nodeId);
            })
            .finally(() => {
              inFlight -= 1;
              scheduleReadyNodes();
              failBlockedNodes(false);
              finishIfSettled();
            });
        }

        if (!scheduledAny && inFlight === 0) {
          failBlockedNodes(true);
          finishIfSettled();
        }
      };

      scheduleReadyNodes();
    });
  }

  /**
   * Send a node to an agent over HTTP.
   *
   * `taskId` is optional so the method stays usable standalone (and in tests)
   * without a budget context; when supplied, the agent is told its token
   * allowance and the call's usage is folded into the task's ledger.
   */
  async dispatchNode(
    node: DAGNode,
    context: string,
    agent?: AgentRegistration,
    taskId?: string,
    taskLogger?: pino.Logger,
  ): Promise<unknown> {
    const log = taskLogger ?? (taskId ? this.log.child({ taskId }) : this.log);
    const target = agent ?? await this.cheapestAgentFor(node.type);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    log.debug({ nodeId: node.nodeId, agentId: target.id, agentType: node.type }, 'dispatching node to agent');

    // Build request headers, propagating the correlation ID so the receiving
    // agent can continue the same trace. Also emit a W3C-style traceparent
    // header for standards-compliant downstream tracing.
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (this.correlationId) {
      headers['X-Correlation-ID'] = this.correlationId;
      const currentSpan = currentSpanId();
      if (currentSpan) {
        headers['traceparent'] = `00-${padTraceId(this.correlationId)}-${dehyphenate(currentSpan)}-01`;
      }
    }

    // Tell the agent how much it may spend, so it can cap max_tokens and trim
    // its prompt before calling the provider. Omitted entirely when we have no
    // task context, so an unbudgeted call looks exactly as it did before.
    const budgeted = taskId !== undefined;
    const allowance = this.currentAllowance(taskId);

    try {
      const response = await this.fetchImpl(`${target.endpoint.replace(/\/$/, '')}/execute`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          node,
          context,
          ...(budgeted ? { budget: { maxTokens: allowance } } : {}),
        }),
        signal: controller.signal,
      });

      if (response.status >= 500) {
        throw new RetryableAgentError(`Agent ${target.id} returned ${response.status}`);
      }
      if (!response.ok) {
        throw new NonRetryableAgentError(`Agent ${target.id} returned ${response.status}`);
      }

      const text = await response.text();
      const parsed = text ? JSON.parse(text) : {};

      // An agent that understands budgets reports its own usage; one that does
      // not returns a bare result, in which case we estimate from the payload
      // rather than recording nothing.
      const result = unwrapAgentResult(parsed);
      if (budgeted) {
        this.recordNodeUsage(node, target.id, parsed, result, taskId!);
      }
      return result;
    } catch (err) {
      if (err instanceof NonRetryableAgentError || err instanceof RetryableAgentError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        log.warn({ nodeId: node.nodeId, agentId: target.id, timeoutMs: this.timeoutMs }, 'agent dispatch timed out');
        throw new RetryableAgentError(`Agent ${target.id} timed out after ${this.timeoutMs}ms`);
      }
      throw new RetryableAgentError(asErrorMessage(err));
    } finally {
      clearTimeout(timeout);
    }
  }

  private async runNode(
    taskId: string,
    node: DAGNode,
    nodeById: Map<string, DAGNode>,
    taskLog: pino.Logger,
  ): Promise<'completed' | 'failed'> {
    node.status = 'running';
    updateNode(taskId, node.nodeId, { status: 'running' });
    this.bus.emit(taskId, {
      type: 'node_started',
      taskId,
      nodeId: node.nodeId,
      timestamp: now(),
    });

    // Open a per-node tracing span.
    const nodeSpan = this.correlationId
      ? tracingService.startSpan(this.correlationId, 'coordinator', 'node_execution', {
          taskId,
          nodeId: node.nodeId,
          agentType: node.type,
        })
      : null;

    taskLog.info(
      { nodeId: node.nodeId, agentType: node.type },
      'node execution started'
    );

    taskLog.info(
      { nodeId: node.nodeId, event: 'task.execution_trace', phase: 'start' },
      'task.execution_trace'
    );

    // Budget gate: refuse to start work we cannot pay for. Halting at the node
    // boundary (rather than letting the request go out and overrun) is what
    // makes the cap an actual cap.
    const ledger = this.ledgerForTask(taskId);
    try {
      ledger.assertCanSpend();
      assertDailyCostBudgetAvailable(taskId);
    } catch (err) {
      if (err instanceof BudgetExhaustedError) {
        this.failNodeForBudget(taskId, node, ledger, err, nodeSpan, taskLog);
        return 'failed';
      }
      throw err;
    }

    // Claim this node's share of the remaining budget *before* dispatching.
    // Without the claim, every concurrently-running node would size itself
    // against the same untouched remainder and the task could authorise several
    // times its cap. `dispatchNode` settles the claim via `record()` when it
    // sees provider usage.
    ledger.reserve(node.nodeId, ledger.allowanceFor());

    try {
      const { agentId, result } = await this.dispatchWithRetry(taskId, node, this.contextFor(node, nodeById), taskLog);

      // Paths that dispatch without a parseable agent response (a
      // `dispatchOverride`, or an agent that reports no usage) never settle the
      // claim. Give it back, or the task silently loses budget it never spent.
      if (ledger.usageCallsFor(node.nodeId) === 0) {
        ledger.release(node.nodeId);
      }

      // An agent that ran out of budget reports it as a normal response. Fail
      // the node so the DAG stops here, instead of storing the error marker as
      // a result and paying for downstream work that consumes it.
      if (isBudgetHalt(result)) {
        const budgetError = new BudgetExhaustedError(
          taskId,
          ledger.usedTokens,
          ledger.limits.maxTokensPerTask,
        );
        this.failNodeForBudget(taskId, node, ledger, budgetError, nodeSpan, taskLog);
        return 'failed';
      }

      node.status = 'completed';
      node.result = result;

      // Quality score the output and feed it back into reputation. Best-effort:
      // scoring never fails the node.
      const quality = this.scoreOutput(taskId, node, result, agentId, taskLog);
      if (quality) {
        node.quality = quality;
      }
      updateNode(taskId, node.nodeId, { status: 'completed', result, quality: node.quality });

      // Increment reputation on successful node completion (#1108)
      try {
        updateAgentReputation(agentId, +1);
      } catch (err) {
        taskLog.warn({ agentId, err }, 'failed to increment agent reputation on node completion');
      }

      this.bus.emit(taskId, {
        type: 'node_completed',
        taskId,
        nodeId: node.nodeId,
        timestamp: now(),
        payload: result,
      });

      taskLog.info(
        { nodeId: node.nodeId, agentType: node.type, score: node.quality?.score },
        'node completed'
      );

      taskLog.info(
        {
          nodeId: node.nodeId,
          event: 'task.execution_trace',
          phase: 'completed',
          score: node.quality?.score,
        },
        'task.execution_trace'
      );

      let txHash: string;
      try {
        txHash = await this.paymentService.release(taskId, node.nodeId);
      } catch (err) {
        // The node's work succeeded but the escrow release did not (#852).
        // Record a task-level payment fault so settlement surfaces the
        // distinct `payment_failed` status, and keep the node completed so
        // reconciliation can still see — and re-drive — the locked escrow.
        this.paymentFailedTasks.add(taskId);
        taskLog.error({ nodeId: node.nodeId, err }, 'payment release failed');
        if (nodeSpan) {
          tracingService.endSpan(nodeSpan.spanId, 'completed', { paymentRelease: 'failed' });
        }
        return 'completed';
      }
      this.bus.emit(taskId, {
        type: 'payment_released',
        taskId,
        nodeId: node.nodeId,
        timestamp: now(),
        payload: { txHash },
      });

      taskLog.info(
        { nodeId: node.nodeId, txHash },
        'payment released'
      );

      if (nodeSpan) tracingService.endSpan(nodeSpan.spanId, 'completed', { txHash });

      return 'completed';
    } catch (err) {
      // The call never produced usage, so give the claim back rather than
      // leaving the task permanently short of budget it never spent.
      if (ledger.usageCallsFor(node.nodeId) === 0) {
        ledger.release(node.nodeId);
      }

      node.status = 'failed';
      node.error = asErrorMessage(err);
      updateNode(taskId, node.nodeId, { status: 'failed', error: node.error });

      // Decrement reputation on node failure (#1108)
      try {
        updateAgentReputation(agentId, -1);
      } catch (repErr) {
        taskLog.warn({ agentId, err: repErr }, 'failed to decrement agent reputation on node failure');
      }

      this.bus.emit(taskId, {
        type: 'node_failed',
        taskId,
        nodeId: node.nodeId,
        timestamp: now(),
        payload: { error: node.error },
      });

      taskLog.error(
        { nodeId: node.nodeId, agentType: node.type, err },
        'node failed'
      );

      taskLog.info(
        {
          nodeId: node.nodeId,
          event: 'task.execution_trace',
          phase: 'failed',
          error: node.error,
        },
        'task.execution_trace'
      );

      if (nodeSpan) tracingService.endSpan(nodeSpan.spanId, 'failed', { error: asErrorMessage(err) });

      return 'failed';
    }
  }

  /**
   * Persist a task's final cost snapshot and drop its in-memory ledger.
   *
   * Also releases the coordinator's own reference, so a long-lived process that
   * runs many tasks does not retain a ledger per task for its lifetime.
   */
  private settleCost(
    taskId: string,
    status: 'completed' | 'failed',
    taskLog: pino.Logger = this.log.child({ taskId }),
  ): void {
    const ledger = this.ledgers.get(taskId);
    try {
      // A task that produced no LLM calls has no ledger, and therefore no cost
      // to settle — not an error.
      if (ledger) {
        const snapshot = settleTaskCost(taskId);
        if (snapshot) {
          taskLog.info(
            {
              status,
              usedTokens: snapshot.usedTokens,
              budgetTokens: snapshot.budgetTokens,
              costUsd: snapshot.costUsd,
              exceeded: snapshot.exceeded,
            },
            'task cost settled',
          );
        }
      }
    } catch (err) {
      taskLog.warn({ err }, 'failed to settle task cost');
    } finally {
      this.ledgers.delete(taskId);
    }
  }

  /**
   * Fail a node because the task's token budget is spent.
   *
   * The node is marked failed with a stable `budget_exhausted` code rather than
   * the raw error text, so clients and the UI can detect it without string
   * matching on a message. The rest of the DAG then fails as
   * `upstream_failed` through the normal blocked-node path, which is what makes
   * the halt graceful: the task ends in a well-defined state with the spend
   * that got it there, instead of throwing mid-flight.
   */
  private failNodeForBudget(
    taskId: string,
    node: DAGNode,
    ledger: TaskBudgetLedger,
    err: BudgetExhaustedError,
    nodeSpan: { spanId: string } | null,
    taskLog: pino.Logger = this.log.child({ taskId }),
  ): void {
    ledger.markExhausted(node.nodeId, 'unassigned', node.type);

    node.status = 'failed';
    node.error = 'budget_exhausted';
    updateNode(taskId, node.nodeId, { status: 'failed', error: node.error });
    this.bus.emit(taskId, {
      type: 'node_failed',
      taskId,
      nodeId: node.nodeId,
      timestamp: now(),
      payload: { error: 'budget_exhausted', reason: err.message },
    });

    taskLog.warn(
      {
        nodeId: node.nodeId,
        agentType: node.type,
        usedTokens: ledger.usedTokens,
        budgetTokens: ledger.limits.maxTokensPerTask,
        costUsd: ledger.costUsd,
      },
      'node halted — task token budget exhausted',
    );

    if (nodeSpan) {
      tracingService.endSpan(nodeSpan.spanId, 'failed', { error: 'budget_exhausted' });
    }
  }

  private contextFor(node: DAGNode, nodeById: Map<string, DAGNode>): string {
    return node.dependencies
      .map(dep => nodeById.get(dep)?.result)
      .filter(result => result !== undefined)
      .map(result => JSON.stringify(result))
      .join('\n');
  }

  /**
   * Score a completed agent output, persist it with the task execution record,
   * and feed it back into the agent's reputation. Best-effort: scoring failures
   * are logged and never fail the node.
   */
  private scoreOutput(
    taskId: string,
    node: DAGNode,
    result: unknown,
    agentId: string | undefined,
    taskLog: pino.Logger,
  ): QualityScore | undefined {
    try {
      const quality = this.qualityScorer.scoreForAgentType(result, node.prompt, node.type);
      if (!quality) {
        taskLog.debug(
          { nodeId: node.nodeId, agentType: node.type },
          'quality scoring disabled for agent type'
        );
        return undefined;
      }

      if (agentId) {
        recordQualityScore({
          taskId,
          nodeId: node.nodeId,
          agentId,
          agentType: node.type,
          score: quality.score,
          completeness: quality.completeness.score,
          relevance: quality.relevance.score,
          format: quality.format.score,
          needsReview: quality.needsReview,
          timestamp: quality.timestamp,
        });
        updateAgentReputation(agentId, reputationDeltaForScore(quality.score));
      }

      taskLog.info(
        {
          nodeId: node.nodeId,
          agentId,
          agentType: node.type,
          score: quality.score,
          needsReview: quality.needsReview,
        },
        'agent output quality scored'
      );

      if (quality.needsReview) {
        taskLog.warn(
          {
            nodeId: node.nodeId,
            agentId,
            agentType: node.type,
            score: quality.score,
            threshold: this.qualityScorer.getRules(node.type).reviewThreshold,
          },
          'low quality output flagged for review'
        );
      }

      return quality;
    } catch (err) {
      taskLog.warn(
        { nodeId: node.nodeId, agentType: node.type, err },
        'quality scoring failed'
      );
      return undefined;
    }
  }

  private async dispatchWithRetry(
    taskId: string,
    node: DAGNode,
    context: string,
    taskLog: pino.Logger,
  ): Promise<{ agentId?: string; result: unknown }> {
    if (this.dispatchOverride) {
      return { result: await this.dispatchOverride(taskId, node, context) };
    }

    const agents = await this.agentsFor(node.type);
    const primary = agents[0];
    let lastError: unknown = new Error(`No agent registered for type: ${node.type}`);

    for (let attempt = 1; attempt <= PRIMARY_ATTEMPTS; attempt += 1) {
      try {
        return {
          agentId: primary.id,
          result: await this.dispatchNode(node, context, primary, taskId, taskLog),
        };
      } catch (err) {
        lastError = err;
        if (!isRetryable(err)) throw err;
        taskLog.warn(
          { nodeId: node.nodeId, attempt, agentId: primary.id },
          'retrying dispatch after failure'
        );
      }
    }

    const fallback = selectFallbackAgent(agents, primary.id) ?? agents.find(agent => agent.id !== primary.id);
    if (fallback) {
      taskLog.warn(
        { nodeId: node.nodeId, primaryId: primary.id, fallbackId: fallback.id, correlationId: this.correlationId },
        'falling back to alternative agent'
      );
      this.bus.emit(taskId, {
        type: 'AgentFailedOver',
        taskId,
        nodeId: node.nodeId,
        timestamp: now(),
        payload: {
          fromAgentId: primary.id,
          toAgentId: fallback.id,
          correlationId: this.correlationId,
        },
      });
      try {
        return {
          agentId: fallback.id,
          result: await this.dispatchNode(node, context, fallback, taskId, taskLog),
        };
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError;
  }

  private async cheapestAgentFor(agentType: string): Promise<AgentRegistration> {
    return (await this.agentsFor(agentType))[0];
  }

  private async agentsFor(agentType: string): Promise<AgentRegistration[]> {
    if (!this.agentRegistry) {
      throw new Error(`No agent registry configured for type: ${agentType}`);
    }

    const agents = sortByCost(await this.agentRegistry.getAgents(agentType)).filter(
      (agent) => agent.status === 'online'
    );
    if (agents.length === 0) {
      throw new Error(`No agent registered for type: ${agentType}`);
    }
    return agents;
  }
}

export async function executeDAG(
  task: Task,
  dispatch: DispatchFn,
  releasePayment: PaymentReleaseFn,
  onProgress?: (percentage: number) => void
): Promise<void> {
  const log = createLogger({ taskId: task.id, requestId: task.requestId });

  const coordinator = new Coordinator({
    dispatch,
    paymentService: { release: releasePayment },
    logger: log,
    correlationId: task.traceId,
  });

  await coordinator.executeDAG(task.id, task.dag, onProgress);
}

/**
 * Creates a job handler function suitable for JobWorker to execute tasks
 * from the background job queue.
 */
export function createTaskJobHandler(
  dispatch: DispatchFn,
  releasePayment: PaymentReleaseFn
): (job: Job, updateProgress: (percentage: number) => void) => Promise<void> {
  return async (job: Job, updateProgress: (percentage: number) => void) => {
    const task = getTask(job.taskId);
    if (!task) {
      throw new Error(`Task ${job.taskId} not found for job ${job.id}`);
    }

    if (task.status === "cancelled") {
      return;
    }

    // Reset any failed nodes from a previous attempt so retry executes them
    let hasReset = false;
    for (const node of task.dag) {
      if (node.status === "failed") {
        node.status = "pending";
        node.error = undefined;
        hasReset = true;
      }
    }
    if (hasReset) {
      updateTaskIfPresent(task.id, { dag: task.dag });
    }

    await executeDAG(task, dispatch, releasePayment, updateProgress);

    const refreshedTask = getTask(job.taskId);
    if (refreshedTask && refreshedTask.status === "failed") {
      const firstErrorNode = refreshedTask.dag.find((n) => n.status === "failed");
      throw new Error(firstErrorNode?.error || "Task execution failed");
    }
  };
}

function updateTaskIfPresent(taskId: string, patch: Partial<Task>): void {
  try {
    updateTask(taskId, patch);
  } catch {
    // Unit tests can exercise the coordinator without creating a task first.
  }
}

