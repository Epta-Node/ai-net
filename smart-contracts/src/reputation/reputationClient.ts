/**
 * TypeScript SDK wrapper for the on-chain Reputation contract (#1025).
 *
 * Mirrors contracts/reputation/src/lib.rs. A registered Coordinator reports
 * each task outcome; the contract adds `qualityScore` (0–100) on success,
 * subtracts 25 on failure and keeps the score within [0, 1000].
 *
 * The generated Soroban bindings return contract structs with their Rust
 * (snake_case) field names, 64-bit integers as `bigint` and `Bytes` as
 * `Uint8Array`/`Buffer`. This wrapper validates those raw values and converts
 * them to the camelCase types below, so callers never handle raw XDR shapes.
 *
 * Key operations:
 *  - `recordCompletion` – report a task outcome (Coordinator only)
 *  - `getReputation`    – an agent's score, task count and success rate (read-only)
 *  - `getLeaderboard`   – top agents by score, at most 20 (read-only)
 *  - `addCoordinator` / `removeCoordinator` / `isCoordinator` – allow-list (admin)
 */

/** Thin wrapper around an assembled Soroban transaction. */
export interface AssembledTransaction<T> {
  signAndSend(): Promise<T>;
  simulate(): Promise<T>;
}

// ---------------------------------------------------------------------------
// Constants (mirror contracts/reputation/src/lib.rs)
// ---------------------------------------------------------------------------

export const REPUTATION_MAX_SCORE = 1000;
export const REPUTATION_MIN_SCORE = 0;
export const REPUTATION_FAILURE_PENALTY = 25;
export const REPUTATION_MAX_QUALITY_SCORE = 100;
export const REPUTATION_MAX_LEADERBOARD = 20;
export const REPUTATION_MAX_AGENT_ID_LEN = 64;

/** Contract error codes (contracts/reputation/src/errors.rs). */
export enum ReputationError {
  AlreadyInitialized = 1,
  NotInitialized = 2,
  Unauthorized = 3,
  InvalidQualityScore = 4,
  InvalidAgentId = 5,
  AlreadyRecorded = 6,
  InvalidLimit = 7,
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** An agent's on-chain reputation. */
export interface ReputationRecord {
  /** Weighted score in [0, 1000]. */
  score: number;
  /** Tasks recorded for the agent, successful or not. */
  totalTasks: number;
  /** Successful tasks as a whole percentage of `totalTasks` (0–100). */
  successRate: number;
}

export interface LeaderboardEntry {
  agentId: string;
  score: number;
}

export interface RecordCompletionInput {
  /** Registered Coordinator address; must sign the transaction. */
  coordinator: string;
  /** Agent id, as a UTF-8 string or raw bytes (1–64 bytes). */
  agentId: string | Uint8Array;
  /** 32-byte task id, as used by the task store. */
  taskId: Uint8Array;
  success: boolean;
  /** 0–100; ignored by the contract for failed tasks. */
  qualityScore: number;
}

/** Integer as returned by the bindings: `u32` as number, `i64`/`u64` as bigint. */
type RawInt = number | bigint | string;

/** `ReputationRecord` exactly as the bindings return it. */
export interface RawReputationRecord {
  score: RawInt;
  total_tasks: RawInt;
  success_rate: RawInt;
}

/** Raw Soroban contract client (generated bindings shape). */
export interface ReputationContractClient {
  initialize(admin: string): AssembledTransaction<void>;
  add_coordinator(coordinator: string): AssembledTransaction<void>;
  remove_coordinator(coordinator: string): AssembledTransaction<void>;
  is_coordinator(coordinator: string): AssembledTransaction<boolean>;
  record_completion(
    coordinator: string,
    agent_id: Uint8Array,
    task_id: Uint8Array,
    success: boolean,
    quality_score: number,
  ): AssembledTransaction<RawReputationRecord>;
  get_reputation(agent_id: Uint8Array): AssembledTransaction<RawReputationRecord>;
  get_leaderboard(limit: number): AssembledTransaction<Array<[Uint8Array, RawInt]>>;
}

// ---------------------------------------------------------------------------
// Conversion helpers
// ---------------------------------------------------------------------------

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false });

/** Encode an agent id to the bytes the contract stores. */
export function encodeAgentId(agentId: string | Uint8Array): Uint8Array {
  const bytes = typeof agentId === 'string' ? encoder.encode(agentId) : agentId;
  if (bytes.length === 0 || bytes.length > REPUTATION_MAX_AGENT_ID_LEN) {
    throw new RangeError(
      `agentId must be 1–${REPUTATION_MAX_AGENT_ID_LEN} bytes, got ${bytes.length}`,
    );
  }
  return bytes;
}

/** Convert a raw binding integer to a safe JS number. */
function toSafeNumber(value: unknown, field: string): number {
  let n: number;
  if (typeof value === 'bigint') {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new RangeError(`${field} is outside the safe integer range: ${value}`);
    }
    n = Number(value);
  } else if (typeof value === 'number') {
    n = value;
  } else if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    return toSafeNumber(BigInt(value), field);
  } else {
    throw new TypeError(`${field} must be an integer, got ${typeof value}`);
  }
  if (!Number.isSafeInteger(n)) {
    throw new TypeError(`${field} must be an integer, got ${value}`);
  }
  return n;
}

/** Deserialize the contract's `ReputationRecord` into its SDK form. */
export function parseReputationRecord(raw: unknown): ReputationRecord {
  if (raw === null || typeof raw !== 'object') {
    throw new TypeError('ReputationRecord must be an object');
  }
  const r = raw as Record<string, unknown>;
  for (const field of ['score', 'total_tasks', 'success_rate']) {
    if (!(field in r)) {
      throw new TypeError(`ReputationRecord is missing "${field}"`);
    }
  }
  return {
    score: toSafeNumber(r.score, 'score'),
    totalTasks: toSafeNumber(r.total_tasks, 'total_tasks'),
    successRate: toSafeNumber(r.success_rate, 'success_rate'),
  };
}

// ---------------------------------------------------------------------------
// SDK
// ---------------------------------------------------------------------------

export class ReputationSDK {
  constructor(private readonly client: ReputationContractClient) {}

  /** One-time setup; `admin` manages the Coordinator allow-list. */
  async initialize(admin: string): Promise<void> {
    await this.client.initialize(admin).signAndSend();
  }

  /** Allow `coordinator` to report task outcomes (admin signs). */
  async addCoordinator(coordinator: string): Promise<void> {
    await this.client.add_coordinator(coordinator).signAndSend();
  }

  /** Revoke `coordinator`'s permission to report outcomes (admin signs). */
  async removeCoordinator(coordinator: string): Promise<void> {
    await this.client.remove_coordinator(coordinator).signAndSend();
  }

  /** Whether `coordinator` may report outcomes (read-only). */
  async isCoordinator(coordinator: string): Promise<boolean> {
    return this.client.is_coordinator(coordinator).simulate();
  }

  /**
   * Report a task outcome and return the agent's updated reputation.
   * Inputs are validated locally so a bad call fails before it is signed.
   */
  async recordCompletion(input: RecordCompletionInput): Promise<ReputationRecord> {
    const { coordinator, agentId, taskId, success, qualityScore } = input;
    if (
      !Number.isInteger(qualityScore) ||
      qualityScore < 0 ||
      qualityScore > REPUTATION_MAX_QUALITY_SCORE
    ) {
      throw new RangeError(
        `qualityScore must be an integer 0–${REPUTATION_MAX_QUALITY_SCORE}, got ${qualityScore}`,
      );
    }
    if (taskId.length !== 32) {
      throw new RangeError(`taskId must be 32 bytes, got ${taskId.length}`);
    }
    const raw = await this.client
      .record_completion(coordinator, encodeAgentId(agentId), taskId, success, qualityScore)
      .signAndSend();
    return parseReputationRecord(raw);
  }

  /** An agent's reputation; an agent with no history reads as all zeros. */
  async getReputation(agentId: string | Uint8Array): Promise<ReputationRecord> {
    const raw = await this.client.get_reputation(encodeAgentId(agentId)).simulate();
    return parseReputationRecord(raw);
  }

  /** Up to `limit` (≤ 20) top agents by score, highest first. */
  async getLeaderboard(limit = REPUTATION_MAX_LEADERBOARD): Promise<LeaderboardEntry[]> {
    if (!Number.isInteger(limit) || limit < 0 || limit > REPUTATION_MAX_LEADERBOARD) {
      throw new RangeError(
        `limit must be an integer 0–${REPUTATION_MAX_LEADERBOARD}, got ${limit}`,
      );
    }
    const raw = await this.client.get_leaderboard(limit).simulate();
    return raw.map(([agentId, score]) => ({
      agentId: decoder.decode(agentId),
      score: toSafeNumber(score, 'score'),
    }));
  }
}
