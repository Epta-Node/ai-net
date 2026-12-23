/**
 * TypeScript SDK wrapper for the escrow Dispute contract (#1026).
 *
 * Mirrors contracts/dispute/src/lib.rs (not the multi-phase
 * `dispute_resolution` contract wrapped by ./resolution.ts). A task's payment
 * is held in escrow for 48 hours; within that window the payer may open a
 * dispute, which three fixed arbitrators decide 2-of-3 within a further 48
 * hours. `Uphold` claws the payment back to the claimant, `Reject` releases it
 * to the agent, and no majority by the deadline counts as `Reject`.
 *
 * Key operations:
 *  - `createEscrow`  – the payer deposits a task's payment
 *  - `releaseEscrow` – pay the agent once the dispute window has passed
 *  - `openDispute`   – the payer files a claim (reason stored off-chain as SHA-256)
 *  - `vote`          – an arbitrator votes `Uphold` or `Reject`
 *  - `resolve`       – settle once 2 votes agree or the deadline has passed
 *  - `getDispute` / `getEscrow` / `getArbitrators` – read-only views
 */

import { createHash } from 'crypto';

/** Thin wrapper around an assembled Soroban transaction. */
export interface AssembledTransaction<T> {
  signAndSend(): Promise<T>;
  simulate(): Promise<T>;
}

/** Window after escrow creation in which a dispute may be opened, in seconds. */
export const ESCROW_DISPUTE_WINDOW_SECS = 48 * 60 * 60;
/** Window after a dispute is opened in which arbitrators vote, in seconds. */
export const ARBITRATION_WINDOW_SECS = 48 * 60 * 60;
/** Matching votes needed to decide (2-of-3). */
export const ARBITRATION_VOTES_TO_DECIDE = 2;

export type DisputeVerdict = 'Uphold' | 'Reject';

/** On-chain discriminants of `DisputeStatus` (contracts/dispute/src/types.rs). */
export enum DisputeStatus {
  Open = 0,
  Upheld = 1,
  Rejected = 2,
}

/** On-chain discriminants of `EscrowStatus`. */
export enum EscrowStatus {
  Held = 0,
  Disputed = 1,
  Released = 2,
  ClawedBack = 3,
}

/** Contract error codes (contracts/dispute/src/errors.rs). */
export enum DisputeError {
  AlreadyInitialized = 1,
  NotInitialized = 2,
  InvalidArbitrators = 3,
  InvalidAmount = 4,
  EscrowExists = 5,
  NoEscrowFound = 6,
  DisputeWindowClosed = 7,
  DisputeAlreadyOpen = 8,
  NotPayer = 9,
  NoDisputeFound = 10,
  NotArbitrator = 11,
  AlreadyVoted = 12,
  VotingClosed = 13,
  DisputeResolved = 14,
  DisputeStillOpen = 15,
  EscrowDisputed = 16,
  InvalidSlashAmount = 17,
}

export interface EscrowRecord {
  payer: string;
  agent: string;
  agentId: string;
  token: string;
  /** In stroops. */
  amount: bigint;
  createdAt: number;
  disputeWindowEndsAt: number;
  status: EscrowStatus;
}

export interface DisputeRecord {
  taskId: Uint8Array;
  claimant: string;
  reasonHash: Uint8Array;
  openedAt: number;
  disputeDeadline: number;
  upholdVotes: number;
  rejectVotes: number;
  voters: string[];
  status: DisputeStatus;
}

export interface CreateEscrowInput {
  taskId: Uint8Array;
  payer: string;
  agent: string;
  agentId: string;
  token: string;
  amount: bigint;
}

type RawInt = bigint | number | string;
/** Unit enum as returned by the bindings. */
type RawVerdict = { tag: DisputeVerdict; values?: void };

export interface RawEscrow {
  payer: string;
  agent: string;
  agent_id: string;
  token: string;
  amount: RawInt;
  created_at: RawInt;
  dispute_window_ends_at: RawInt;
  status: number;
}

export interface RawDisputeRecord {
  task_id: Uint8Array;
  claimant: string;
  reason_hash: Uint8Array;
  opened_at: RawInt;
  dispute_deadline: RawInt;
  uphold_votes: number;
  reject_votes: number;
  voters: string[];
  status: number;
}

/** Raw Soroban contract client (generated bindings shape). */
export interface DisputeContractClient {
  initialize(admin: string, arbitrators: string[]): AssembledTransaction<void>;
  set_staking(staking: string, slash_amount: bigint): AssembledTransaction<void>;
  get_arbitrators(): AssembledTransaction<string[]>;
  create_escrow(
    task_id: Uint8Array,
    payer: string,
    agent: string,
    agent_id: string,
    token: string,
    amount: bigint,
  ): AssembledTransaction<RawEscrow>;
  release_escrow(task_id: Uint8Array): AssembledTransaction<void>;
  open_dispute(
    task_id: Uint8Array,
    claimant: string,
    reason_hash: Uint8Array,
  ): AssembledTransaction<RawDisputeRecord>;
  vote(task_id: Uint8Array, arbitrator: string, verdict: RawVerdict): AssembledTransaction<RawDisputeRecord>;
  resolve(task_id: Uint8Array): AssembledTransaction<RawVerdict>;
  get_dispute(task_id: Uint8Array): AssembledTransaction<RawDisputeRecord>;
  get_escrow(task_id: Uint8Array): AssembledTransaction<RawEscrow>;
}

/** SHA-256 of a dispute reason; the reason itself stays off-chain. */
export function hashDisputeReason(reason: string): Uint8Array {
  return new Uint8Array(createHash('sha256').update(reason, 'utf8').digest());
}

function int(value: RawInt, field: string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  throw new TypeError(`${field} must be an integer, got ${String(value)}`);
}

function seconds(value: RawInt, field: string): number {
  const n = int(value, field);
  if (n < 0n || n > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`${field} is not a valid timestamp: ${n}`);
  }
  return Number(n);
}

function enumValue<E extends Record<string, string | number>>(
  e: E,
  value: number,
  name: string,
): E[keyof E] {
  if (typeof value !== 'number' || !(value in e)) {
    throw new TypeError(`unknown ${name}: ${String(value)}`);
  }
  return value as E[keyof E];
}

export function parseEscrow(raw: RawEscrow): EscrowRecord {
  return {
    payer: raw.payer,
    agent: raw.agent,
    agentId: raw.agent_id,
    token: raw.token,
    amount: int(raw.amount, 'amount'),
    createdAt: seconds(raw.created_at, 'created_at'),
    disputeWindowEndsAt: seconds(raw.dispute_window_ends_at, 'dispute_window_ends_at'),
    status: enumValue(EscrowStatus, raw.status, 'EscrowStatus'),
  };
}

export function parseDisputeRecord(raw: RawDisputeRecord): DisputeRecord {
  return {
    taskId: raw.task_id,
    claimant: raw.claimant,
    reasonHash: raw.reason_hash,
    openedAt: seconds(raw.opened_at, 'opened_at'),
    disputeDeadline: seconds(raw.dispute_deadline, 'dispute_deadline'),
    upholdVotes: raw.uphold_votes,
    rejectVotes: raw.reject_votes,
    voters: [...raw.voters],
    status: enumValue(DisputeStatus, raw.status, 'DisputeStatus'),
  };
}

function parseVerdict(raw: RawVerdict): DisputeVerdict {
  if (raw?.tag !== 'Uphold' && raw?.tag !== 'Reject') {
    throw new TypeError(`unknown DisputeVerdict: ${JSON.stringify(raw)}`);
  }
  return raw.tag;
}

function requireTaskId(taskId: Uint8Array): void {
  if (taskId.length !== 32) {
    throw new RangeError(`taskId must be 32 bytes, got ${taskId.length}`);
  }
}

export class DisputeSDK {
  constructor(private readonly client: DisputeContractClient) {}

  /** One-time setup with exactly three distinct arbitrators. */
  async initialize(admin: string, arbitrators: string[]): Promise<void> {
    if (arbitrators.length !== 3 || new Set(arbitrators).size !== 3) {
      throw new RangeError('exactly three distinct arbitrators are required');
    }
    await this.client.initialize(admin, arbitrators).signAndSend();
  }

  /** Link the staking contract; `slashAmount` stroops are slashed on Uphold. */
  async setStaking(staking: string, slashAmount: bigint): Promise<void> {
    if (slashAmount < 0n) throw new RangeError('slashAmount must not be negative');
    await this.client.set_staking(staking, slashAmount).signAndSend();
  }

  async getArbitrators(): Promise<string[]> {
    return this.client.get_arbitrators().simulate();
  }

  async createEscrow(input: CreateEscrowInput): Promise<EscrowRecord> {
    requireTaskId(input.taskId);
    if (input.amount <= 0n) throw new RangeError('amount must be positive');
    const raw = await this.client
      .create_escrow(input.taskId, input.payer, input.agent, input.agentId, input.token, input.amount)
      .signAndSend();
    return parseEscrow(raw);
  }

  async releaseEscrow(taskId: Uint8Array): Promise<void> {
    requireTaskId(taskId);
    await this.client.release_escrow(taskId).signAndSend();
  }

  /**
   * Open a dispute. `reason` may be the off-chain reason text (hashed here)
   * or its 32-byte SHA-256.
   */
  async openDispute(
    taskId: Uint8Array,
    claimant: string,
    reason: string | Uint8Array,
  ): Promise<DisputeRecord> {
    requireTaskId(taskId);
    const reasonHash = typeof reason === 'string' ? hashDisputeReason(reason) : reason;
    if (reasonHash.length !== 32) {
      throw new RangeError(`reason hash must be 32 bytes, got ${reasonHash.length}`);
    }
    const raw = await this.client.open_dispute(taskId, claimant, reasonHash).signAndSend();
    return parseDisputeRecord(raw);
  }

  async vote(taskId: Uint8Array, arbitrator: string, verdict: DisputeVerdict): Promise<DisputeRecord> {
    requireTaskId(taskId);
    const raw = await this.client.vote(taskId, arbitrator, { tag: verdict, values: undefined }).signAndSend();
    return parseDisputeRecord(raw);
  }

  async resolve(taskId: Uint8Array): Promise<DisputeVerdict> {
    requireTaskId(taskId);
    return parseVerdict(await this.client.resolve(taskId).signAndSend());
  }

  async getDispute(taskId: Uint8Array): Promise<DisputeRecord> {
    requireTaskId(taskId);
    return parseDisputeRecord(await this.client.get_dispute(taskId).simulate());
  }

  async getEscrow(taskId: Uint8Array): Promise<EscrowRecord> {
    requireTaskId(taskId);
    return parseEscrow(await this.client.get_escrow(taskId).simulate());
  }
}
