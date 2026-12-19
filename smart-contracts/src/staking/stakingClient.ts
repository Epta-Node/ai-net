/**
 * TypeScript SDK wrapper for the Agent Bond Staking contract (#1027).
 *
 * Mirrors contracts/staking/src/lib.rs. Agents stake a bond (default 10 XLM)
 * before they are eligible for tasks; the dispute contract may slash it, and a
 * slash that leaves it below the minimum suspends the agent. Withdrawing needs
 * `initiateUnstake`, a 7-day notice period and no open disputes.
 *
 * Amounts are in stroops (1 XLM = 10_000_000) as `bigint`, matching the
 * contract's `i128`.
 *
 * Key operations:
 *  - `stake`            – deposit a bond (first stake binds the agent to `owner`)
 *  - `initiateUnstake`  – start the 7-day notice period
 *  - `unstake`          – withdraw the full bond after the notice period
 *  - `getStake`         – the agent's `StakeRecord` (read-only)
 *  - `isEligible`       – Active and at or above the minimum (read-only)
 *  - `getOpenDisputes`  – open disputes blocking withdrawal (read-only)
 *  - `setDisputeContract` / `setMinStake` – admin configuration
 */

/** Thin wrapper around an assembled Soroban transaction. */
export interface AssembledTransaction<T> {
  signAndSend(): Promise<T>;
  simulate(): Promise<T>;
}

/** Default minimum stake: 10 XLM, in stroops. */
export const DEFAULT_MIN_STAKE_STROOPS = 100_000_000n;
/** Notice period between `initiateUnstake` and `unstake`, in seconds. */
export const UNSTAKE_NOTICE_SECS = 7 * 24 * 60 * 60;

/** On-chain discriminants of `StakeStatus` (contracts/staking/src/types.rs). */
export enum StakeStatus {
  Active = 0,
  Suspended = 1,
  Unstaking = 2,
  Withdrawn = 3,
}

/** Contract error codes (contracts/staking/src/errors.rs). */
export enum StakingError {
  AlreadyInitialized = 1,
  NotInitialized = 2,
  Unauthorized = 3,
  InvalidAmount = 4,
  InsufficientStake = 5,
  NotFound = 6,
  UnstakeNoticePeriod = 7,
  AgentHasOpenDispute = 8,
  UnstakePending = 9,
  NothingStaked = 10,
  DisputeContractNotSet = 11,
  NoOpenDispute = 12,
}

export interface StakeRecord {
  owner: string;
  /** Current bond, in stroops. */
  amount: bigint;
  /** Unix seconds of the stake that (re)activated the agent. */
  stakedAt: number;
  /** Unix seconds of `initiateUnstake`, or `null` when none is pending. */
  unstakeInitiatedAt: number | null;
  status: StakeStatus;
}

/** `StakeRecord` exactly as the generated bindings return it. */
export interface RawStakeRecord {
  owner: string;
  amount: bigint | number | string;
  staked_at: bigint | number | string;
  unstake_initiated_at?: bigint | number | string | null;
  status: number;
}

/** Raw Soroban contract client (generated bindings shape). */
export interface StakingContractClient {
  initialize(admin: string, token: string): AssembledTransaction<void>;
  set_dispute_contract(dispute_contract: string): AssembledTransaction<void>;
  set_min_stake(amount: bigint): AssembledTransaction<void>;
  get_min_stake(): AssembledTransaction<bigint>;
  get_dispute_contract(): AssembledTransaction<string | undefined>;
  stake(agent_id: string, owner: string, amount: bigint): AssembledTransaction<RawStakeRecord>;
  initiate_unstake(agent_id: string): AssembledTransaction<RawStakeRecord>;
  unstake(agent_id: string): AssembledTransaction<bigint>;
  get_stake(agent_id: string): AssembledTransaction<RawStakeRecord>;
  get_open_disputes(agent_id: string): AssembledTransaction<number>;
  is_eligible(agent_id: string): AssembledTransaction<boolean>;
}

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  throw new TypeError(`${field} must be an integer, got ${String(value)}`);
}

function toSeconds(value: unknown, field: string): number {
  const n = toBigInt(value, field);
  if (n < 0n || n > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`${field} is not a valid timestamp: ${n}`);
  }
  return Number(n);
}

/** Deserialize the contract's `StakeRecord`. */
export function parseStakeRecord(raw: RawStakeRecord): StakeRecord {
  if (!(raw.status in StakeStatus) || typeof raw.status !== 'number') {
    throw new TypeError(`unknown StakeStatus: ${String(raw.status)}`);
  }
  const initiated = raw.unstake_initiated_at;
  return {
    owner: raw.owner,
    amount: toBigInt(raw.amount, 'amount'),
    stakedAt: toSeconds(raw.staked_at, 'staked_at'),
    unstakeInitiatedAt:
      initiated === undefined || initiated === null
        ? null
        : toSeconds(initiated, 'unstake_initiated_at'),
    status: raw.status as StakeStatus,
  };
}

/** When `unstake` becomes possible for a record, or `null` if not initiated. */
export function unstakeAvailableAt(record: StakeRecord): number | null {
  return record.unstakeInitiatedAt === null
    ? null
    : record.unstakeInitiatedAt + UNSTAKE_NOTICE_SECS;
}

function requirePositive(amount: bigint, field: string): void {
  if (amount <= 0n) {
    throw new RangeError(`${field} must be positive, got ${amount}`);
  }
}

export class StakingSDK {
  constructor(private readonly client: StakingContractClient) {}

  async initialize(admin: string, token: string): Promise<void> {
    await this.client.initialize(admin, token).signAndSend();
  }

  /** Configure the only contract allowed to slash (admin signs). */
  async setDisputeContract(disputeContract: string): Promise<void> {
    await this.client.set_dispute_contract(disputeContract).signAndSend();
  }

  /** Change the minimum stake, in stroops (admin signs). */
  async setMinStake(amount: bigint): Promise<void> {
    requirePositive(amount, 'amount');
    await this.client.set_min_stake(amount).signAndSend();
  }

  async getMinStake(): Promise<bigint> {
    return toBigInt(await this.client.get_min_stake().simulate(), 'min_stake');
  }

  /**
   * Deposit `amount` stroops for `agentId`, signed by `owner`. The agent's
   * total bond must reach the minimum, otherwise the contract returns
   * `InsufficientStake`.
   */
  async stake(agentId: string, owner: string, amount: bigint): Promise<StakeRecord> {
    requirePositive(amount, 'amount');
    return parseStakeRecord(await this.client.stake(agentId, owner, amount).signAndSend());
  }

  /** Start the 7-day notice period; the agent stops being eligible now. */
  async initiateUnstake(agentId: string): Promise<StakeRecord> {
    return parseStakeRecord(await this.client.initiate_unstake(agentId).signAndSend());
  }

  /** Withdraw the full bond; returns the amount withdrawn, in stroops. */
  async unstake(agentId: string): Promise<bigint> {
    return toBigInt(await this.client.unstake(agentId).signAndSend(), 'amount');
  }

  async getStake(agentId: string): Promise<StakeRecord> {
    return parseStakeRecord(await this.client.get_stake(agentId).simulate());
  }

  async getOpenDisputes(agentId: string): Promise<number> {
    return this.client.get_open_disputes(agentId).simulate();
  }

  async isEligible(agentId: string): Promise<boolean> {
    return this.client.is_eligible(agentId).simulate();
  }
}
