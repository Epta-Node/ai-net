/**
 * Shared decoder for Soroban contract errors.
 *
 * Every TypeScript SDK wrapper routes contract calls through this module so
 * callers receive a typed {@link ContractError} with a stable numeric `code`
 * and human-readable `message` instead of matching raw strings such as
 * `Error(Contract, #5)`. Unknown numeric codes become an
 * {@link UnknownContractError}, which is still a typed `ContractError`.
 *
 * Issue #1166 — shared TypeScript error decoder for contract errors.
 */

/** Canonical contract identifiers used as keys in {@link CONTRACT_ERRORS}. */
export type ContractName =
  | 'agent_registry'
  | 'agent_bidding'
  | 'agent_marketplace'
  | 'agent_governance'
  | 'dispute'
  | 'dispute_resolution'
  | 'error_registry'
  | 'error_resolver'
  | 'oracle_manager'
  | 'payment_router'
  | 'price_oracle'
  | 'reputation'
  | 'staking'
  | 'task_store'
  | 'upgrade_manager'
  | 'upgradeable';

export interface ContractErrorDefinition {
  readonly code: number;
  readonly name: string;
  readonly message: string;
}

export type ContractErrorMap = Readonly<Record<number, ContractErrorDefinition>>;

function defineErrors(
  contract: ContractName,
  names: Readonly<Record<number, string>>,
): ContractErrorMap {
  const map: Record<number, ContractErrorDefinition> = {};
  for (const [rawCode, name] of Object.entries(names)) {
    const code = Number(rawCode);
    map[code] = {
      code,
      name,
      message: `${contract} contract error ${name} (code ${code})`,
    };
  }
  return Object.freeze(map);
}

/**
 * Every documented contract error enum, keyed by contract name and numeric
 * discriminant. Mirrors the `#[contracterror]` enums under
 * `smart-contracts/contracts/<name>/src/`.
 */
export const CONTRACT_ERRORS: Readonly<Record<ContractName, ContractErrorMap>> = Object.freeze({
  agent_registry: defineErrors('agent_registry', {
    1: 'NotFound',
    2: 'Unauthorized',
    3: 'AlreadyExists',
    4: 'ContractPaused',
    5: 'AgentFrozen',
    6: 'NotAdmin',
    7: 'AlreadyResolved',
    8: 'DuplicateInBatch',
    9: 'InvalidRecord',
    10: 'InsufficientBond',
    11: 'CooldownNotElapsed',
    12: 'ProposalNotFound',
    13: 'ProposalExpired',
    14: 'ProposalAlreadyExecuted',
    15: 'ProposalAlreadyCancelled',
    16: 'AlreadyApproved',
    17: 'InsufficientApprovals',
    18: 'TimelockNotElapsed',
    19: 'InvalidThreshold',
    20: 'InvalidSigner',
    21: 'StorageLimitReached',
    22: 'CapabilityLimitReached',
    23: 'SlaAlreadyExists',
    24: 'SlaNotFound',
    25: 'SlaViolation',
    26: 'InvalidSla',
    27: 'BridgeProofExpired',
    28: 'BridgeProofNotFound',
    29: 'BridgeProofMismatch',
    30: 'InvalidBridgeExpiry',
    31: 'InvalidAuditRange',
    32: 'InvalidRating',
    33: 'RateLimitExceeded',
    34: 'InvalidConfig',
    35: 'InvalidPrice',
    36: 'MultisigAlreadyConfigured',
    37: 'DisputePending',
    38: 'SwapUnavailable',
    39: 'AgentDeregistered',
    40: 'InvalidVersion',
    41: 'NoVersionsFound',
    42: 'VersionNotFound',
    43: 'UnauthorizedCaller',
  }),
  agent_bidding: defineErrors('agent_bidding', {
    1: 'NotFound',
    2: 'Unauthorized',
    3: 'AlreadyExists',
    4: 'NotInBiddingPhase',
    5: 'BiddingPeriodActive',
    6: 'BiddingPeriodEnded',
    7: 'InvalidCommitment',
    8: 'BidAlreadyExists',
    9: 'BidAlreadyRevealed',
    10: 'NotInRevealPhase',
    11: 'NotEnoughBids',
    12: 'InvalidReputation',
    13: 'InvalidPrice',
    14: 'InvalidBond',
    15: 'AlreadyAwarded',
    16: 'WinnerNotDetermined',
    17: 'EscrowAlreadyCreated',
    18: 'RevealPeriodEnded',
    19: 'RevealPeriodActive',
    20: 'AuctionFull',
    21: 'InvalidDuration',
    22: 'TermsTooLong',
    23: 'InvalidPriceRange',
    24: 'AuctionClosed',
    25: 'AuctionNotAbortable',
    26: 'ArithmeticOverflow',
    27: 'AlreadyInitialized',
    28: 'ContractPaused',
    29: 'WinnerCannotClaimRefund',
    30: 'RefundAlreadyClaimed',
    31: 'ClaimWindowExpired',
    32: 'AlreadyRefunded',
    33: 'AssetNotConfigured',
    34: 'AssetMismatch',
    35: 'InvalidAmount',
    36: 'EscrowAlreadySettled',
    37: 'MaxBiddersReached',
    38: 'InvalidAuditRange',
    39: 'AgentNotFound',
    40: 'AgentFrozen',
    41: 'AgentNotEligible',
    42: 'AgentDeregistered',
    43: 'InsufficientBond',
  }),
  agent_marketplace: defineErrors('agent_marketplace', {
    1: 'NotFound',
    2: 'Unauthorized',
    3: 'AlreadyExists',
    4: 'ContractPaused',
    5: 'InvalidPrice',
    6: 'InsufficientPayment',
    7: 'BookingNotFound',
    8: 'BookingAlreadyCompleted',
    9: 'BookingAlreadyCancelled',
    12: 'ServiceNotAvailable',
    13: 'AssetNotConfigured',
    14: 'AssetMismatch',
    15: 'InvalidAmount',
    16: 'TimelockNotElapsed',
    17: 'ActionNotQueued',
    18: 'AgentNotFound',
    19: 'AgentFrozen',
    20: 'AgentNotEligible',
    21: 'AgentDeregistered',
    22: 'InsufficientBond',
  }),
  agent_governance: defineErrors('agent_governance', {
    1: 'NotFound',
    2: 'Unauthorized',
    3: 'AlreadyInitialized',
    4: 'NotInitialized',
    5: 'AgentNotRegistered',
    6: 'AgentAlreadyRegistered',
    7: 'InvalidReputation',
    8: 'InvalidStake',
    9: 'ProposalNotActive',
    10: 'VotingPeriodEnded',
    11: 'VotingPeriodActive',
    12: 'AlreadyVoted',
    13: 'InvalidVotingPeriod',
    14: 'ZeroVotingPower',
    15: 'ProposalFinalized',
    16: 'EmptyMetadata',
    17: 'AgentNotFound',
    18: 'AgentFrozen',
    19: 'InsufficientBond',
    20: 'AgentDeregistered',
    21: 'AgentNotEligible',
    22: 'ContractPaused',
    23: 'InvalidTarget',
    24: 'CalldataTooLarge',
    25: 'PayloadHashMismatch',
    26: 'RegistryNotSet',
    27: 'NoSnapshotPower',
    28: 'ProposalNotFound',
    29: 'ProposalAlreadyExecuted',
    30: 'InsufficientApprovals',
  }),
  dispute: defineErrors('dispute', {
    1: 'AlreadyInitialized',
    2: 'NotInitialized',
    3: 'InvalidArbitrators',
    4: 'InvalidAmount',
    5: 'EscrowExists',
    6: 'NoEscrowFound',
    7: 'DisputeWindowClosed',
    8: 'DisputeAlreadyOpen',
    9: 'NotPayer',
    10: 'NoDisputeFound',
    11: 'NotArbitrator',
    12: 'AlreadyVoted',
    13: 'VotingClosed',
    14: 'DisputeResolved',
    15: 'DisputeStillOpen',
    16: 'EscrowDisputed',
    17: 'InvalidSlashAmount',
  }),
  dispute_resolution: defineErrors('dispute_resolution', {
    1: 'NotFound',
    2: 'Unauthorized',
    3: 'AlreadyExists',
    4: 'ContractPaused',
    5: 'DisputeAlreadyResolved',
    6: 'DisputeExpired',
    7: 'AlreadyVoted',
    8: 'NotEligibleVoter',
    9: 'InvalidPhase',
    10: 'NoVotersAvailable',
    11: 'InvalidReason',
    12: 'InvalidReputation',
    13: 'InvalidAmount',
    14: 'InvalidVoterPool',
    15: 'EvidenceLimitReached',
    16: 'AppealExpired',
    17: 'AppealAlreadyFiled',
    18: 'VotingStillOpen',
    19: 'NotResolved',
  }),
  error_registry: defineErrors('error_registry', {
    1: 'AlreadyExists',
    2: 'InvalidTtl',
    3: 'TtlOverflow',
    4: 'ContractPaused',
    5: 'AlreadyInitialized',
    6: 'NotInitialized',
    7: 'Unauthorized',
    8: 'UpgradeFailed',
    9: 'RollbackNotAvailable',
    10: 'MaxCapacityReached',
  }),
  error_resolver: defineErrors('error_resolver', {
    1: 'AlreadyInitialized',
    2: 'NotInitialized',
    3: 'Unauthorized',
    4: 'QuorumNotMet',
    5: 'TimelockNotExpired',
    6: 'AlreadyApproved',
    7: 'OpNotFound',
    8: 'SignerNotFound',
    9: 'MaxCallersReached',
    10: 'InvalidAuditRange',
  }),
  oracle_manager: defineErrors('oracle_manager', {
    1: 'NotInitialized',
    2: 'Unauthorized',
    3: 'AlreadyInitialized',
    4: 'NoPriceAvailable',
    5: 'PriceStale',
    6: 'InvalidFallbackPrice',
    7: 'OracleCallFailed',
    8: 'ContractPaused',
    9: 'OracleNotInitialized',
    10: 'OraclePaused',
    11: 'FeedNotFound',
    12: 'OracleNotAuthorized',
    13: 'OracleAlreadyRegistered',
    14: 'OracleNotRegistered',
    15: 'TooManyOracles',
    16: 'InvalidPrice',
  }),
  payment_router: defineErrors('payment_router', {
    1: 'AlreadyExists',
    2: 'NotFound',
    3: 'Unauthorized',
    4: 'Expired',
    5: 'NotExpired',
    6: 'InsufficientAmount',
    7: 'AlreadyPaid',
  }),
  price_oracle: defineErrors('price_oracle', {
    1: 'NotInitialized',
    2: 'Unauthorized',
    3: 'AlreadyInitialized',
    4: 'FeedNotFound',
    5: 'PriceStale',
    6: 'InvalidPrice',
    7: 'InvalidTimestamp',
    8: 'ContractPaused',
    9: 'InvalidMaxPriceAge',
  }),
  reputation: defineErrors('reputation', {
    1: 'AlreadyInitialized',
    2: 'NotInitialized',
    3: 'Unauthorized',
    4: 'InvalidQualityScore',
    5: 'InvalidAgentId',
    6: 'AlreadyRecorded',
    7: 'InvalidLimit',
  }),
  staking: defineErrors('staking', {
    1: 'AlreadyInitialized',
    2: 'NotInitialized',
    3: 'Unauthorized',
    4: 'InvalidAmount',
    5: 'InsufficientStake',
    6: 'NotFound',
    7: 'UnstakeNoticePeriod',
    8: 'AgentHasOpenDispute',
    9: 'UnstakePending',
    10: 'NothingStaked',
    11: 'DisputeContractNotSet',
    12: 'NoOpenDispute',
  }),
  task_store: defineErrors('task_store', {
    1: 'NotFound',
    2: 'AlreadyExists',
    3: 'NoAssignedAgents',
    4: 'DuplicateAgent',
    5: 'InvalidDag',
    6: 'InvalidTtl',
    7: 'NotAssignedAgent',
    8: 'InvalidStatusTransition',
    9: 'Expired',
    10: 'AlreadyInitialized',
    11: 'NotInitialized',
    12: 'Unauthorized',
    13: 'UpgradeFailed',
    14: 'ContractPaused',
    15: 'MissingPricePair',
    16: 'OraclePriceUnavailable',
    17: 'BatchTooLarge',
    18: 'InvalidBudget',
    19: 'NotAuthorizedUpdater',
    20: 'ReentrancyDetected',
  }),
  upgrade_manager: defineErrors('upgrade_manager', {
    1: 'Unauthorized',
    2: 'InvalidVersion',
    3: 'NoProposal',
    4: 'ProposalNotValidated',
    5: 'PreUpgradeValidationFailed',
    6: 'MigrationFailed',
    7: 'PostUpgradeValidationFailed',
    8: 'RollbackDeadlineExpired',
    9: 'NoRollbackAvailable',
    10: 'ContractNotUpgradeable',
    11: 'InsufficientGasBudget',
    12: 'DowngradeNotAllowed',
    13: 'ContractPaused',
    14: 'MalformedVersion',
    15: 'SwapUnavailable',
    16: 'AlreadyApproved',
    17: 'InsufficientApprovals',
    18: 'TimelockNotElapsed',
    19: 'ProposalExpired',
    20: 'ProposalAlreadyExecuted',
    21: 'InvalidMultisigConfig',
  }),
  upgradeable: defineErrors('upgradeable', {
    1: 'NotUpgradeable',
    2: 'Unauthorized',
    3: 'IncompatibleVersion',
    4: 'MigrationValidationFailed',
    5: 'NoUpgradeManager',
    6: 'PreUpgradeHookFailed',
    7: 'PostUpgradeHookFailed',
    8: 'MigrationPlanFailed',
    9: 'SwapUnavailable',
  }),
});

/** Base typed error for a contract failure with a known numeric code. */
export class ContractError extends Error {
  readonly contract: ContractName;
  readonly code: number;
  readonly errorName: string | null;

  constructor(contract: ContractName, code: number, errorName: string | null, message?: string) {
    super(
      message ??
        (errorName !== null
          ? `${contract} contract error ${errorName} (code ${code})`
          : `${contract} contract error (code ${code})`),
    );
    this.name = 'ContractError';
    this.contract = contract;
    this.code = code;
    this.errorName = errorName;
    // Restore prototype chain for transpiled targets.
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /** False for {@link UnknownContractError} fallbacks. */
  get known(): boolean {
    return this.errorName !== null;
  }
}

/**
 * Typed fallback returned when the contract emitted a numeric error code that
 * is not in the documented enum for that contract.
 */
export class UnknownContractError extends ContractError {
  readonly rawMessage: string | undefined;

  constructor(contract: ContractName, code: number, rawMessage?: string) {
    super(
      contract,
      code,
      null,
      rawMessage ??
        `Unknown ${contract} contract error #${code} (no documented error has this code)`,
    );
    this.name = 'UnknownContractError';
    this.rawMessage = rawMessage;
  }
}

/** Extract a numeric Soroban contract error code from a thrown value. */
export function extractContractErrorCode(error: unknown): number | null {
  return extractCode(error, new Set());
}

function parseCodeFromText(text: string): number | null {
  const patterns = [
    /Error\(\s*Contract\s*,\s*#?(\d+)\s*\)/i,
    /Contract\s+error\s*\(?\s*#?(\d+)\s*\)?/i,
    /InvokeError::Contract\(\s*(\d+)\s*\)/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return Number(match[1]);
  }
  return null;
}

function extractCode(value: unknown, seen: Set<unknown>): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string') return parseCodeFromText(value);
  if (typeof value !== 'object') return null;
  if (seen.has(value)) return null;
  seen.add(value);

  const record = value as Record<string, unknown>;

  if (typeof record.message === 'string') {
    const code = parseCodeFromText(record.message);
    if (code !== null) return code;
  }
  if (typeof record.code === 'number' && Number.isInteger(record.code) && record.code >= 0) {
    return record.code;
  }
  if (typeof record.code === 'string' && /^\d+$/.test(record.code)) {
    return Number(record.code);
  }
  if (record.cause !== undefined) {
    const code = extractCode(record.cause, seen);
    if (code !== null) return code;
  }
  if (record.error !== undefined) {
    const code = extractCode(record.error, seen);
    if (code !== null) return code;
  }
  if (typeof record.toString === 'function') {
    const text = String(value);
    if (text !== '[object Object]') {
      const code = parseCodeFromText(text);
      if (code !== null) return code;
    }
  }
  return null;
}

/**
 * Decode any contract failure (an `Error`, SDK error object, raw code, or raw
 * message) into a typed {@link ContractError}. Unknown numeric codes become an
 * {@link UnknownContractError}; this function never throws a raw string.
 */
export function decodeContractError(contract: ContractName, error: unknown): ContractError {
  if (error instanceof ContractError) return error;

  const code = extractContractErrorCode(error);
  if (code === null) {
    const detail = error instanceof Error ? error.message : String(error);
    const fallback = new UnknownContractError(contract, 0, `Unrecognized ${contract} error: ${detail}`);
    return fallback;
  }

  const definition = CONTRACT_ERRORS[contract][code];
  if (definition) {
    return new ContractError(contract, definition.code, definition.name, definition.message);
  }
  return new UnknownContractError(contract, code);
}

/**
 * Run a contract call and translate Soroban contract errors into typed
 * {@link ContractError} instances. Non-contract errors (network failures,
 * validation errors, etc.) are rethrown unchanged.
 */
export async function decodeContractCall<T>(
  contract: ContractName,
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ContractError) throw error;
    if (extractContractErrorCode(error) === null) throw error;
    throw decodeContractError(contract, error);
  }
}
