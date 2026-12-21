#![no_std]

//! # Agent Registry Contract
//!
//! On-chain registry for AI agents with **batch-optimized** registration and
//! error-resolution paths to amortize base transaction fees.
//!
//! ## Gas model (approximate CPU instructions / CU)
//!
//! | Operation            | count=1   | count=10 (batched) | vs 10 separate txs |
//! |----------------------|-----------|--------------------|--------------------|
//! | `register_agent(s)`  | ~82,000   | ~464,500           | 820,000            |
//! | `resolve_error(s)`   | ~42,000   | ~240,000           | 420,000            |
//!
//! Shared per-transaction overhead (~40k CU) is paid once in a batch.
//! Marginal cost per extra item is lower than a full single-item invocation.
//! See `docs/gas_costs.md` for the full table and `estimate_gas` for budgeting.
//!
//! ## Batch semantics
//!
//! `register_agents` and `resolve_errors` validate the entire batch before
//! writing storage. If any item fails validation, no writes are committed.
//!
//! ## Important authorization rule
//!
//! When implementing batch operations that require authorization, do not call
//! `require_auth()` multiple times for the same address in one transaction.
//! Unique owners are collected and authorized exactly once.

pub mod audit;
pub mod bond;
pub mod bridge;
mod errors;
mod events;
pub mod gas;
pub mod shared_exit_codes;
mod types;
mod upgrade;

pub use errors::Error;
pub use types::*;

#[cfg(test)]
mod upgrade_tests;

pub use shared_exit_codes::CommonExitCode;
pub use upgrade::*;

use events::{
    AdminChangedEvent, AgentDeregisteredEvent, AgentFrozen, AgentRegisteredEvent, AgentResumed,
    AnalyticsRecordedEvent, ErrorReportedEvent, ErrorResolvedEvent, ErrorTtlSetEvent,
    ErrorsCleanedEvent, GasConfigSetEvent, GasConfigUpdatedEvent, LeaderboardUpdatedEvent,
    MinBondSetEvent, MultisigConfigSetEvent, MultisigConfigUpdatedEvent, OperationApproved,
    OperationCancelled, OperationExecuted, OperationProposed, RegistryInitializedEvent,
    ReputationDecayed, ReputationUpdated, SlaBonusAwardedEvent, SlaSetEvent,
    SlaViolationDetectedEvent, StorageConfigSetEvent,
};
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, BytesN, Env, Map, String, Symbol,
    TryFromVal, Val, Vec,
};

/// Default timelock delay in seconds (24 hours = 86,400 seconds).
pub const DEFAULT_TIMELOCK_DELAY: u64 = 86_400;
/// Default proposal validity period in seconds (7 days = 604,800 seconds).
pub const DEFAULT_PROPOSAL_EXPIRY: u64 = 604_800;

#[allow(dead_code)]
const MAX_AGENT_ID: u32 = 64;
const MAX_METADATA_ENTRIES: u32 = 5;
#[allow(dead_code)]
const MAX_METADATA_VALUE_SIZE: u32 = 64;
#[allow(dead_code)]
const MAX_TOTAL_AGENT_STORAGE: u32 = 4096;

// ─── Gas budget constants ────────────────────────────────────────────────────

pub use gas::{
    GAS_CLEANUP_ERROR, GAS_CLEANUP_ERROR_MARGINAL, GAS_DEREGISTER_WITH_BOND, GAS_REGISTER_AGENT,
    GAS_REGISTER_AGENT_MARGINAL, GAS_RESOLVE_ERROR, GAS_RESOLVE_ERROR_MARGINAL, GAS_SLASH_BOND,
    GAS_TX_OVERHEAD,
};

/// Default minimum bond required to register an agent, in stroops.
/// 10 XLM = 100_000_000 stroops.  Admin can override via `set_min_bond`.
pub const DEFAULT_MIN_BOND_STROOPS: i128 = 100_000_000;
/// Cooldown period in ledgers before a deregistered agent's bond is returned.
/// At ~5s per ledger: 17_280 ledgers ≈ 24 hours.
pub const BOND_COOLDOWN_LEDGERS: u32 = 17_280;

/// Default TTL threshold (ledgers remaining) below which we extend.
pub const TTL_THRESHOLD: u32 = 50_000;
/// Target TTL after extension (14 days at 5s ledgers: 241_920).
pub const TTL_EXTEND_TO: u32 = 241_920;

/// Default error entry retention, in ledger sequences (7 days at 5s/ledger: 120_960).
/// Overridable via `set_error_ttl`.
pub const DEFAULT_ERROR_TTL: u64 = 120_960;

/// Default analytics snapshot retention (30 days).
pub const ANALYTICS_SNAPSHOT_RETENTION: u32 = 30;

/// SLA penalty bond slash percentage (10% of bond).
pub const SLA_PENALTY_PERCENT: i128 = 10;

/// SLA bonus reputation boost (5 points).
pub const SLA_BONUS_REPUTATION_BOOST: u32 = 5;

/// Default page size for cursor-based agent pagination (issue #339).
pub const DEFAULT_PAGE_SIZE: u32 = 20;
/// Maximum upper bound on page size to guarantee execution within one ledger footprint budget.
pub const MAX_PAGE_SIZE: u32 = 25;

/// Billing period applied when `create_subscription` is called with `0` (30 days).
pub const DEFAULT_SUBSCRIPTION_PERIOD_SECS: u64 = 2_592_000;
/// Minimum accepted subscription billing period (1 hour).
pub const MIN_SUBSCRIPTION_PERIOD_SECS: u64 = 3_600;

// ─── On-chain reputation constants (issue #244) ──────────────────────────────

/// Fixed-point scale for reputation scores: 1_000_000 == 100%.
/// Scores are stored as `u64` integers; all math uses `u128` intermediates.
pub const REPUTATION_SCALE: u64 = 1_000_000;
/// Maximum accepted component input (percent scale).
pub const MAX_REPUTATION_INPUT: u32 = 100;
/// Default decay: 5% per weekly epoch.
pub const DEFAULT_DECAY_PCT: u32 = 5;
/// Default epoch length: 7 days = 604_800 seconds.
pub const DEFAULT_EPOCH_SECS: u64 = 604_800;
/// Loop guard: lazy decay applies at most this many epochs per read.
/// Beyond it the score is set to 0 to bound CPU instructions.
pub const MAX_DECAY_EPOCHS: u64 = 100;
/// Reputation component weights (sum to 100):
/// 40% success rate + 30% quality + 20% uptime + 10% price fairness.
pub const REPUTATION_W_SUCCESS: u32 = 40;
pub const REPUTATION_W_QUALITY: u32 = 30;
pub const REPUTATION_W_UPTIME: u32 = 20;
pub const REPUTATION_W_PRICE: u32 = 10;

// ─── Types ───────────────────────────────────────────────────────────────────

/// Input / stored agent record.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentRecord {
    pub id: Symbol,
    pub capability: Symbol,
    pub price_stroops: i128,
    pub endpoint: String,
    pub owner: Address,
    pub metadata: Map<Symbol, Val>,
    /// XLM bond locked at registration time, in stroops.
    /// Must be ≥ the contract's `min_bond` setting (default: 100_000_000 = 10 XLM).
    pub bond_amount: i128,
}

/// Paginated response for agent listing (issue #339).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentPage {
    /// List of agents on the current page.
    pub agents: Vec<AgentRecord>,
    /// Cursor to fetch the next page, or `None` if this is the last page.
    pub next_cursor: Option<u32>,
    /// Total active agents currently in the registry.
    pub total_count: u32,
}

/// Aggregate view of an agent's standing, including its error count as
/// tracked by error-resolver. `error_count` is 0 whenever error-resolver
/// isn't configured or the cross-contract call fails, rather than causing
/// this query to fail: health information degrades gracefully.
#[contracttype]
#[derive(Clone)]
pub struct AgentHealth {
    pub agent_id: Symbol,
    pub exists: bool,
    pub frozen: bool,
    pub error_count: u32,
}

/// Alias used by the batch API (`register_agents(agents: Vec<AgentParams>)`).
pub type AgentParams = AgentRecord;

/// Stored alongside a `DataKey::BondCooldown` entry so the second
/// `deregister_agent` call can return the bond without needing the (already
/// removed) `AgentRecord`.
#[contracttype]
#[derive(Clone)]
pub struct CooldownRecord {
    /// Ledger sequence number at which the cooldown expires (inclusive).
    pub expiry_ledger: u32,
    /// Owner to receive the bond.
    pub owner: Address,
    /// Bond amount to return, in stroops.
    pub bond_amount: i128,
}

/// How an on-chain error was closed.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Resolution {
    Fixed = 0,
    Ignored = 1,
    Escalated = 2,
}

/// Persistent error entry.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ErrorEntry {
    pub id: BytesN<32>,
    pub reporter: Address,
    pub message: String,
    pub resolved: bool,
    pub resolution: Resolution,
    /// Ledger sequence at which this entry was created.
    pub created_at: u64,
    /// Ledger sequence at/after which this entry is eligible for cleanup.
    pub expires_at: u64,
}

/// Empirical gas budget parameters.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GasConfig {
    pub tx_overhead: u64,
    pub register_agent: u64,
    pub register_agent_marginal: u64,
    pub resolve_error: u64,
    pub resolve_error_marginal: u64,
    pub slash_bond: u64,
    pub deregister_with_bond: u64,
    pub cleanup_error: u64,
    pub cleanup_error_marginal: u64,
}

impl GasConfig {
    pub fn default_config() -> Self {
        Self {
            tx_overhead: GAS_TX_OVERHEAD,
            register_agent: GAS_REGISTER_AGENT,
            register_agent_marginal: GAS_REGISTER_AGENT_MARGINAL,
            resolve_error: GAS_RESOLVE_ERROR,
            resolve_error_marginal: GAS_RESOLVE_ERROR_MARGINAL,
            slash_bond: GAS_SLASH_BOND,
            deregister_with_bond: GAS_DEREGISTER_WITH_BOND,
            cleanup_error: GAS_CLEANUP_ERROR,
            cleanup_error_marginal: GAS_CLEANUP_ERROR_MARGINAL,
        }
    }
}

/// Configurable storage limits per contract instance.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StorageConfig {
    pub max_agents: u32,         // Global limit (0 = unlimited)
    pub max_per_capability: u32, // Per-capability limit (0 = unlimited)
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Paused,
    Agent(Symbol),
    CapabilityIndex(Symbol),
    FrozenAgent(Symbol),
    ErrorRecord(BytesN<32>),
    GasConfig,
    /// Configurable TTL (in ledger sequences) applied to new error entries.
    ErrorTTL,
    /// Minimum bond required for registration, in stroops (instance storage).
    MinBond,
    /// Ledger number at which the cooldown expires for a deregistering agent.
    /// Key present ⟺ the agent is in the cooldown window.
    BondCooldown(Symbol),
    /// Lifecycle state and balance for an agent's bond.
    Bond(Symbol),
    /// Marks an identity whose bond fell below the registration minimum after slashing.
    SlashedBond(Symbol),
    /// Bond value available for protocol rewards.
    BondRewardPool,
    /// Contract authorized to slash bonds after a verified dispute ruling.
    DisputeResolver,
    /// Trusted cross-contract callers allowlist (contract address -> true).
    TrustedCaller(Address),
    /// Ledger sequence of an agent's most recent heartbeat (#1153).
    Heartbeat(Symbol),
    /// Agent bond is reserved while its single active dispute is unresolved.
    DisputeBondLock(Symbol),
    MultisigConfig,
    Proposal(u64),
    ProposalIdSequence,
    StorageConfig,
    TotalAgents,
    DiscoveryCache(DiscoveryQuery),
    DiscoveryStats,
    // Analytics and SLA combined
    AgentMetrics(Symbol),
    AnalyticsSnapshot(Symbol, u64),
    // SLA keys
    SlaViolation(Symbol, u64),
    SlaViolationCount(Symbol),
    // Pagination keys (issue #339)
    AgentByIndex(u32),
    RegistrationSequence,
    // Cross-chain bridging keys (issue #259)
    /// Bridge proof for an agent on one target chain.
    BridgeProof(Symbol, TargetChain),
    // Security audit trail keys (issue #261)
    /// One audit entry, keyed by sequence number.
    AuditEntry(u64),
    /// Next audit sequence number to allocate.
    AuditSequence,
    /// Thresholds for logging and anomaly detection.
    AuditConfig,
    /// Rolling operation counter for one caller.
    CallerActivity(Address),
    // Reputation keys (issue #244)
    /// Coordinator worker authorized to post reputation updates (admin fallback).
    Coordinator,
    AuthorizedCallers,
    TaskOutcome(Symbol),
    /// Stored reputation record for one agent.
    Reputation(Symbol),
    /// Tunable decay schedule (instance storage).
    ReputationConfig,
    // Agent capability versioning keys (issue #243)
    /// One versioned record keyed by (agent_id, major, minor, patch).
    AgentVersionRecord(Symbol, u32, u32, u32),
    /// Ordered list of version tuples for an agent, stored as Vec<(u32,u32,u32)>.
    AgentVersionIndex(Symbol),
}

/// Per-item result for batch registration.
///
/// The error is represented as a raw `u32` contract error code because
/// contract error types cannot be nested directly inside another
/// `#[contracttype]` enum.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum BatchResult {
    Ok(Symbol),
    Err(u32),
}

/// Per-item result for batch error resolution.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum VoidBatchResult {
    Ok,
    Err(u32),
}

#[contract]
pub struct AgentRegistryContract;

// ─── Helpers ─────────────────────────────────────────────────────────────────

fn gas_config(env: &Env) -> GasConfig {
    env.storage()
        .instance()
        .get(&DataKey::GasConfig)
        .unwrap_or_else(GasConfig::default_config)
}

fn error_ttl(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&DataKey::ErrorTTL)
        .unwrap_or(DEFAULT_ERROR_TTL)
}

fn get_storage_config_internal(env: &Env) -> StorageConfig {
    env.storage()
        .instance()
        .get(&DataKey::StorageConfig)
        .unwrap_or(StorageConfig {
            max_agents: 0,
            max_per_capability: 0,
        })
}

fn get_total_agents(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&DataKey::TotalAgents)
        .unwrap_or(0)
}

fn get_registration_sequence(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&DataKey::RegistrationSequence)
        .unwrap_or(0)
}

fn get_capability_index(env: &Env, capability: &Symbol) -> Vec<Symbol> {
    let cap_key = DataKey::CapabilityIndex(capability.clone());
    env.storage()
        .persistent()
        .get(&cap_key)
        .unwrap_or_else(|| Vec::new(env))
}

fn extend_ttl_for_existing_key(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn extend_ttl_batch_existing(env: &Env, keys: &Vec<DataKey>) {
    for key in keys.iter() {
        extend_ttl_for_existing_key(env, &key);
    }
}

/// Append an agent ID to the capability index.
#[allow(dead_code)]
fn append_capability_index(env: &Env, capability: &Symbol, agent_id: &Symbol) {
    let cap_key = DataKey::CapabilityIndex(capability.clone());

    let mut ids: Vec<Symbol> = env
        .storage()
        .persistent()
        .get(&cap_key)
        .unwrap_or_else(|| Vec::new(env));

    ids.push_back(agent_id.clone());

    env.storage().persistent().set(&cap_key, &ids);
    extend_ttl_for_existing_key(env, &cap_key);
}

/// Returns true if an agent ID has already appeared in the batch.
fn is_duplicate_in_batch(agents: &Vec<AgentRecord>, index: u32, id: &Symbol) -> bool {
    let mut seen = 0u32;

    for i in 0..=index {
        if let Some(agent) = agents.get(i) {
            if agent.id == *id {
                seen += 1;

                if seen > 1 {
                    return true;
                }
            }
        }
    }

    false
}

/// Returns true if an error ID has already appeared in the batch.
fn is_duplicate_error_id(ids: &Vec<BytesN<32>>, index: u32, id: &BytesN<32>) -> bool {
    let mut seen = 0u32;

    for i in 0..=index {
        if let Some(other) = ids.get(i) {
            if other == *id {
                seen += 1;

                if seen > 1 {
                    return true;
                }
            }
        }
    }

    false
}

/// Ensure the contract isn't paused.
fn require_not_paused(env: &Env) -> Result<(), Error> {
    let paused: bool = env
        .storage()
        .instance()
        .get(&DataKey::Paused)
        .unwrap_or(false);

    if paused {
        return Err(Error::ContractPaused);
    }

    Ok(())
}

fn is_admin(env: &Env, addr: &Address) -> bool {
    if let Some(single_admin) = env.storage().instance().get::<_, Address>(&DataKey::Admin) {
        if &single_admin == addr {
            return true;
        }
    }
    if let Some(config) = env
        .storage()
        .instance()
        .get::<_, MultisigConfig>(&DataKey::MultisigConfig)
    {
        return config.admins.contains(addr);
    }
    false
}

fn require_admin(env: &Env) -> Result<Address, Error> {
    let admin: Address = env
        .storage()
        .instance()
        .get(&DataKey::Admin)
        .ok_or(Error::NotAdmin)?;

    admin.require_auth();

    Ok(admin)
}

fn require_dispute_resolver(env: &Env, caller: &Address) -> Result<(), Error> {
    caller.require_auth();
    let resolver: Address = env
        .storage()
        .instance()
        .get(&DataKey::DisputeResolver)
        .ok_or(Error::UnauthorizedCaller)?;
    if caller != &resolver {
        return Err(Error::UnauthorizedCaller);
    }
    require_trusted_contract(env, caller)?;
    Ok(())
}

fn require_trusted_contract(env: &Env, caller: &Address) -> Result<(), Error> {
    let trusted: bool = env
        .storage()
        .instance()
        .get(&DataKey::TrustedCaller(caller.clone()))
        .unwrap_or(false);
    if !trusted {
        return Err(Error::UnauthorizedCaller);
    }
    Ok(())
}

fn internal_slash_bond(
    env: &Env,
    agent_id: Symbol,
    penalty_stroops: i128,
    reason: String,
) -> Result<i128, Error> {
    if penalty_stroops < 0 {
        return Err(Error::InvalidConfig);
    }
    let agent_key = DataKey::Agent(agent_id.clone());
    let mut record: AgentRecord = env
        .storage()
        .persistent()
        .get(&agent_key)
        .ok_or(Error::NotFound)?;
    let bond_key = DataKey::Bond(agent_id.clone());
    let mut bond_record = env
        .storage()
        .persistent()
        .get::<_, bond::BondRecord>(&bond_key);
    if bond_record
        .as_ref()
        .is_some_and(|bond| bond.status == bond::BondStatus::Cooldown)
    {
        return Err(Error::CooldownNotElapsed);
    }

    let remaining = if penalty_stroops >= record.bond_amount {
        0_i128
    } else {
        record.bond_amount - penalty_stroops
    };
    let actual_penalty = record.bond_amount - remaining;

    record.bond_amount = remaining;
    env.storage().persistent().set(&agent_key, &record);
    extend_ttl_for_existing_key(env, &agent_key);

    if let Some(ref mut bond_record) = bond_record {
        bond_record.amount_stroops = remaining;
        bond_record.status = if remaining == 0 {
            bond::BondStatus::Slashed
        } else {
            bond::BondStatus::Active
        };
        env.storage().persistent().set(&bond_key, bond_record);
        extend_ttl_for_existing_key(env, &bond_key);
    }
    if actual_penalty > 0 && remaining < min_bond(env) {
        let slashed_key = DataKey::SlashedBond(agent_id.clone());
        env.storage().persistent().set(&slashed_key, &true);
        extend_ttl_for_existing_key(env, &slashed_key);
    }
    let reward_pool = bond::reward_pool(env)
        .checked_add(actual_penalty)
        .ok_or(Error::InvalidConfig)?;
    env.storage()
        .instance()
        .set(&DataKey::BondRewardPool, &reward_pool);

    env.events().publish(
        (symbol_short!("registry"), symbol_short!("bond_slsh")),
        events::BondSlashed {
            agent_id,
            penalty_stroops: actual_penalty,
            remaining_stroops: remaining,
            reason,
        },
    );
    Ok(actual_penalty)
}

fn require_not_frozen(env: &Env, agent_id: &Symbol) -> Result<(), Error> {
    let frozen: bool = env
        .storage()
        .persistent()
        .get(&DataKey::FrozenAgent(agent_id.clone()))
        .unwrap_or(false);

    if frozen {
        return Err(Error::AgentFrozen);
    }

    Ok(())
}

fn validate_registration_bond(env: &Env, record: &AgentRecord) -> Result<(), Error> {
    let required = min_bond(env);
    if record.bond_amount < required {
        return Err(Error::InsufficientBond);
    }

    let slashed_key = DataKey::SlashedBond(record.id.clone());
    if env.storage().persistent().has(&slashed_key) {
        extend_ttl_for_existing_key(env, &slashed_key);
        let restored = bond::load(env, &record.id)?;
        if restored.status != bond::BondStatus::Active
            || restored.amount_stroops < required
            || restored.owner != record.owner
            || record.bond_amount < restored.amount_stroops
        {
            return Err(Error::InsufficientBond);
        }
    }
    Ok(())
}

/// Validate an agent record.
fn validate_record(_env: &Env, record: &AgentRecord) -> Result<(), Error> {
    // Critical validation:
    // Prices must always be strictly positive.
    if record.price_stroops <= 0 {
        return Err(Error::InvalidPrice);
    }

    if record.metadata.len() > MAX_METADATA_ENTRIES {
        return Err(Error::InvalidRecord);
    }

    Ok(())
}

// ─── Contract implementation ─────────────────────────────────────────────────
/// Read the current minimum bond from instance storage, falling back to the
/// compile-time default (10 XLM = 100_000_000 stroops).
fn min_bond(env: &Env) -> i128 {
    env.storage()
        .instance()
        .get(&DataKey::MinBond)
        .unwrap_or(DEFAULT_MIN_BOND_STROOPS)
}

// ─── On-chain reputation helpers (issue #244) ────────────────────────────────

/// Read the decay schedule, falling back to 5% per weekly epoch.
fn reputation_config(env: &Env) -> ReputationConfig {
    env.storage()
        .instance()
        .get(&DataKey::ReputationConfig)
        .unwrap_or(ReputationConfig {
            decay_pct: DEFAULT_DECAY_PCT,
            epoch_secs: DEFAULT_EPOCH_SECS,
        })
}

/// Authorize a reputation writer: the configured coordinator when set, with
/// the admin (single or multisig) always accepted as a fallback.
/// `require_auth` is invoked exactly once for the caller.
fn require_coordinator_or_admin(env: &Env, caller: &Address) -> Result<(), Error> {
    caller.require_auth();
    if let Some(coordinator) = env
        .storage()
        .instance()
        .get::<_, Address>(&DataKey::Coordinator)
    {
        if &coordinator == caller {
            return Ok(());
        }
    }
    if is_admin(env, caller) {
        return Ok(());
    }
    Err(Error::Unauthorized)
}

/// Clamp one component score to the [0, 100] percent scale.
fn clamp_reputation_input(value: u32) -> u32 {
    value.min(MAX_REPUTATION_INPUT)
}

/// Weighted score in fixed-point (`REPUTATION_SCALE` == 100%):
/// 40% success + 30% quality + 20% uptime + 10% price fairness.
/// `u128` intermediates eliminate overflow; the result saturates to `u64`.
fn reputation_score_fp(input: &ReputationInput) -> u64 {
    let weighted: u128 = REPUTATION_W_SUCCESS as u128
        * clamp_reputation_input(input.success_rate) as u128
        + REPUTATION_W_QUALITY as u128 * clamp_reputation_input(input.quality) as u128
        + REPUTATION_W_UPTIME as u128 * clamp_reputation_input(input.uptime) as u128
        + REPUTATION_W_PRICE as u128 * clamp_reputation_input(input.price_fairness) as u128;
    // `weighted` is 0..=10_000 (percent × 100); scale to fixed-point.
    // The divisor is a nonzero constant; `checked_div` keeps the
    // zero-division-safe pattern explicit.
    let scaled = weighted
        .saturating_mul(REPUTATION_SCALE as u128)
        .checked_div(10_000)
        .unwrap_or(0);
    scaled.min(u64::MAX as u128) as u64
}

/// Apply lazy decay for whole elapsed epochs.
/// Returns `(score, last_updated, epochs)`.
///
/// - `last_updated` advances strictly by `epochs * epoch_secs` so the
///   remainder towards the next epoch is preserved (no drift).
/// - At most `MAX_DECAY_EPOCHS` loop iterations run; beyond that the score
///   is set to 0 to bound CPU instructions on long-dormant agents.
fn apply_reputation_decay(
    score: u64,
    last_updated: u64,
    now: u64,
    config: &ReputationConfig,
) -> (u64, u64, u64) {
    if config.epoch_secs == 0 {
        return (score, last_updated, 0);
    }
    let epochs = now.saturating_sub(last_updated) / config.epoch_secs;
    if epochs == 0 {
        return (score, last_updated, 0);
    }
    let advanced = last_updated.saturating_add(epochs.saturating_mul(config.epoch_secs));
    if epochs > MAX_DECAY_EPOCHS {
        return (0, advanced, epochs);
    }
    let keep = 100u128.saturating_sub(config.decay_pct.min(100) as u128);
    let mut current = score as u128;
    let mut remaining = epochs;
    while remaining > 0 {
        current = current.saturating_mul(keep).checked_div(100).unwrap_or(0);
        if current == 0 {
            break;
        }
        remaining -= 1;
    }
    (current.min(u64::MAX as u128) as u64, advanced, epochs)
}

#[contractimpl]
impl AgentRegistryContract {
    // ── Initialization / administration ──────────────────────────────────────

    pub fn initialize(env: Env, admin: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyExists);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(
            &DataKey::Agent(Symbol::new(&env, "version")),
            &String::from_str(&env, "1.0.0"),
        );
        env.storage().instance().set(&DataKey::Paused, &false);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);

        // Emit (registry, init) so indexers know exactly when the
        // contract became active and who the genesis admin is.
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("init")),
            RegistryInitializedEvent {
                admin: admin.clone(),
            },
        );

        Ok(())
    }

    pub fn set_admin(env: Env, new_admin: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::MultisigConfig) {
            return Err(Error::MultisigAlreadyConfigured);
        }
        let old_admin = require_admin(&env)?;
        env.storage().instance().set(&DataKey::Admin, &new_admin);

        // Emit (registry, admin_changed) with both old and new admin addresses
        // to provide a complete audit trail for on-chain governance changes.
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("adm_chngd")),
            AdminChangedEvent {
                old_admin: old_admin.clone(),
                new_admin,
            },
        );

        audit::record(&env, &old_admin, symbol_short!("setadmin"), None, 0);
        Ok(())
    }

    pub fn get_admin(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::Admin)
    }

    // ─── Multi-Signature Admin Operations ──────────────────────────────────────

    pub fn set_multisig_config(
        env: Env,
        caller: Address,
        admins: Vec<Address>,
        threshold: u32,
        timelock_delay: u64,
    ) -> Result<(), Error> {
        caller.require_auth();
        if !is_admin(&env, &caller) {
            return Err(Error::NotAdmin);
        }
        if threshold == 0 || threshold > admins.len() {
            return Err(Error::InvalidThreshold);
        }
        let config = MultisigConfig {
            admins,
            threshold,
            timelock_delay,
        };
        env.storage()
            .instance()
            .set(&DataKey::MultisigConfig, &config);

        // Emit (registry, msig_set) after the write so indexers can track
        // multi-sig rotations without polling instance storage.
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("msig_set")),
            MultisigConfigSetEvent {
                admins: config.admins,
                threshold: config.threshold,
                timelock_delay: config.timelock_delay,
            },
        );
        Ok(())
    }

    pub fn clear_multisig_config(env: Env, caller: Address) -> Result<(), Error> {
        caller.require_auth();
        if !is_admin(&env, &caller) {
            return Err(Error::NotAdmin);
        }
        env.storage().instance().remove(&DataKey::MultisigConfig);
        Ok(())
    }

    pub fn get_multisig_config(env: Env) -> Option<MultisigConfig> {
        env.storage().instance().get(&DataKey::MultisigConfig)
    }

    pub fn propose_operation(
        env: Env,
        proposer: Address,
        action: AdminAction,
        expiry_seconds: Option<u64>,
    ) -> Result<u64, Error> {
        proposer.require_auth();
        if !is_admin(&env, &proposer) {
            return Err(Error::InvalidSigner);
        }

        let config = env
            .storage()
            .instance()
            .get::<_, MultisigConfig>(&DataKey::MultisigConfig)
            .unwrap_or_else(|| {
                let mut default_admins = Vec::new(&env);
                default_admins.push_back(proposer.clone());
                MultisigConfig {
                    admins: default_admins,
                    threshold: 1,
                    timelock_delay: DEFAULT_TIMELOCK_DELAY,
                }
            });

        let mut sequence: u64 = env
            .storage()
            .instance()
            .get(&DataKey::ProposalIdSequence)
            .unwrap_or(0);
        sequence += 1;
        env.storage()
            .instance()
            .set(&DataKey::ProposalIdSequence, &sequence);

        let created_at = env.ledger().timestamp();
        let eta = created_at + config.timelock_delay;
        let expires_at = created_at + expiry_seconds.unwrap_or(DEFAULT_PROPOSAL_EXPIRY);

        let mut initial_approvals = Vec::new(&env);
        initial_approvals.push_back(proposer.clone());

        let proposal = Proposal {
            id: sequence,
            proposer: proposer.clone(),
            action: action.clone(),
            created_at,
            eta,
            expires_at,
            approvals: initial_approvals,
            executed: false,
            cancelled: false,
        };

        env.storage()
            .persistent()
            .set(&DataKey::Proposal(sequence), &proposal);

        let action_symbol = match action {
            AdminAction::Pause => symbol_short!("pause"),
            AdminAction::Unpause => symbol_short!("unpause"),
            AdminAction::SetAdmin(_) => symbol_short!("set_adm"),
            AdminAction::SlashBond(_, _) => symbol_short!("slash"),
            AdminAction::SetMinBond(_) => symbol_short!("min_bond"),
            AdminAction::SetGasConfig(_) => symbol_short!("gas_cfg"),
            AdminAction::SetMultisigConfig(_, _, _) => symbol_short!("msig_cfg"),
        };

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("op_prop")),
            OperationProposed {
                proposal_id: sequence,
                proposer,
                action: action_symbol,
                eta,
                expires_at,
            },
        );

        Ok(sequence)
    }

    pub fn approve_operation(env: Env, approver: Address, proposal_id: u64) -> Result<(), Error> {
        approver.require_auth();
        if !is_admin(&env, &approver) {
            return Err(Error::InvalidSigner);
        }

        let mut proposal: Proposal = env
            .storage()
            .persistent()
            .get(&DataKey::Proposal(proposal_id))
            .ok_or(Error::ProposalNotFound)?;

        if proposal.executed {
            return Err(Error::ProposalAlreadyExecuted);
        }
        if proposal.cancelled {
            return Err(Error::ProposalAlreadyCancelled);
        }

        let now = env.ledger().timestamp();
        if now > proposal.expires_at {
            return Err(Error::ProposalExpired);
        }

        if proposal.approvals.contains(&approver) {
            return Err(Error::AlreadyApproved);
        }

        proposal.approvals.push_back(approver.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Proposal(proposal_id), &proposal);

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("op_appr")),
            OperationApproved {
                proposal_id,
                approver,
            },
        );

        Ok(())
    }

    pub fn execute_operation(env: Env, executor: Address, proposal_id: u64) -> Result<(), Error> {
        executor.require_auth();
        if !is_admin(&env, &executor) {
            return Err(Error::InvalidSigner);
        }

        let mut proposal: Proposal = env
            .storage()
            .persistent()
            .get(&DataKey::Proposal(proposal_id))
            .ok_or(Error::ProposalNotFound)?;

        if proposal.executed {
            return Err(Error::ProposalAlreadyExecuted);
        }
        if proposal.cancelled {
            return Err(Error::ProposalAlreadyCancelled);
        }

        let now = env.ledger().timestamp();
        if now > proposal.expires_at {
            return Err(Error::ProposalExpired);
        }
        if now < proposal.eta {
            return Err(Error::TimelockNotElapsed);
        }

        let config = env
            .storage()
            .instance()
            .get::<_, MultisigConfig>(&DataKey::MultisigConfig)
            .unwrap_or_else(|| MultisigConfig {
                admins: Vec::new(&env),
                threshold: 1,
                timelock_delay: DEFAULT_TIMELOCK_DELAY,
            });

        if proposal.approvals.len() < config.threshold {
            return Err(Error::InsufficientApprovals);
        }

        proposal.executed = true;
        env.storage()
            .persistent()
            .set(&DataKey::Proposal(proposal_id), &proposal);

        match proposal.action.clone() {
            AdminAction::Pause => {
                env.storage().instance().set(&DataKey::Paused, &true);
                env.events()
                    .publish((symbol_short!("registry"), symbol_short!("paused")), ());
            }
            AdminAction::Unpause => {
                env.storage().instance().set(&DataKey::Paused, &false);
                env.events()
                    .publish((symbol_short!("registry"), symbol_short!("unpaused")), ());
            }
            AdminAction::SetAdmin(new_admin) => {
                let old_admin = env
                    .storage()
                    .instance()
                    .get(&DataKey::Admin)
                    .unwrap_or_else(|| executor.clone());
                env.storage().instance().set(&DataKey::Admin, &new_admin);
                env.events().publish(
                    (symbol_short!("registry"), symbol_short!("adm_chngd")),
                    AdminChangedEvent {
                        old_admin,
                        new_admin,
                    },
                );
            }
            AdminAction::SlashBond(agent_id, penalty_stroops) => {
                internal_slash_bond(
                    &env,
                    agent_id,
                    penalty_stroops,
                    String::from_str(&env, "multisig penalty"),
                )?;
            }
            AdminAction::SetMinBond(min_bond_val) => {
                env.storage()
                    .instance()
                    .set(&DataKey::MinBond, &min_bond_val);
                env.events().publish(
                    (symbol_short!("registry"), symbol_short!("minbond")),
                    MinBondSetEvent {
                        admin: executor.clone(),
                        amount_stroops: min_bond_val,
                    },
                );
            }
            AdminAction::SetGasConfig(gas_config_val) => {
                env.storage()
                    .instance()
                    .set(&DataKey::GasConfig, &gas_config_val);
                env.events().publish(
                    (symbol_short!("registry"), symbol_short!("gcfg_set")),
                    GasConfigUpdatedEvent {
                        proposal_id,
                        tx_overhead: gas_config_val.tx_overhead,
                        register_agent: gas_config_val.register_agent,
                        resolve_error: gas_config_val.resolve_error,
                    },
                );
            }
            AdminAction::SetMultisigConfig(admins, threshold, timelock_delay) => {
                if threshold == 0 || threshold > admins.len() {
                    return Err(Error::InvalidThreshold);
                }
                let new_config = MultisigConfig {
                    admins,
                    threshold,
                    timelock_delay,
                };
                env.storage()
                    .instance()
                    .set(&DataKey::MultisigConfig, &new_config);
                env.events().publish(
                    (symbol_short!("registry"), symbol_short!("msig_upd")),
                    MultisigConfigUpdatedEvent {
                        proposal_id,
                        admins: new_config.admins,
                        threshold: new_config.threshold,
                        timelock_delay: new_config.timelock_delay,
                    },
                );
            }
        }

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("op_exec")),
            OperationExecuted {
                proposal_id,
                executor,
            },
        );

        Ok(())
    }

    pub fn cancel_operation(env: Env, canceller: Address, proposal_id: u64) -> Result<(), Error> {
        canceller.require_auth();

        let mut proposal: Proposal = env
            .storage()
            .persistent()
            .get(&DataKey::Proposal(proposal_id))
            .ok_or(Error::ProposalNotFound)?;

        if proposal.proposer != canceller {
            return Err(Error::Unauthorized);
        }
        if proposal.executed {
            return Err(Error::ProposalAlreadyExecuted);
        }
        if proposal.cancelled {
            return Err(Error::ProposalAlreadyCancelled);
        }

        proposal.cancelled = true;
        env.storage()
            .persistent()
            .set(&DataKey::Proposal(proposal_id), &proposal);

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("op_canc")),
            OperationCancelled {
                proposal_id,
                canceller,
            },
        );

        Ok(())
    }

    pub fn get_proposal(env: Env, proposal_id: u64) -> Result<Proposal, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Proposal(proposal_id))
            .ok_or(Error::ProposalNotFound)
    }

    pub fn pause(env: Env) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        env.storage().instance().set(&DataKey::Paused, &true);
        env.events()
            .publish((symbol_short!("registry"), symbol_short!("paused")), ());
        audit::record(&env, &admin, symbol_short!("pause"), None, 0);
        Ok(())
    }

    pub fn unpause(env: Env) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        env.storage().instance().set(&DataKey::Paused, &false);
        env.events()
            .publish((symbol_short!("registry"), symbol_short!("unpaused")), ());
        audit::record(&env, &admin, symbol_short!("unpause"), None, 0);
        Ok(())
    }

    pub fn is_paused(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Paused)
            .unwrap_or(false)
    }

    // ── Agent freezing ───────────────────────────────────────────────────────

    pub fn freeze_agent(env: Env, agent_id: Symbol) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        env.storage()
            .persistent()
            .set(&DataKey::FrozenAgent(agent_id.clone()), &true);

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("freeze")),
            agent_id.clone(),
        );
        // Typed freeze event with the acting admin, emitted after the write.
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("frz_upd")),
            AgentFrozen {
                agent_id: agent_id.clone(),
                frozen: true,
                admin: admin.clone(),
                frozen_at_ledger: env.ledger().sequence() as u64,
            },
        );
        audit::record(&env, &admin, symbol_short!("freeze"), Some(agent_id), 0);
        Ok(())
    }

    pub fn unfreeze_agent(env: Env, agent_id: Symbol) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        env.storage()
            .persistent()
            .set(&DataKey::FrozenAgent(agent_id.clone()), &false);

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("unfreeze")),
            agent_id.clone(),
        );
        // Typed resume event with the acting admin, emitted after the write.
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("frz_upd")),
            AgentResumed {
                agent_id: agent_id.clone(),
                frozen: false,
                admin: admin.clone(),
                frozen_at_ledger: env.ledger().sequence() as u64,
            },
        );
        audit::record(&env, &admin, symbol_short!("unfreeze"), Some(agent_id), 0);
        Ok(())
    }

    pub fn is_agent_frozen(env: Env, agent_id: Symbol) -> bool {
        env.storage()
            .persistent()
            .get(&DataKey::FrozenAgent(agent_id))
            .unwrap_or(false)
    }

    /// Cross-contract eligibility check helper.
    ///
    /// Verifies that `agent_id` refers to a registered, unfrozen, solvent agent.
    pub fn verify_agent_eligible(env: Env, agent_id: Symbol) -> Result<(), Error> {
        let agent_key = DataKey::Agent(agent_id.clone());
        let record: AgentRecord = match env.storage().persistent().get(&agent_key) {
            Some(rec) => rec,
            None => {
                let cooldown_key = DataKey::BondCooldown(agent_id);
                if env.storage().persistent().has(&cooldown_key) {
                    return Err(Error::AgentDeregistered);
                }
                return Err(Error::NotFound);
            }
        };

        let is_frozen = env
            .storage()
            .persistent()
            .get::<DataKey, bool>(&DataKey::FrozenAgent(agent_id))
            .unwrap_or(false);
        if is_frozen {
            return Err(Error::AgentFrozen);
        }

        let min_bond = min_bond(&env);
        if record.bond_amount < min_bond {
            return Err(Error::InsufficientBond);
        }

        Ok(())
    }

    // ── Agent registration ───────────────────────────────────────────────────

    pub fn register_agent(env: Env, record: AgentRecord) -> Result<(), Error> {
        require_not_paused(&env)?;

        require_not_frozen(&env, &record.id)?;

        // The owner must authorize registration.
        record.owner.require_auth();

        // Validate price and metadata before writing.
        validate_record(&env, &record)?;

        let config = get_storage_config_internal(&env);
        let current_total = get_total_agents(&env);
        if config.max_agents > 0 && current_total >= config.max_agents {
            return Err(Error::StorageLimitReached);
        }

        let cap_key = DataKey::CapabilityIndex(record.capability.clone());
        let mut cap_index: Vec<Symbol> = env
            .storage()
            .persistent()
            .get(&cap_key)
            .unwrap_or_else(|| Vec::new(&env));
        if config.max_per_capability > 0 && cap_index.len() >= config.max_per_capability {
            return Err(Error::CapabilityLimitReached);
        }

        validate_registration_bond(&env, &record)?;

        let agent_key = DataKey::Agent(record.id.clone());

        if env.storage().persistent().has(&agent_key) {
            return Err(Error::AlreadyExists);
        }

        cap_index.push_back(record.id.clone());
        env.storage().persistent().set(&cap_key, &cap_index);
        extend_ttl_for_existing_key(&env, &cap_key);
        env.storage().persistent().set(&agent_key, &record);
        extend_ttl_for_existing_key(&env, &agent_key);
        env.storage()
            .persistent()
            .remove(&DataKey::SlashedBond(record.id.clone()));
        bond::initialize(&env, &record);

        let seq = get_registration_sequence(&env);
        let index_key = DataKey::AgentByIndex(seq);
        env.storage().persistent().set(&index_key, &record.id);
        extend_ttl_for_existing_key(&env, &index_key);
        env.storage()
            .instance()
            .set(&DataKey::RegistrationSequence, &(seq + 1));

        env.storage()
            .instance()
            .set(&DataKey::TotalAgents, &(current_total + 1));

        // Emit (registry, agent_registered) so off-chain indexers can
        // immediately detect new agents without polling storage.
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("agent_reg")),
            AgentRegisteredEvent {
                agent_id: record.id.clone(),
                owner: record.owner.clone(),
                capability: record.capability.clone(),
                price_stroops: record.price_stroops,
            },
        );

        // Emit (registry, bond_locked) so indexers can track bonds independently
        // from registration events — useful for slashing and cooldown monitoring.
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("bond_lck")),
            events::BondLocked {
                agent_id: record.id.clone(),
                owner: record.owner.clone(),
                amount_stroops: record.bond_amount,
            },
        );

        Ok(())
    }

    /// Batch-register agents atomically.
    /// Update an existing agent's metadata in place (#1152).
    ///
    /// Only the registering owner may call this; each field is optional and
    /// updates independently when supplied, avoiding deregister/re-register
    /// churn for endpoint or capability changes. Emits an `agent_updt` event
    /// whose payload distinguishes updated vs unchanged fields.
    pub fn update_agent(
        env: Env,
        caller: Address,
        agent_id: Symbol,
        endpoint: Option<String>,
        capability: Option<Symbol>,
        price_stroops: Option<i128>,
    ) -> Result<(), Error> {
        require_not_paused(&env)?;
        caller.require_auth();
        let agent_key = DataKey::Agent(agent_id.clone());
        let mut record: AgentRecord = env
            .storage()
            .persistent()
            .get(&agent_key)
            .ok_or(Error::NotFound)?;
        if record.owner != caller {
            return Err(Error::Unauthorized);
        }
        require_not_frozen(&env, &record.id)?;
        let endpoint_changed = endpoint.is_some();
        if let Some(ep) = endpoint.clone() {
            if ep.is_empty() {
                return Err(Error::InvalidRecord);
            }
            record.endpoint = ep;
        }
        let capability_changed = capability.is_some();
        if let Some(new_cap) = capability.clone() {
            if new_cap != record.capability {
                let old_key = DataKey::CapabilityIndex(record.capability.clone());
                let mut old_index: Vec<Symbol> = env
                    .storage()
                    .persistent()
                    .get(&old_key)
                    .unwrap_or_else(|| Vec::new(&env));
                let mut pruned = Vec::new(&env);
                for item in old_index.iter() {
                    if item != record.id {
                        pruned.push_back(item);
                    }
                }
                env.storage().persistent().set(&old_key, &pruned);
                extend_ttl_for_existing_key(&env, &old_key);
                let new_key = DataKey::CapabilityIndex(new_cap.clone());
                let mut new_index: Vec<Symbol> = env
                    .storage()
                    .persistent()
                    .get(&new_key)
                    .unwrap_or_else(|| Vec::new(&env));
                new_index.push_back(record.id.clone());
                env.storage().persistent().set(&new_key, &new_index);
                extend_ttl_for_existing_key(&env, &new_key);
                record.capability = new_cap;
            } else {
                // Same capability supplied: treat as unchanged.
            }
        }
        let price_changed = price_stroops.is_some();
        if let Some(new_price) = price_stroops {
            if new_price <= 0 {
                return Err(Error::InvalidRecord);
            }
            record.price_stroops = new_price;
        }
        env.storage().persistent().set(&agent_key, &record);
        extend_ttl_for_existing_key(&env, &agent_key);
        // Distinguish updated vs unchanged fields in the event payload (#1152).
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("agent_updt")),
            (
                record.id.clone(),
                endpoint_changed,
                capability_changed,
                price_changed,
            ),
        );
        audit::record(
            &env,
            &caller,
            symbol_short!("agentupdt"),
            None,
            0,
        );
        Ok(())
    }
    pub fn register_agents(env: Env, agents: Vec<AgentRecord>) -> Vec<BatchResult> {
        let mut results: Vec<BatchResult> = Vec::new(&env);

        let mut all_ok = true;

        // Contract-level pause applies to the entire batch.
        if require_not_paused(&env).is_err() {
            for _ in 0..agents.len() {
                results.push_back(BatchResult::Err(Error::ContractPaused as u32));
            }

            return results;
        }

        // ── Phase 0: authorize each unique owner exactly once ────────────────

        let mut unique_owners: Vec<Address> = Vec::new(&env);

        for i in 0..agents.len() {
            let record = agents.get(i).unwrap();

            let mut already_seen = false;

            for j in 0..unique_owners.len() {
                if unique_owners.get(j).unwrap() == record.owner {
                    already_seen = true;
                    break;
                }
            }

            if !already_seen {
                unique_owners.push_back(record.owner.clone());
            }
        }

        for i in 0..unique_owners.len() {
            unique_owners.get(i).unwrap().require_auth();
        }

        // ── Phase 1: validate everything ─────────────────────────────────────

        let config = get_storage_config_internal(&env);
        let mut sim_total = get_total_agents(&env);
        let mut existing_cap_counts: Map<Symbol, u32> = Map::new(&env);
        let mut batch_cap_counts: Map<Symbol, u32> = Map::new(&env);

        for i in 0..agents.len() {
            let record = agents.get(i).unwrap();

            // Validate price and metadata.
            if let Err(error) = validate_record(&env, &record) {
                results.push_back(BatchResult::Err(error as u32));

                all_ok = false;
                continue;
            }

            if let Err(error) = validate_registration_bond(&env, &record) {
                results.push_back(BatchResult::Err(error as u32));
                all_ok = false;
                continue;
            }

            // Check frozen state.
            if require_not_frozen(&env, &record.id).is_err() {
                results.push_back(BatchResult::Err(Error::AgentFrozen as u32));

                all_ok = false;
                continue;
            }

            // Check duplicates inside this batch.
            if is_duplicate_in_batch(&agents, i, &record.id) {
                results.push_back(BatchResult::Err(Error::DuplicateInBatch as u32));

                all_ok = false;
                continue;
            }

            // Check existing storage.
            let agent_key = DataKey::Agent(record.id.clone());

            if env.storage().persistent().has(&agent_key) {
                results.push_back(BatchResult::Err(Error::AlreadyExists as u32));

                all_ok = false;
                continue;
            }

            if config.max_agents > 0 && sim_total >= config.max_agents {
                results.push_back(BatchResult::Err(Error::StorageLimitReached as u32));
                all_ok = false;
                continue;
            }

            if config.max_per_capability > 0 {
                let existing_cap =
                    if let Some(count) = existing_cap_counts.get(record.capability.clone()) {
                        count
                    } else {
                        let count = get_capability_index(&env, &record.capability).len();
                        existing_cap_counts.set(record.capability.clone(), count);
                        count
                    };
                let batch_cap_count = batch_cap_counts.get(record.capability.clone()).unwrap_or(0);
                if existing_cap + batch_cap_count >= config.max_per_capability {
                    results.push_back(BatchResult::Err(Error::CapabilityLimitReached as u32));
                    all_ok = false;
                    continue;
                }
                batch_cap_counts.set(record.capability.clone(), batch_cap_count + 1);
            }

            sim_total += 1;
            results.push_back(BatchResult::Ok(record.id.clone()));
        }

        // Empty batch or validation failure means no writes.
        if !all_ok || agents.is_empty() {
            return results;
        }

        // ── Phase 2: commit ──────────────────────────────────────────────────

        let mut ttl_keys: Vec<DataKey> = Vec::new(&env);
        let mut unique_capabilities: Vec<Symbol> = Vec::new(&env);
        let mut updated_cap_indexes: Map<Symbol, Vec<Symbol>> = Map::new(&env);
        let mut seq = get_registration_sequence(&env);
        for i in 0..agents.len() {
            let record = agents.get(i).unwrap();
            let agent_key = DataKey::Agent(record.id.clone());
            let index_key = DataKey::AgentByIndex(seq);

            let mut cap_ids = if let Some(ids) = updated_cap_indexes.get(record.capability.clone())
            {
                ids
            } else {
                unique_capabilities.push_back(record.capability.clone());
                get_capability_index(&env, &record.capability)
            };
            cap_ids.push_back(record.id.clone());
            updated_cap_indexes.set(record.capability.clone(), cap_ids);

            env.storage().persistent().set(&agent_key, &record);
            env.storage().persistent().set(&index_key, &record.id);
            env.storage()
                .persistent()
                .remove(&DataKey::SlashedBond(record.id.clone()));
            bond::initialize(&env, &record);
            ttl_keys.push_back(agent_key);
            ttl_keys.push_back(index_key);
            seq += 1;

            // Emit one (registry, agent_registered) event per committed agent.
            // Batch callers receive the same event shape as single registration,
            // making the indexer event handler uniform across both code paths.
            env.events().publish(
                (symbol_short!("registry"), symbol_short!("agent_reg")),
                AgentRegisteredEvent {
                    agent_id: record.id.clone(),
                    owner: record.owner.clone(),
                    capability: record.capability.clone(),
                    price_stroops: record.price_stroops,
                },
            );

            // Emit (registry, bond_locked) per committed agent so bond indexers
            // work uniformly across single and batch registration code paths.
            env.events().publish(
                (symbol_short!("registry"), symbol_short!("bond_lck")),
                events::BondLocked {
                    agent_id: record.id.clone(),
                    owner: record.owner.clone(),
                    amount_stroops: record.bond_amount,
                },
            );
        }
        for capability in unique_capabilities.iter() {
            let cap_key = DataKey::CapabilityIndex(capability.clone());
            let ids = updated_cap_indexes.get(capability.clone()).unwrap();
            env.storage().persistent().set(&cap_key, &ids);
            extend_ttl_for_existing_key(&env, &cap_key);
        }
        env.storage()
            .instance()
            .set(&DataKey::RegistrationSequence, &seq);
        let current_total = get_total_agents(&env);
        env.storage()
            .instance()
            .set(&DataKey::TotalAgents, &(current_total + agents.len()));
        extend_ttl_batch_existing(&env, &ttl_keys);

        results
    }

    pub fn lookup_agents(env: Env, capability: Symbol) -> Vec<AgentRecord> {
        let cap_key = DataKey::CapabilityIndex(capability);
        let stored_ids: Option<Vec<Symbol>> = env.storage().persistent().get(&cap_key);
        let ids = stored_ids.clone().unwrap_or_else(|| Vec::new(&env));

        // Touch / extend the index TTL when used.
        if stored_ids.is_some() {
            extend_ttl_for_existing_key(&env, &cap_key);
        }

        let mut ttl_keys: Vec<DataKey> = Vec::new(&env);
        let mut records: Vec<AgentRecord> = Vec::new(&env);

        for id in ids.iter() {
            let agent_key = DataKey::Agent(id.clone());

            if let Some(record) = env.storage().persistent().get::<_, AgentRecord>(&agent_key) {
                ttl_keys.push_back(agent_key);
                records.push_back(record);
            }
        }
        // Batch-extend TTLs for every agent loaded in this lookup.
        extend_ttl_batch_existing(&env, &ttl_keys);
        records
    }
    /// Cursor-based paginated agent listing with upper bound on page size (issue #339).
    ///
    /// - `cursor`: Starting registration sequence index (defaults to 0 if `None`).
    /// - `limit`: Number of items requested (defaults to [`DEFAULT_PAGE_SIZE`], capped at [`MAX_PAGE_SIZE`]).
    ///
    /// Returns [`AgentPage`] containing matching agents, `next_cursor` for subsequent page,
    /// and `total_count` of active registered agents.
    pub fn get_agents(env: Env, cursor: Option<u32>, limit: Option<u32>) -> AgentPage {
        let start_cursor = cursor.unwrap_or(0);
        let requested_limit = limit.unwrap_or(DEFAULT_PAGE_SIZE);
        let effective_limit = if requested_limit == 0 {
            DEFAULT_PAGE_SIZE
        } else if requested_limit > MAX_PAGE_SIZE {
            MAX_PAGE_SIZE
        } else {
            requested_limit
        };

        let total_registered = get_registration_sequence(&env);
        let total_active = get_total_agents(&env);

        let mut agents = Vec::new(&env);
        let mut current_idx = start_cursor;
        let mut ttl_keys: Vec<DataKey> = Vec::new(&env);

        while current_idx < total_registered && agents.len() < effective_limit {
            let index_key = DataKey::AgentByIndex(current_idx);
            if let Some(agent_id) = env.storage().persistent().get::<_, Symbol>(&index_key) {
                let agent_key = DataKey::Agent(agent_id);
                if let Some(record) = env.storage().persistent().get::<_, AgentRecord>(&agent_key) {
                    ttl_keys.push_back(agent_key);
                    agents.push_back(record);
                }
            }
            current_idx += 1;
        }

        extend_ttl_batch_existing(&env, &ttl_keys);

        let next_cursor = if current_idx < total_registered {
            Some(current_idx)
        } else {
            None
        };

        AgentPage {
            agents,
            next_cursor,
            total_count: total_active,
        }
    }

    /// Paginated list function with cursor and limit (issue #943).
    ///
    /// ## Gas cost per page
    /// Bounded cursor-based pagination costs ~45,000 CU (base per-transaction overhead)
    /// plus ~12,000 CU per agent in the page (reading AgentByIndex + Agent persistent storage
    /// and batch extending TTLs). Max gas per call is capped by [`MAX_PAGE_SIZE`] (50 items)
    /// to remain well within a single ledger footprint budget (~645,000 CU max).
    ///
    /// - `cursor`: Starting registration sequence index (defaults to 0 if `None`).
    /// - `limit`: Number of items requested (defaults to [`DEFAULT_PAGE_SIZE`], capped at [`MAX_PAGE_SIZE`]).
    ///
    /// Returns [`AgentPage`] containing matching agents, `next_cursor` for subsequent page,
    /// and `total_count` of active registered agents.
    pub fn list_agents(env: Env, cursor: Option<u32>, limit: Option<u32>) -> AgentPage {
        Self::get_agents(env, cursor, limit)
    }

    /// Return total active registered agents count (issue #943).
    pub fn get_total_agents(env: Env) -> u32 {
        get_total_agents(&env)
    }

    /// Discover and rank agents matching multi-criteria criteria:
    /// required capability, max price, min reputation, and max latency.
    ///
    /// Returns a list of [`DiscoveryResult`] structs ordered descending by composite score.
    /// Results are cached in temporary storage for gas efficiency within the same transaction.
    pub fn discover_agents(env: Env, query: DiscoveryQuery) -> Vec<DiscoveryResult> {
        // AUTH_PERMISSIONLESS: read-only discovery query; cache/stats writes are bounded bookkeeping.
        let cache_key = DataKey::DiscoveryCache(query.clone());

        // 1. Re-query within same transaction is served free from temporary storage cache
        if let Some(cached_results) = env
            .storage()
            .temporary()
            .get::<_, Vec<DiscoveryResult>>(&cache_key)
        {
            let mut stats: DiscoveryStats = env
                .storage()
                .instance()
                .get(&DataKey::DiscoveryStats)
                .unwrap_or(DiscoveryStats {
                    total_queries: 0,
                    total_matches_found: 0,
                    cache_hits: 0,
                });
            stats.total_queries += 1;
            stats.cache_hits += 1;
            stats.total_matches_found += cached_results.len() as u64;
            env.storage()
                .instance()
                .set(&DataKey::DiscoveryStats, &stats);

            return cached_results;
        }

        // 2. Fetch agent IDs registered for the capability
        let cap_key = DataKey::CapabilityIndex(query.required_capability.clone());
        let stored_agent_ids: Option<Vec<Symbol>> = env.storage().persistent().get(&cap_key);
        let agent_ids = stored_agent_ids.clone().unwrap_or_else(|| Vec::new(&env));

        if stored_agent_ids.is_some() {
            extend_ttl_for_existing_key(&env, &cap_key);
        }

        let mut candidate_records: Vec<AgentRecord> = Vec::new(&env);
        let mut rep_list: Vec<u32> = Vec::new(&env);
        let mut avail_list: Vec<u32> = Vec::new(&env);
        let mut resp_list: Vec<u32> = Vec::new(&env);

        let mut max_candidate_price: i128 = 0;
        let mut max_candidate_latency: u32 = 0;

        let rep_sym = Symbol::new(&env, "reputation");
        let rep_short = symbol_short!("rep");
        let lat_sym = Symbol::new(&env, "response_time");
        let lat_alt = Symbol::new(&env, "latency");
        let avail_sym = Symbol::new(&env, "availability");
        let avail_short = symbol_short!("avail");

        for id in agent_ids.iter() {
            if Self::is_agent_frozen(env.clone(), id.clone()) {
                continue;
            }

            let agent_key = DataKey::Agent(id.clone());
            if let Some(record) = env.storage().persistent().get::<_, AgentRecord>(&agent_key) {
                // Multi-criteria filter 1: max price
                if query.max_price > 0 && record.price_stroops > query.max_price {
                    continue;
                }

                // Multi-criteria filter 2: min reputation
                let rep = get_metadata_u32(&env, &record.metadata, &rep_sym, &rep_short, 100);
                if query.min_reputation > 0 && rep < query.min_reputation {
                    continue;
                }

                // Multi-criteria filter 3: max latency / response time
                let resp_time = get_metadata_u32(&env, &record.metadata, &lat_sym, &lat_alt, 100);
                if query.max_latency > 0 && resp_time > query.max_latency {
                    continue;
                }

                let avail = get_metadata_u32(&env, &record.metadata, &avail_sym, &avail_short, 100);

                if record.price_stroops > max_candidate_price {
                    max_candidate_price = record.price_stroops;
                }
                if resp_time > max_candidate_latency {
                    max_candidate_latency = resp_time;
                }

                candidate_records.push_back(record);
                rep_list.push_back(rep);
                avail_list.push_back(avail);
                resp_list.push_back(resp_time);
            }
        }

        // 3. Score candidates using composite scoring algorithm:
        //    30% reputation + 25% price competitiveness + 25% availability + 20% response time
        let mut results: Vec<DiscoveryResult> = Vec::new(&env);
        let count = candidate_records.len();

        for i in 0..count {
            let record = candidate_records.get(i).unwrap();
            let rep = rep_list.get(i).unwrap();
            let avail = avail_list.get(i).unwrap();
            let resp_time = resp_list.get(i).unwrap();

            let rep_score = rep.min(100);
            let avail_score = avail.min(100);

            let price_score = if query.max_price > 0 {
                if record.price_stroops <= query.max_price {
                    let p_ratio = (record.price_stroops * 100) / query.max_price;
                    100u32.saturating_sub(p_ratio as u32)
                } else {
                    0u32
                }
            } else if max_candidate_price > 0 {
                let p_ratio = (record.price_stroops * 100) / max_candidate_price;
                100u32.saturating_sub(p_ratio as u32)
            } else {
                100u32
            };

            let response_score = if query.max_latency > 0 {
                if resp_time <= query.max_latency {
                    let r_ratio = ((resp_time as u64) * 100) / (query.max_latency as u64);
                    100u32.saturating_sub(r_ratio as u32)
                } else {
                    0u32
                }
            } else if max_candidate_latency > 0 {
                let r_ratio = ((resp_time as u64) * 100) / (max_candidate_latency as u64);
                100u32.saturating_sub(r_ratio as u32)
            } else {
                100u32
            };

            let composite_score =
                (30 * rep_score) + (25 * price_score) + (25 * avail_score) + (20 * response_score);

            results.push_back(DiscoveryResult {
                agent_id: record.id,
                composite_score,
                price_stroops: record.price_stroops,
                reputation: rep,
                availability: avail,
                response_time: resp_time,
            });
        }

        // 4. Sort results descending by composite score
        let mut i = 0;
        while i < results.len() {
            let mut j = i + 1;
            let mut max_idx = i;
            while j < results.len() {
                if results.get(j).unwrap().composite_score
                    > results.get(max_idx).unwrap().composite_score
                {
                    max_idx = j;
                }
                j += 1;
            }
            if max_idx != i {
                let temp_i = results.get(i).unwrap();
                let temp_max = results.get(max_idx).unwrap();
                results.set(i, temp_max);
                results.set(max_idx, temp_i);
            }
            i += 1;
        }

        // 5. Save results to temporary storage cache
        env.storage().temporary().set(&cache_key, &results);

        // 6. Update aggregate discovery statistics
        let mut stats: DiscoveryStats = env
            .storage()
            .instance()
            .get(&DataKey::DiscoveryStats)
            .unwrap_or(DiscoveryStats {
                total_queries: 0,
                total_matches_found: 0,
                cache_hits: 0,
            });
        stats.total_queries += 1;
        stats.total_matches_found += results.len() as u64;
        env.storage()
            .instance()
            .set(&DataKey::DiscoveryStats, &stats);

        // 7. Emit DiscoveryQuery event
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("disc_qry")),
            events::DiscoveryQueryEvent {
                capability: query.required_capability,
                max_price: query.max_price,
                min_reputation: query.min_reputation,
                max_latency: query.max_latency,
                matches_count: results.len(),
            },
        );

        results
    }

    /// Retrieve aggregate discovery oracle statistics.
    pub fn get_discovery_stats(env: Env) -> DiscoveryStats {
        env.storage()
            .instance()
            .get(&DataKey::DiscoveryStats)
            .unwrap_or(DiscoveryStats {
                total_queries: 0,
                total_matches_found: 0,
                cache_hits: 0,
            })
    }

    /// Return a cursor-paginated list of agent records for a given capability.
    pub fn lookup_agents_paginated(
        env: Env,
        capability: Symbol,
        offset: u32,
        limit: u32,
    ) -> Result<Vec<AgentRecord>, Error> {
        if limit == 0 || limit > 50 {
            return Err(Error::InvalidAuditRange);
        }

        let all = Self::lookup_agents(env.clone(), capability);
        let total = all.len();

        if total == 0 {
            if offset != 0 {
                return Err(Error::InvalidAuditRange);
            }
            return Ok(Vec::new(&env));
        }

        if offset >= total {
            return Err(Error::InvalidAuditRange);
        }

        let mut page = Vec::new(&env);
        let end = (offset + limit).min(total);
        for i in offset..end {
            if let Some(record) = all.get(i) {
                page.push_back(record);
            }
        }

        Ok(page)
    }

    pub fn deregister_agent(env: Env, agent_id: Symbol) -> Result<(), Error> {
        require_not_paused(&env)?;
        if env
            .storage()
            .persistent()
            .has(&DataKey::DisputeBondLock(agent_id.clone()))
        {
            return Err(Error::DisputePending);
        }

        let cooldown_key = DataKey::BondCooldown(agent_id.clone());
        let current_ledger = env.ledger().sequence();

        // ── Second call: cooldown window check and bond return ────────────────
        if let Some(cr) = env
            .storage()
            .persistent()
            .get::<DataKey, CooldownRecord>(&cooldown_key)
        {
            cr.owner.require_auth();

            if current_ledger < cr.expiry_ledger {
                return Err(Error::CooldownNotElapsed);
            }
            // Cooldown elapsed — clean up and emit BondReturned.
            env.storage().persistent().remove(&cooldown_key);
            if cr.bond_amount > 0 {
                env.events().publish(
                    (symbol_short!("registry"), symbol_short!("bond_ret")),
                    events::BondReturned {
                        agent_id: agent_id.clone(),
                        owner: cr.owner,
                        amount_stroops: cr.bond_amount,
                    },
                );
            }
            let bond_key = DataKey::Bond(agent_id.clone());
            if let Some(mut bond_record) = env
                .storage()
                .persistent()
                .get::<_, bond::BondRecord>(&bond_key)
            {
                bond_record.amount_stroops = 0;
                bond_record.status = bond::BondStatus::Returned;
                bond_record.cooldown_until = None;
                env.storage().persistent().set(&bond_key, &bond_record);
            }
            return Ok(());
        }

        // ── First call: remove agent, record cooldown ─────────────────────────
        let agent_key = DataKey::Agent(agent_id.clone());
        let record: AgentRecord = env
            .storage()
            .persistent()
            .get(&agent_key)
            .ok_or(Error::NotFound)?;

        record.owner.require_auth();

        // Remove from capability index.
        let cap_key = DataKey::CapabilityIndex(record.capability.clone());
        let ids: Vec<Symbol> = env
            .storage()
            .persistent()
            .get(&cap_key)
            .unwrap_or_else(|| Vec::new(&env));

        let mut updated: Vec<Symbol> = Vec::new(&env);

        for id in ids.iter() {
            if id != agent_id {
                updated.push_back(id);
            }
        }

        env.storage().persistent().set(&cap_key, &updated);

        env.storage().persistent().remove(&agent_key);

        let total = get_total_agents(&env);
        if total > 0 {
            env.storage()
                .instance()
                .set(&DataKey::TotalAgents, &(total - 1));
        }

        // Store the cooldown record so the second call can return the bond
        // without needing to re-read the already-deleted AgentRecord.
        let expiry_ledger = current_ledger + BOND_COOLDOWN_LEDGERS;
        let cooldown_record = CooldownRecord {
            expiry_ledger,
            owner: record.owner.clone(),
            bond_amount: record.bond_amount,
        };
        env.storage()
            .persistent()
            .set(&cooldown_key, &cooldown_record);
        env.storage()
            .persistent()
            .extend_ttl(&cooldown_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        bond::start_cooldown(&env, &agent_id, expiry_ledger)?;

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("bond_init")),
            events::BondReturnInitiated {
                agent_id: agent_id.clone(),
                owner: record.owner.clone(),
                amount_stroops: record.bond_amount,
                expiry_ledger,
            },
        );

        // Emit (registry, agent_deregistered) including owner and capability
        // so indexers can update their capability maps without a storage read.
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("agent_drg")),
            AgentDeregisteredEvent {
                agent_id,
                owner: record.owner.clone(),
                capability: record.capability.clone(),
            },
        );

        Ok(())
    }

    // ── Agent liveness (#1153) ───────────────────────────────────────────────

    /// Stamp the current ledger sequence as `agent_id`'s latest heartbeat.
    /// Only the agent's owner may call this.
    pub fn record_heartbeat(env: Env, agent_id: Symbol) -> Result<(), Error> {
        require_not_paused(&env)?;
        let record: AgentRecord = env
            .storage()
            .persistent()
            .get(&DataKey::Agent(agent_id.clone()))
            .ok_or(Error::NotFound)?;
        record.owner.require_auth();

        let key = DataKey::Heartbeat(agent_id.clone());
        let ledger = env.ledger().sequence();
        env.storage().persistent().set(&key, &ledger);
        extend_ttl_for_existing_key(&env, &key);

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("heartbeat")),
            (agent_id, ledger),
        );
        Ok(())
    }

    /// `true` when `agent_id` sent a heartbeat no more than `max_age_ledgers`
    /// ledgers ago. An age equal to `max_age_ledgers` is still live; one more
    /// ledger makes it stale. Agents that never sent a heartbeat are not live.
    pub fn is_live(env: Env, agent_id: Symbol, max_age_ledgers: u32) -> bool {
        match env
            .storage()
            .persistent()
            .get::<_, u32>(&DataKey::Heartbeat(agent_id))
        {
            Some(last) => env.ledger().sequence().saturating_sub(last) <= max_age_ledgers,
            None => false,
        }
    }

    // ── Agent health ─────────────────────────────────────────────────────────

    pub fn get_agent_health(env: Env, agent_id: Symbol) -> AgentHealth {
        let exists = env
            .storage()
            .persistent()
            .has(&DataKey::Agent(agent_id.clone()));

        let frozen = env
            .storage()
            .persistent()
            .get(&DataKey::FrozenAgent(agent_id.clone()))
            .unwrap_or(false);

        // Error resolver integration can be added later.
        let error_count = 0;

        AgentHealth {
            agent_id,
            exists,
            frozen,
            error_count,
        }
    }

    // ── Bond management ───────────────────────────────────────────────────────

    /// Admin: set the minimum bond required for agent registration (stroops).
    pub fn set_min_bond(env: Env, amount_stroops: i128) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::MinBond, &amount_stroops);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("minbond")),
            MinBondSetEvent {
                admin: admin.clone(),
                amount_stroops,
            },
        );
        audit::record(&env, &admin, symbol_short!("minbond"), None, amount_stroops);
        Ok(())
    }

    /// Read the current minimum bond from instance storage, falling back to the
    /// compile-time default (10 XLM = 100_000_000 stroops).
    pub fn get_min_bond(env: Env) -> i128 {
        min_bond(&env)
    }

    /// Admin: configure the dispute-resolution contract allowed to slash bonds.
    pub fn set_dispute_resolver(env: Env, resolver: Address) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::DisputeResolver, &resolver);
        // Resolver must be explicitly trusted for cross-contract calls.
        env.storage()
            .instance()
            .set(&DataKey::TrustedCaller(resolver.clone()), &true);
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("dispute")),
            resolver.clone(),
        );
        audit::record(&env, &admin, symbol_short!("dispute"), None, 0);
        Ok(())
    }

    /// Admin: manage trusted cross-contract caller allowlist.
    pub fn set_trusted_contract(env: Env, contract: Address, trusted: bool) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        let key = DataKey::TrustedCaller(contract.clone());
        if trusted {
            env.storage().instance().set(&key, &true);
        } else {
            env.storage().instance().remove(&key);
        }
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("trust")),
            (contract, trusted),
        );
        audit::record(&env, &admin, symbol_short!("trust"), None, 0);
        Ok(())
    }

    pub fn is_trusted_contract(env: Env, contract: Address) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::TrustedCaller(contract))
            .unwrap_or(false)
    }

    /// Add collateral to an active agent's bond. The caller must be the owner.
    pub fn deposit_bond(env: Env, agent_id: Symbol, amount_stroops: i128) -> Result<(), Error> {
        require_not_paused(&env)?;
        if env
            .storage()
            .persistent()
            .has(&DataKey::DisputeBondLock(agent_id.clone()))
        {
            return Err(Error::DisputePending);
        }
        if amount_stroops < min_bond(&env) {
            return Err(Error::InsufficientBond);
        }
        let agent_key = DataKey::Agent(agent_id.clone());
        let mut agent: AgentRecord = env
            .storage()
            .persistent()
            .get(&agent_key)
            .ok_or(Error::NotFound)?;
        agent.owner.require_auth();
        let mut record = bond::load(&env, &agent_id)?;
        if record.status == bond::BondStatus::Cooldown {
            return Err(Error::CooldownNotElapsed);
        }
        let new_amount = record
            .amount_stroops
            .checked_add(amount_stroops)
            .ok_or(Error::InvalidConfig)?;
        record.amount_stroops = new_amount;
        record.status = bond::BondStatus::Active;
        record.cooldown_until = None;
        agent.bond_amount = new_amount;
        env.storage().persistent().set(&agent_key, &agent);
        extend_ttl_for_existing_key(&env, &agent_key);
        bond::save(&env, &agent_id, &record);
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("bond_dep")),
            events::BondDeposited {
                agent_id,
                owner: agent.owner,
                amount_stroops,
                total_stroops: new_amount,
            },
        );
        Ok(())
    }

    /// Restore a slashed bond. The original owner must replenish the bond
    /// before the agent identity can be registered again.
    pub fn restore_slashed_bond(
        env: Env,
        agent_id: Symbol,
        amount_stroops: i128,
    ) -> Result<i128, Error> {
        require_not_paused(&env)?;
        if amount_stroops <= 0
            || !env
                .storage()
                .persistent()
                .has(&DataKey::SlashedBond(agent_id.clone()))
        {
            return Err(Error::InsufficientBond);
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::DisputeBondLock(agent_id.clone()))
        {
            return Err(Error::DisputePending);
        }

        let mut record = bond::load(&env, &agent_id)?;
        record.owner.require_auth();
        if record.status == bond::BondStatus::Cooldown {
            return Err(Error::CooldownNotElapsed);
        }
        let new_amount = record
            .amount_stroops
            .checked_add(amount_stroops)
            .ok_or(Error::InvalidConfig)?;
        record.amount_stroops = new_amount;
        record.status = if new_amount >= min_bond(&env) {
            bond::BondStatus::Active
        } else {
            bond::BondStatus::Slashed
        };
        record.cooldown_until = None;
        bond::save(&env, &agent_id, &record);

        let agent_key = DataKey::Agent(agent_id.clone());
        if let Some(mut agent) = env.storage().persistent().get::<_, AgentRecord>(&agent_key) {
            agent.bond_amount = new_amount;
            env.storage().persistent().set(&agent_key, &agent);
            extend_ttl_for_existing_key(&env, &agent_key);
        }
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("bond_dep")),
            events::BondDeposited {
                agent_id,
                owner: record.owner,
                amount_stroops,
                total_stroops: new_amount,
            },
        );
        Ok(new_amount)
    }

    /// Begin the bond cooldown for an agent.
    pub fn initiate_bond_return(env: Env, agent_id: Symbol) -> Result<(), Error> {
        require_not_paused(&env)?;
        if env
            .storage()
            .persistent()
            .has(&DataKey::DisputeBondLock(agent_id.clone()))
        {
            return Err(Error::DisputePending);
        }
        let record = bond::load(&env, &agent_id)?;
        record.owner.require_auth();
        if record.status == bond::BondStatus::Cooldown {
            return Err(Error::AlreadyExists);
        }
        if record.amount_stroops <= 0 {
            return Err(Error::InsufficientBond);
        }
        let expiry_ledger = env.ledger().sequence() + BOND_COOLDOWN_LEDGERS;
        bond::start_cooldown(&env, &agent_id, expiry_ledger)?;
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("bond_init")),
            events::BondReturnInitiated {
                agent_id,
                owner: record.owner,
                amount_stroops: record.amount_stroops,
                expiry_ledger,
            },
        );
        Ok(())
    }

    /// Complete the bond return after the configured ledger cooldown.
    pub fn claim_bond(env: Env, agent_id: Symbol) -> Result<i128, Error> {
        if env
            .storage()
            .persistent()
            .has(&DataKey::DisputeBondLock(agent_id.clone()))
        {
            return Err(Error::DisputePending);
        }
        let mut record = bond::load(&env, &agent_id)?;
        record.owner.require_auth();
        let expiry_ledger = record.cooldown_until.ok_or(Error::CooldownNotElapsed)?;
        if record.status != bond::BondStatus::Cooldown || env.ledger().sequence() < expiry_ledger {
            return Err(Error::CooldownNotElapsed);
        }
        let returned = record.amount_stroops;
        record.amount_stroops = 0;
        record.amount_stroops = 0;
        record.status = bond::BondStatus::Returned;
        record.cooldown_until = None;
        bond::save(&env, &agent_id, &record);
        env.storage()
            .persistent()
            .remove(&DataKey::BondCooldown(agent_id.clone()));
        if let Some(mut agent) = env
            .storage()
            .persistent()
            .get::<_, AgentRecord>(&DataKey::Agent(agent_id.clone()))
        {
            agent.bond_amount = 0;
            env.storage()
                .persistent()
                .set(&DataKey::Agent(agent_id.clone()), &agent);
        }
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("bond_clm")),
            events::BondClaimed {
                agent_id,
                owner: record.owner,
                amount_stroops: returned,
            },
        );
        Ok(returned)
    }

    /// Reward an active agent using value accumulated from bond slashes.
    pub fn reward_bond(env: Env, agent_id: Symbol, amount_stroops: i128) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        if env
            .storage()
            .persistent()
            .has(&DataKey::DisputeBondLock(agent_id.clone()))
        {
            return Err(Error::DisputePending);
        }
        if amount_stroops <= 0 {
            return Err(Error::InvalidConfig);
        }
        let agent_key = DataKey::Agent(agent_id.clone());
        let mut agent: AgentRecord = env
            .storage()
            .persistent()
            .get(&agent_key)
            .ok_or(Error::NotFound)?;
        agent.owner.require_auth();
        let mut record = bond::load(&env, &agent_id)?;
        if record.status == bond::BondStatus::Cooldown {
            return Err(Error::CooldownNotElapsed);
        }
        let pool = bond::reward_pool(&env);
        if pool < amount_stroops {
            return Err(Error::InsufficientBond);
        }
        let new_amount = record
            .amount_stroops
            .checked_add(amount_stroops)
            .ok_or(Error::InvalidConfig)?;
        record.amount_stroops = new_amount;
        record.status = bond::BondStatus::Active;
        agent.bond_amount = new_amount;
        env.storage().persistent().set(&agent_key, &agent);
        extend_ttl_for_existing_key(&env, &agent_key);
        bond::save(&env, &agent_id, &record);
        env.storage()
            .instance()
            .set(&DataKey::BondRewardPool, &(pool - amount_stroops));
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("bond_rwd")),
            events::BondRewarded {
                agent_id: agent_id.clone(),
                amount_stroops,
                total_stroops: new_amount,
                admin: admin.clone(),
            },
        );
        audit::record(
            &env,
            &admin,
            symbol_short!("bondrwd"),
            Some(agent_id),
            amount_stroops,
        );
        Ok(())
    }

    /// Read an agent's bond balance and lifecycle state.
    pub fn get_bond(env: Env, agent_id: Symbol) -> Option<bond::BondRecord> {
        env.storage().persistent().get(&DataKey::Bond(agent_id))
    }

    /// Read value available for protocol bond rewards.
    pub fn get_bond_reward_pool(env: Env) -> i128 {
        bond::reward_pool(&env)
    }

    /// Admin: slash an agent's bond by an absolute amount (legacy multisig API).
    pub fn slash_bond_amount(
        env: Env,
        agent_id: Symbol,
        penalty_stroops: i128,
    ) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        if penalty_stroops < 0 {
            return Err(Error::InvalidConfig);
        }
        let actual_penalty = internal_slash_bond(
            &env,
            agent_id.clone(),
            penalty_stroops,
            String::from_str(&env, "admin penalty"),
        )?;
        audit::record(
            &env,
            &admin,
            symbol_short!("slashbond"),
            Some(agent_id),
            actual_penalty,
        );
        Ok(())
    }

    /// Admin: slash a percentage of an agent's bond for a stated reason.
    pub fn slash_bond(
        env: Env,
        agent_id: Symbol,
        percentage: u32,
        reason: String,
    ) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        if percentage == 0 || percentage > 100 || reason.is_empty() {
            return Err(Error::InvalidConfig);
        }
        let record = bond::load(&env, &agent_id)?;
        if record.status != bond::BondStatus::Active {
            return Err(Error::CooldownNotElapsed);
        }
        let penalty_stroops = record
            .amount_stroops
            .checked_mul(percentage as i128)
            .ok_or(Error::InvalidConfig)?
            / 100;
        internal_slash_bond(&env, agent_id.clone(), penalty_stroops, reason)?;
        audit::record(
            &env,
            &admin,
            symbol_short!("slashbond"),
            Some(agent_id),
            penalty_stroops,
        );
        Ok(())
    }

    /// Slash a percentage of the bond after a verified dispute resolution.
    /// Only the configured dispute contract may invoke this entry point.
    pub fn slash_bond_from_dispute(
        env: Env,
        caller: Address,
        agent_id: Symbol,
        percentage: u32,
        reason: String,
    ) -> Result<i128, Error> {
        require_dispute_resolver(&env, &caller)?;
        if percentage == 0 || percentage > 100 || reason.is_empty() {
            return Err(Error::InvalidConfig);
        }
        let lock_key = DataKey::DisputeBondLock(agent_id.clone());
        if !env.storage().persistent().has(&lock_key) {
            return Err(Error::NotFound);
        }
        let record = bond::load(&env, &agent_id)?;
        if record.status == bond::BondStatus::Cooldown {
            return Err(Error::CooldownNotElapsed);
        }
        let penalty_stroops = record
            .amount_stroops
            .checked_mul(percentage as i128)
            .ok_or(Error::InvalidConfig)?
            / 100;
        let actual_penalty = internal_slash_bond(&env, agent_id, penalty_stroops, reason)?;
        env.storage().persistent().remove(&lock_key);
        Ok(actual_penalty)
    }

    /// Reserve an agent's bond until its dispute is finally resolved.
    pub fn lock_bond_for_dispute(env: Env, caller: Address, agent_id: Symbol) -> Result<(), Error> {
        require_dispute_resolver(&env, &caller)?;
        let lock_key = DataKey::DisputeBondLock(agent_id.clone());
        if env.storage().persistent().has(&lock_key) {
            return Err(Error::DisputePending);
        }
        if !env
            .storage()
            .persistent()
            .has(&DataKey::Agent(agent_id.clone()))
            || env
                .storage()
                .persistent()
                .has(&DataKey::BondCooldown(agent_id.clone()))
        {
            return Err(Error::InsufficientBond);
        }
        let bond_record = bond::load(&env, &agent_id)?;
        if bond_record.status != bond::BondStatus::Active || bond_record.amount_stroops <= 0 {
            return Err(Error::InsufficientBond);
        }
        env.storage().persistent().set(&lock_key, &true);
        extend_ttl_for_existing_key(&env, &lock_key);
        Ok(())
    }

    /// Release a reserved bond after a final ruling that does not slash it.
    pub fn release_bond_after_dispute(
        env: Env,
        caller: Address,
        agent_id: Symbol,
    ) -> Result<(), Error> {
        require_dispute_resolver(&env, &caller)?;
        let lock_key = DataKey::DisputeBondLock(agent_id);
        if !env.storage().persistent().has(&lock_key) {
            return Err(Error::NotFound);
        }
        env.storage().persistent().remove(&lock_key);
        Ok(())
    }

    pub fn update_pricing(env: Env, agent_id: Symbol, new_price: i128) -> Result<(), Error> {
        require_not_paused(&env)?;

        require_not_frozen(&env, &agent_id)?;

        // Critical validation:
        // zero and negative prices are invalid.
        if new_price <= 0 {
            return Err(Error::InvalidPrice);
        }

        let agent_key = DataKey::Agent(agent_id.clone());

        let mut record: AgentRecord = env
            .storage()
            .persistent()
            .get(&agent_key)
            .ok_or(Error::NotFound)?;
        record.owner.require_auth();

        let old_price_stroops = record.price_stroops;
        record.price_stroops = new_price;
        env.storage().persistent().set(&agent_key, &record);
        extend_ttl_for_existing_key(&env, &agent_key);

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("agent_upd")),
            events::AgentUpdatedEvent {
                agent_id: agent_id.clone(),
                owner: record.owner.clone(),
                capability: record.capability.clone(),
                old_price_stroops,
                new_price_stroops: new_price,
            },
        );
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("price_upd")),
            (agent_id, new_price),
        );

        Ok(())
    }

    // ── Error reporting ──────────────────────────────────────────────────────

    pub fn report_error(
        env: Env,
        error_id: BytesN<32>,
        reporter: Address,
        message: String,
    ) -> Result<(), Error> {
        reporter.require_auth();

        let key = DataKey::ErrorRecord(error_id.clone());

        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyExists);
        }

        let created_at = env.ledger().sequence() as u64;
        let entry = ErrorEntry {
            id: error_id.clone(),
            reporter: reporter.clone(),
            message,
            resolved: false,

            // Default value until resolution occurs.
            resolution: Resolution::Fixed,
            created_at,
            expires_at: created_at + error_ttl(&env),
        };
        env.storage().persistent().set(&key, &entry);
        extend_ttl_for_existing_key(&env, &key);

        // Emit (registry, error_reported) so monitoring systems can trigger
        // alerting pipelines without polling contract state.
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("err_rptd")),
            ErrorReportedEvent { error_id, reporter },
        );

        Ok(())
    }

    /// Configure how many ledger sequences newly reported errors live for
    /// before becoming eligible for `cleanup_expired_errors`.
    pub fn set_error_ttl(env: Env, ttl_ledgers: u64) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::ErrorTTL, &ttl_ledgers);
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("errttl")),
            ErrorTtlSetEvent {
                admin: admin.clone(),
                ttl_ledgers,
            },
        );
        audit::record(&env, &admin, symbol_short!("errttl"), None, 0);
        Ok(())
    }

    /// Read the currently configured error retention (defaults if never set).
    pub fn get_error_ttl(env: Env) -> u64 {
        error_ttl(&env)
    }

    /// Remove expired error entries from persistent storage.
    ///
    /// Soroban has no iterator over all contract keys, so callers pass the
    /// set of error ids to check (e.g. from off-chain indexing of
    /// `report_error` events). Permissionless: anyone can pay to garbage
    /// collect entries that are already past their `expires_at`, unresolved
    /// or not. Returns the number of entries actually removed.
    pub fn cleanup_expired_errors(env: Env, error_ids: Vec<BytesN<32>>) -> u32 {
        let current_seq = env.ledger().sequence() as u64;
        let mut removed = 0u32;

        for i in 0..error_ids.len() {
            let id = error_ids.get(i).unwrap();
            let key = DataKey::ErrorRecord(id);
            let entry: Option<ErrorEntry> = env.storage().persistent().get(&key);
            if let Some(entry) = entry {
                if entry.expires_at <= current_seq {
                    env.storage().persistent().remove(&key);
                    removed += 1;
                }
            }
        }

        // Emit (registry, errcln) when this pass reclaimed storage so
        // indexers can reconcile their error tables without polling.
        if removed > 0 {
            env.events().publish(
                (symbol_short!("registry"), symbol_short!("errcln")),
                ErrorsCleanedEvent { removed },
            );
        }

        removed
    }

    /// Resolve multiple errors in one transaction (atomic all-or-nothing).
    ///
    /// Validates every id first; writes only if all succeed. Per-item results
    /// are always returned so callers can see which ids failed validation.
    pub fn resolve_errors(
        env: Env,
        error_ids: Vec<BytesN<32>>,
        resolution: Resolution,
    ) -> Result<Vec<VoidBatchResult>, Error> {
        require_admin(&env)?;
        let mut results: Vec<VoidBatchResult> = Vec::new(&env);
        let mut entries: Vec<ErrorEntry> = Vec::new(&env);
        let mut all_ok = true;

        // ── Phase 1: validate ────────────────────────────────────────────────

        for i in 0..error_ids.len() {
            let id = error_ids.get(i).unwrap();

            if is_duplicate_error_id(&error_ids, i, &id) {
                results.push_back(VoidBatchResult::Err(Error::DuplicateInBatch as u32));

                all_ok = false;
                continue;
            }

            let key = DataKey::ErrorRecord(id.clone());

            let entry: Option<ErrorEntry> = env.storage().persistent().get(&key);

            match entry {
                None => {
                    results.push_back(VoidBatchResult::Err(Error::NotFound as u32));

                    all_ok = false;
                }

                Some(entry) if entry.resolved => {
                    results.push_back(VoidBatchResult::Err(Error::AlreadyResolved as u32));

                    all_ok = false;
                }
                Some(e) => {
                    entries.push_back(e);
                    results.push_back(VoidBatchResult::Ok);
                }
            }
        }

        // Empty batch or validation failure.
        if !all_ok || error_ids.is_empty() {
            return Ok(results);
        }

        // ── Phase 2: commit ──────────────────────────────────────────────────

        let mut ttl_keys: Vec<DataKey> = Vec::new(&env);

        for i in 0..error_ids.len() {
            let id = error_ids.get(i).unwrap();
            let key = DataKey::ErrorRecord(id.clone());
            let mut entry: ErrorEntry = entries.get(i).unwrap();
            entry.resolved = true;
            entry.resolution = resolution.clone();

            env.storage().persistent().set(&key, &entry);

            ttl_keys.push_back(key);

            // Emit one (registry, error_resolved) event per resolved error.
            // Batch resolutions produce N events so indexers can track each
            // error's lifecycle independently without scanning storage.
            env.events().publish(
                (symbol_short!("registry"), symbol_short!("err_rslvd")),
                ErrorResolvedEvent {
                    error_id: id,
                    resolution_code: resolution.clone() as u32,
                },
            );
        }
        extend_ttl_batch_existing(&env, &ttl_keys);

        Ok(results)
    }

    /// Fetch a single error entry (for tests / off-chain indexing).
    /// Extends the entry's storage TTL on access, like agent records.
    pub fn get_error(env: Env, error_id: BytesN<32>) -> Option<ErrorEntry> {
        let key = DataKey::ErrorRecord(error_id);
        let entry = env.storage().persistent().get(&key);
        if entry.is_some() {
            extend_ttl_for_existing_key(&env, &key);
        }
        entry
    }

    // ── Gas estimation ───────────────────────────────────────────────────────
    /// Estimate CPU instruction budget for a batch operation.
    ///
    /// `operation` is one of:
    /// - `"register_agent"` / `"register_agents"`
    /// - `"resolve_error"` / `"resolve_errors"`
    /// - `"cleanup_expired_errors"`
    ///
    /// Returns `0` for unknown operations. Values come from [`GasConfig`]
    /// (defaults match the tables in `docs/gas_costs.md`).
    ///
    /// Additional supported operations:
    /// - `"slash_bond"` — flat cost per invocation, `count` is ignored beyond 1
    /// - `"deregister_with_bond"` — flat cost per invocation
    pub fn estimate_gas(env: Env, operation: String, count: u32) -> u64 {
        let cfg = gas_config(&env);
        gas::estimate(&env, operation, count, &cfg)
    }

    pub fn estimate(env: Env, operation: Symbol, params: Map<Symbol, Val>) -> u64 {
        let _ = env;
        <AgentRegistryContract as gas_interface::GasEstimator>::estimate(operation, params)
    }

    /// Override empirical gas parameters stored in instance config.
    pub fn set_gas_config(env: Env, config: GasConfig) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        env.storage().instance().set(&DataKey::GasConfig, &config);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("gas_cfg")),
            GasConfigSetEvent {
                admin: admin.clone(),
                tx_overhead: config.tx_overhead,
                register_agent: config.register_agent,
                resolve_error: config.resolve_error,
            },
        );
        audit::record(&env, &admin, symbol_short!("gascfg"), None, 0);
        Ok(())
    }

    pub fn get_gas_config(env: Env) -> GasConfig {
        gas_config(&env)
    }

    /// Read current total agent count.
    pub fn total_agents(env: Env) -> u32 {
        get_total_agents(&env)
    }

    /// Read storage limits configuration.
    pub fn get_storage_config(env: Env) -> StorageConfig {
        get_storage_config_internal(&env)
    }

    /// Update storage configuration (admin only).
    pub fn set_storage_config(env: Env, config: StorageConfig) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::StorageConfig, &config);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("store_cfg")),
            StorageConfigSetEvent {
                admin: admin.clone(),
                max_agents: config.max_agents,
                max_per_capability: config.max_per_capability,
            },
        );
        audit::record(&env, &admin, symbol_short!("storecfg"), None, 0);
        Ok(())
    }

    // ── On-Chain Analytics ──────────────────────────────────────────────────

    /// Record task completion for an agent's analytics.
    pub fn record_task_completion(
        env: Env,
        caller: Address,
        agent_id: Symbol,
        success: bool,
        response_time: u32,
        earnings: i128,
    ) -> Result<(), Error> {
        require_coordinator_or_admin(&env, &caller)?;
        let key = DataKey::AgentMetrics(agent_id.clone());
        let mut metrics: AgentMetrics =
            env.storage()
                .persistent()
                .get(&key)
                .unwrap_or(AgentMetrics {
                    agent_id: agent_id.clone(),
                    max_response_time: 0,
                    min_uptime: 0,
                    min_quality_score: 0,
                    sla_created_at: 0,
                    total_checks: 0,
                    violations: 0,
                    last_check_at: 0,
                    total_tasks: 0,
                    successful_tasks: 0,
                    failed_tasks: 0,
                    total_earnings: 0,
                    avg_response_time: 0,
                    last_updated: env.ledger().sequence() as u64,
                });

        let old_total = metrics.total_tasks;
        metrics.total_tasks += 1;
        if success {
            metrics.successful_tasks += 1;
        } else {
            metrics.failed_tasks += 1;
        }
        metrics.total_earnings += earnings;

        // Running average response time
        metrics.avg_response_time = if metrics.total_tasks == 1 {
            response_time
        } else {
            ((metrics.avg_response_time as u64 * old_total + response_time as u64)
                / metrics.total_tasks) as u32
        };

        metrics.last_updated = env.ledger().sequence() as u64;
        env.storage().persistent().set(&key, &metrics);
        extend_ttl_for_existing_key(&env, &key);

        // Store daily snapshot (last 30 days)
        let snapshot_date = env.ledger().sequence() as u64;
        let snapshot = AnalyticsSnapshot {
            snapshot_date,
            total_tasks: metrics.total_tasks,
            successful_tasks: metrics.successful_tasks,
            total_earnings: metrics.total_earnings,
        };
        let snap_key = DataKey::AnalyticsSnapshot(agent_id.clone(), snapshot_date);
        env.storage().persistent().set(&snap_key, &snapshot);
        extend_ttl_for_existing_key(&env, &snap_key);

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("anl_rec")),
            AnalyticsRecordedEvent {
                agent_id,
                success,
                response_time,
                earnings,
            },
        );

        Ok(())
    }

    /// Get aggregated analytics for an agent.
    pub fn get_analytics(env: Env, agent_id: Symbol) -> AgentMetrics {
        let key = DataKey::AgentMetrics(agent_id.clone());
        env.storage()
            .persistent()
            .get(&key)
            .unwrap_or(AgentMetrics {
                agent_id,
                max_response_time: 0,
                min_uptime: 0,
                min_quality_score: 0,
                sla_created_at: 0,
                total_checks: 0,
                violations: 0,
                last_check_at: 0,
                total_tasks: 0,
                successful_tasks: 0,
                failed_tasks: 0,
                total_earnings: 0,
                avg_response_time: 0,
                last_updated: 0,
            })
    }

    /// Get top N agents by a configurable metric.
    pub fn get_leaderboard(env: Env, metric: Symbol, limit: u32) -> Vec<LeaderboardEntry> {
        // AUTH_PERMISSIONLESS: read-only leaderboard view over public metrics.
        let tasks_sym = Symbol::new(&env, "total_tasks");
        let earnings_sym = Symbol::new(&env, "total_earnings");
        let success_sym = Symbol::new(&env, "successful_tasks");

        let agent_ids: Vec<Symbol> =
            if metric == tasks_sym || metric == earnings_sym || metric == success_sym {
                let total = get_registration_sequence(&env);
                let mut all_ids = Vec::new(&env);
                for idx in 0..total {
                    let index_key = DataKey::AgentByIndex(idx);
                    if let Some(id) = env.storage().persistent().get::<_, Symbol>(&index_key) {
                        all_ids.push_back(id);
                    }
                }
                all_ids
            } else {
                let cap_key = DataKey::CapabilityIndex(metric.clone());
                env.storage()
                    .persistent()
                    .get(&cap_key)
                    .unwrap_or_else(|| Vec::new(&env))
            };

        let mut entries: Vec<LeaderboardEntry> = Vec::new(&env);

        for id in agent_ids.iter() {
            let metrics_key = DataKey::AgentMetrics(id.clone());
            if let Some(metrics) = env
                .storage()
                .persistent()
                .get::<_, AgentMetrics>(&metrics_key)
            {
                let metric_value = if metric == tasks_sym {
                    metrics.total_tasks
                } else if metric == earnings_sym {
                    metrics.total_earnings as u64
                } else if metric == success_sym {
                    metrics.successful_tasks
                } else {
                    metrics.total_tasks
                };

                entries.push_back(LeaderboardEntry {
                    agent_id: id,
                    metric_value,
                });
            }
        }

        // Sort descending by metric_value
        let mut i = 0;
        while i < entries.len() {
            let mut j = i + 1;
            let mut max_idx = i;
            while j < entries.len() {
                if entries.get(j).unwrap().metric_value > entries.get(max_idx).unwrap().metric_value
                {
                    max_idx = j;
                }
                j += 1;
            }
            if max_idx != i {
                let temp_i = entries.get(i).unwrap();
                let temp_max = entries.get(max_idx).unwrap();
                entries.set(i, temp_max);
                entries.set(max_idx, temp_i);
            }
            i += 1;
        }

        // Truncate to limit
        let mut result: Vec<LeaderboardEntry> = Vec::new(&env);
        for i in 0..entries.len().min(limit) {
            result.push_back(entries.get(i).unwrap());
        }

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("lb_upd")),
            LeaderboardUpdatedEvent {
                metric,
                top_count: result.len(),
            },
        );

        result
    }

    // ── SLA Enforcement ────────────────────────────────────────────────────

    /// Set SLA terms for an agent.
    pub fn set_sla(
        env: Env,
        agent_id: Symbol,
        max_response_time: u32,
        min_uptime: u32,
        min_quality_score: u32,
    ) -> Result<(), Error> {
        // Verify agent exists
        let agent_key = DataKey::Agent(agent_id.clone());
        if !env.storage().persistent().has(&agent_key) {
            return Err(Error::NotFound);
        }

        // Verify agent owner auth
        let record: AgentRecord = env
            .storage()
            .persistent()
            .get(&agent_key)
            .ok_or(Error::NotFound)?;
        record.owner.require_auth();

        if max_response_time == 0 || min_uptime > 100 || min_quality_score > 100 {
            return Err(Error::InvalidSla);
        }

        let metrics_key = DataKey::AgentMetrics(agent_id.clone());
        let mut metrics = if let Some(m) = env
            .storage()
            .persistent()
            .get::<_, AgentMetrics>(&metrics_key)
        {
            if m.max_response_time > 0 {
                return Err(Error::SlaAlreadyExists);
            }
            m
        } else {
            AgentMetrics {
                agent_id: agent_id.clone(),
                max_response_time: 0,
                min_uptime: 0,
                min_quality_score: 0,
                sla_created_at: 0,
                total_checks: 0,
                violations: 0,
                last_check_at: 0,
                total_tasks: 0,
                successful_tasks: 0,
                failed_tasks: 0,
                total_earnings: 0,
                avg_response_time: 0,
                last_updated: 0,
            }
        };

        metrics.max_response_time = max_response_time;
        metrics.min_uptime = min_uptime;
        metrics.min_quality_score = min_quality_score;
        metrics.sla_created_at = env.ledger().sequence() as u64;

        env.storage().persistent().set(&metrics_key, &metrics);
        extend_ttl_for_existing_key(&env, &metrics_key);

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("sla_set")),
            SlaSetEvent {
                agent_id,
                max_response_time,
                min_uptime,
                min_quality_score,
            },
        );

        Ok(())
    }

    /// Check SLA compliance for an agent and apply penalties/bonuses.
    pub fn check_sla_compliance(
        env: Env,
        caller: Address,
        agent_id: Symbol,
        actual_response_time: u32,
        actual_uptime: u32,
        actual_quality: u32,
    ) -> Result<bool, Error> {
        require_coordinator_or_admin(&env, &caller)?;
        let metrics_key = DataKey::AgentMetrics(agent_id.clone());
        let mut metrics: AgentMetrics = env
            .storage()
            .persistent()
            .get(&metrics_key)
            .ok_or(Error::SlaNotFound)?;

        if metrics.max_response_time == 0 {
            return Err(Error::SlaNotFound);
        }

        metrics.total_checks += 1;
        metrics.last_check_at = env.ledger().sequence() as u64;

        let mut compliant = true;
        let mut violation_type: Option<u32> = None;

        // Check response time
        if actual_response_time > metrics.max_response_time {
            compliant = false;
            violation_type = Some(0);
        }

        // Check uptime
        if actual_uptime < metrics.min_uptime {
            compliant = false;
            if violation_type.is_none() {
                violation_type = Some(1);
            }
        }

        // Check quality
        if actual_quality < metrics.min_quality_score {
            compliant = false;
            if violation_type.is_none() {
                violation_type = Some(2);
            }
        }

        if !compliant {
            metrics.violations += 1;

            // Record violation
            let violation_count_key = DataKey::SlaViolationCount(agent_id.clone());
            let v_count: u64 = env
                .storage()
                .persistent()
                .get(&violation_count_key)
                .unwrap_or(0);

            let violation = SlaViolation {
                agent_id: agent_id.clone(),
                violation_type: violation_type.unwrap(),
                detected_at: env.ledger().sequence() as u64,
                penalty_applied: true,
            };
            let v_key = DataKey::SlaViolation(agent_id.clone(), v_count);
            env.storage().persistent().set(&v_key, &violation);
            env.storage()
                .persistent()
                .set(&violation_count_key, &(v_count + 1));
            extend_ttl_for_existing_key(&env, &v_key);

            // Apply penalty: slash 10% of bond
            let agent_key = DataKey::Agent(agent_id.clone());
            let mut record: AgentRecord = env
                .storage()
                .persistent()
                .get(&agent_key)
                .ok_or(Error::NotFound)?;

            let penalty = record.bond_amount * SLA_PENALTY_PERCENT / 100;
            if penalty > 0 {
                let remaining = if penalty >= record.bond_amount {
                    0_i128
                } else {
                    record.bond_amount - penalty
                };
                record.bond_amount = remaining;
                env.storage().persistent().set(&agent_key, &record);
                extend_ttl_for_existing_key(&env, &agent_key);

                env.events().publish(
                    (symbol_short!("registry"), symbol_short!("sla_viol")),
                    SlaViolationDetectedEvent {
                        agent_id: agent_id.clone(),
                        violation_type: violation_type.unwrap(),
                        penalty_stroops: penalty,
                    },
                );
            }
        } else {
            // Bonus: reputation boost for consistently exceeding SLA
            // Award bonus after 10 consecutive compliant checks
            if metrics.total_checks >= 10 && metrics.violations == 0 {
                env.events().publish(
                    (symbol_short!("registry"), symbol_short!("sla_bonus")),
                    SlaBonusAwardedEvent {
                        agent_id,
                        reputation_boost: SLA_BONUS_REPUTATION_BOOST,
                    },
                );
            }
        }

        env.storage().persistent().set(&metrics_key, &metrics);
        extend_ttl_for_existing_key(&env, &metrics_key);

        Ok(compliant)
    }

    /// Get SLA status and compliance percentage for an agent.
    pub fn get_sla_status(env: Env, agent_id: Symbol) -> Option<(AgentMetrics, u32)> {
        let metrics_key = DataKey::AgentMetrics(agent_id.clone());
        let metrics: AgentMetrics = env.storage().persistent().get(&metrics_key)?;

        if metrics.max_response_time == 0 {
            return None;
        }

        let compliance = if metrics.total_checks == 0 {
            100u32
        } else {
            let compliant_checks = metrics.total_checks - metrics.violations;
            ((compliant_checks * 100) / metrics.total_checks) as u32
        };

        Some((metrics, compliance))
    }

    // ── On-chain reputation (issue #244) ─────────────────────────────────────

    /// Designate the coordinator worker authorized to post reputation updates.
    /// Admin-only; the admin remains authorized as a fallback so automation
    /// never needs master admin keys, but admin access is never locked out.
    pub fn set_coordinator(env: Env, coordinator: Address) -> Result<(), Error> {
        require_admin(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::Coordinator, &coordinator);
        Ok(())
    }

    /// Return the configured coordinator, if any.
    pub fn get_coordinator(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::Coordinator)
    }

    /// Add an outcome reporter. The instance allowlist is deliberately bounded.
    pub fn add_authorized_caller(env: Env, caller: Address) -> Result<(), Error> {
        require_admin(&env)?;
        let mut callers: Vec<Address> = env
            .storage()
            .instance()
            .get(&DataKey::AuthorizedCallers)
            .unwrap_or(Vec::new(&env));
        if callers.contains(&caller) {
            return Err(Error::AlreadyExists);
        }
        if callers.len() >= 16 {
            return Err(Error::InvalidRecord);
        }
        callers.push_back(caller.clone());
        env.storage()
            .instance()
            .set(&DataKey::AuthorizedCallers, &callers);
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("auth_add")),
            caller,
        );
        Ok(())
    }

    pub fn remove_authorized_caller(env: Env, caller: Address) -> Result<(), Error> {
        require_admin(&env)?;
        let callers: Vec<Address> = env
            .storage()
            .instance()
            .get(&DataKey::AuthorizedCallers)
            .unwrap_or(Vec::new(&env));
        let mut next = Vec::new(&env);
        let mut found = false;
        for authorized in callers.iter() {
            if authorized == caller {
                found = true;
            } else {
                next.push_back(authorized);
            }
        }
        if !found {
            return Err(Error::NotFound);
        }
        env.storage()
            .instance()
            .set(&DataKey::AuthorizedCallers, &next);
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("auth_rem")),
            caller,
        );
        Ok(())
    }

    pub fn is_authorized_caller(env: Env, caller: Address) -> bool {
        env.storage()
            .instance()
            .get::<_, Vec<Address>>(&DataKey::AuthorizedCallers)
            .map(|callers| callers.contains(&caller))
            .unwrap_or(false)
    }

    /// Record an idempotent task outcome. `score_delta` uses the registry's
    /// fixed-point score units; failed tasks cannot increase the score.
    pub fn record_task_outcome(
        env: Env,
        caller: Address,
        agent_id: Symbol,
        success: bool,
        score_delta: i32,
        task_id: Symbol,
    ) -> Result<(), Error> {
        require_not_paused(&env)?;
        caller.require_auth();
        let callers: Vec<Address> = env
            .storage()
            .instance()
            .get(&DataKey::AuthorizedCallers)
            .unwrap_or(Vec::new(&env));
        if !callers.contains(&caller) {
            return Err(Error::Unauthorized);
        }
        let outcome_key = DataKey::TaskOutcome(task_id.clone());
        if env.storage().persistent().has(&outcome_key) {
            return Err(Error::AlreadyExists);
        }
        if !env
            .storage()
            .persistent()
            .has(&DataKey::Agent(agent_id.clone()))
        {
            return Err(Error::NotFound);
        }
        let key = DataKey::Reputation(agent_id.clone());
        let mut reputation: ReputationScore =
            env.storage()
                .persistent()
                .get(&key)
                .unwrap_or(ReputationScore {
                    agent_id: agent_id.clone(),
                    score: 0,
                    last_updated: env.ledger().timestamp(),
                });
        let delta = if success {
            score_delta
        } else {
            score_delta.min(0)
        };
        reputation.score = if delta >= 0 {
            reputation
                .score
                .saturating_add(delta as u64)
                .min(REPUTATION_SCALE)
        } else {
            reputation.score.saturating_sub(delta.unsigned_abs() as u64)
        };
        reputation.last_updated = env.ledger().timestamp();
        env.storage().persistent().set(&key, &reputation);
        env.storage().persistent().set(&outcome_key, &true);
        extend_ttl_for_existing_key(&env, &key);
        extend_ttl_for_existing_key(&env, &outcome_key);
        env.events().publish(
            (symbol_short!("registry"), symbol_short!("rep_upd")),
            ReputationUpdated {
                agent_id,
                score: reputation.score,
                updated_at: reputation.last_updated,
            },
        );
        Ok(())
    }

    /// Update the decay schedule. `epoch_secs` must be > 0 and
    /// `decay_pct` must be ≤ 100; anything else is `InvalidConfig`.
    pub fn set_reputation_config(env: Env, decay_pct: u32, epoch_secs: u64) -> Result<(), Error> {
        require_admin(&env)?;
        if epoch_secs == 0 || decay_pct > MAX_REPUTATION_INPUT {
            return Err(Error::InvalidConfig);
        }
        env.storage().instance().set(
            &DataKey::ReputationConfig,
            &ReputationConfig {
                decay_pct,
                epoch_secs,
            },
        );
        Ok(())
    }

    /// Return the active decay schedule (defaults: 5% per weekly epoch).
    pub fn get_reputation_config(env: Env) -> ReputationConfig {
        reputation_config(&env)
    }

    /// Score an agent after task completion. Callable by the coordinator (or
    /// admin fallback). The agent must be registered; component scores are
    /// clamped to [0, 100] and combined 40/30/20/10 into fixed-point.
    pub fn update_reputation(
        env: Env,
        caller: Address,
        agent_id: Symbol,
        input: ReputationInput,
    ) -> Result<u64, Error> {
        require_not_paused(&env)?;
        require_coordinator_or_admin(&env, &caller)?;
        if !env
            .storage()
            .persistent()
            .has(&DataKey::Agent(agent_id.clone()))
        {
            return Err(Error::NotFound);
        }

        let score = reputation_score_fp(&input);
        let now = env.ledger().timestamp();
        let key = DataKey::Reputation(agent_id.clone());
        env.storage().persistent().set(
            &key,
            &ReputationScore {
                agent_id: agent_id.clone(),
                score,
                last_updated: now,
            },
        );
        extend_ttl_for_existing_key(&env, &key);

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("rep_upd")),
            ReputationUpdated {
                agent_id,
                score,
                updated_at: now,
            },
        );

        Ok(score)
    }

    /// Return the current score with its last-update timestamp, applying lazy
    /// decay for whole elapsed epochs. Decay is computed on read (no timer);
    /// when epochs elapsed, the record is written back and `ReputationDecayed`
    /// is emitted. Unknown agents are `NotFound`; registered agents without a
    /// record yet report a zero score stamped at `now`.
    pub fn get_reputation(env: Env, agent_id: Symbol) -> Result<ReputationScore, Error> {
        if !env
            .storage()
            .persistent()
            .has(&DataKey::Agent(agent_id.clone()))
        {
            return Err(Error::NotFound);
        }

        let key = DataKey::Reputation(agent_id.clone());
        let now = env.ledger().timestamp();
        let mut record: ReputationScore =
            env.storage()
                .persistent()
                .get(&key)
                .unwrap_or(ReputationScore {
                    agent_id: agent_id.clone(),
                    score: 0,
                    last_updated: now,
                });

        let config = reputation_config(&env);
        let (decayed, advanced, epochs) =
            apply_reputation_decay(record.score, record.last_updated, now, &config);
        if epochs > 0 {
            let old_score = record.score;
            record.score = decayed;
            record.last_updated = advanced;
            env.storage().persistent().set(&key, &record);
            extend_ttl_for_existing_key(&env, &key);

            env.events().publish(
                (symbol_short!("registry"), symbol_short!("rep_dec")),
                ReputationDecayed {
                    agent_id: agent_id.clone(),
                    old_score,
                    new_score: decayed,
                    epochs,
                },
            );
        }

        Ok(record)
    }

    /// Score multiple agents atomically. The whole batch is validated (every
    /// agent registered) before any write commits; any failure aborts all
    /// writes while still reporting per-item results.
    pub fn batch_update_reputation(
        env: Env,
        caller: Address,
        updates: Vec<ReputationUpdate>,
    ) -> Vec<BatchResult> {
        let mut results: Vec<BatchResult> = Vec::new(&env);

        if require_not_paused(&env).is_err() {
            for _ in 0..updates.len() {
                results.push_back(BatchResult::Err(Error::ContractPaused as u32));
            }
            return results;
        }

        // Single caller: authorize exactly once.
        if require_coordinator_or_admin(&env, &caller).is_err() {
            for _ in 0..updates.len() {
                results.push_back(BatchResult::Err(Error::Unauthorized as u32));
            }
            return results;
        }

        // ── Phase 1: validate everything ─────────────────────────────────────
        let mut all_ok = true;
        for i in 0..updates.len() {
            let update = updates.get(i).unwrap();
            if env
                .storage()
                .persistent()
                .has(&DataKey::Agent(update.agent_id.clone()))
            {
                results.push_back(BatchResult::Ok(update.agent_id.clone()));
            } else {
                results.push_back(BatchResult::Err(Error::NotFound as u32));
                all_ok = false;
            }
        }

        if !all_ok || updates.is_empty() {
            return results;
        }

        // ── Phase 2: commit ──────────────────────────────────────────────────
        let now = env.ledger().timestamp();
        let mut ttl_keys: Vec<DataKey> = Vec::new(&env);
        for i in 0..updates.len() {
            let update = updates.get(i).unwrap();
            let score = reputation_score_fp(&update.input);
            let key = DataKey::Reputation(update.agent_id.clone());
            env.storage().persistent().set(
                &key,
                &ReputationScore {
                    agent_id: update.agent_id.clone(),
                    score,
                    last_updated: now,
                },
            );
            ttl_keys.push_back(key);

            env.events().publish(
                (symbol_short!("registry"), symbol_short!("rep_upd")),
                ReputationUpdated {
                    agent_id: update.agent_id.clone(),
                    score,
                    updated_at: now,
                },
            );
        }
        extend_ttl_batch_existing(&env, &ttl_keys);

        results
    }

    // ── Cross-chain identity bridging (issue #259) ───────────────────────────

    /// Mint a time-limited proof that `agent_id` is controlled by
    /// `stellar_pubkey`, for use on `target_chain`.
    ///
    /// The agent's registered owner must authorise the call, and `signature`
    /// must be `stellar_pubkey`'s ed25519 signature over the canonical message
    /// described in `bridge::canonical_message`. Supplying `0` for `ttl_secs`
    /// uses the 24-hour default; the ceiling is 30 days.
    ///
    /// Re-bridging the same agent to the same chain replaces the previous
    /// proof, which is how a proof is rotated.
    pub fn bridge_identity(
        env: Env,
        agent_id: Symbol,
        stellar_pubkey: BytesN<32>,
        target_chain: TargetChain,
        ttl_secs: u64,
        signature: BytesN<64>,
    ) -> Result<BridgeProof, Error> {
        require_not_paused(&env)?;
        require_not_frozen(&env, &agent_id)?;

        let record: AgentRecord = env
            .storage()
            .persistent()
            .get(&DataKey::Agent(agent_id.clone()))
            .ok_or(Error::NotFound)?;
        record.owner.require_auth();

        let proof = bridge::issue(
            &env,
            agent_id.clone(),
            stellar_pubkey,
            target_chain,
            ttl_secs,
            signature,
        )?;

        audit::record(
            &env,
            &record.owner,
            symbol_short!("bridge"),
            Some(agent_id),
            0,
        );

        Ok(proof)
    }

    /// Check a presented bridge proof against the registry's record.
    ///
    /// Returns `Ok(())` only when the proof matches field for field and has not
    /// expired. Every attempt, successful or not, emits a
    /// `BridgeProofVerifiedEvent`.
    pub fn verify_bridge_proof(env: Env, proof: BridgeProof) -> Result<(), Error> {
        bridge::verify(&env, &proof)
    }

    /// Read the stored bridge proof for an agent and chain, if any.
    pub fn get_bridge_proof(
        env: Env,
        agent_id: Symbol,
        target_chain: TargetChain,
    ) -> Option<BridgeProof> {
        bridge::get(&env, agent_id, target_chain)
    }

    /// Revoke a bridge proof before its expiry.
    ///
    /// `caller` must be either the agent's owner or the registry admin; the
    /// admin is allowed so a compromised agent key cannot strand a live proof.
    /// Soroban cannot attempt an authorisation and fall back, so the caller is
    /// named explicitly and checked before `require_auth`.
    ///
    /// This only clears the registry's record: a verifier checking the
    /// signature offline cannot learn about the revocation, which is why proof
    /// lifetimes are capped at `bridge::MAX_BRIDGE_TTL_SECS`.
    pub fn revoke_bridge_proof(
        env: Env,
        caller: Address,
        agent_id: Symbol,
        target_chain: TargetChain,
    ) -> Result<(), Error> {
        let record: AgentRecord = env
            .storage()
            .persistent()
            .get(&DataKey::Agent(agent_id.clone()))
            .ok_or(Error::NotFound)?;

        let is_admin = env
            .storage()
            .instance()
            .get::<DataKey, Address>(&DataKey::Admin)
            .is_some_and(|admin| admin == caller);

        if caller != record.owner && !is_admin {
            return Err(Error::Unauthorized);
        }
        caller.require_auth();

        bridge::revoke(&env, agent_id.clone(), target_chain, caller.clone())?;
        audit::record(&env, &caller, symbol_short!("unbridge"), Some(agent_id), 0);
        Ok(())
    }

    // ── Security audit trail (issue #261) ────────────────────────────────────

    /// Read a page of audit entries, newest first.
    ///
    /// Pass `None` for `before_seq` to start at the newest entry, then the
    /// returned `next_cursor` to continue. `limit` of `0` uses the default page
    /// size; anything above `MAX_AUDIT_PAGE_SIZE` is rejected.
    pub fn get_audit_log(
        env: Env,
        before_seq: Option<u64>,
        limit: u32,
    ) -> Result<AuditPage, Error> {
        audit::page(&env, before_seq, limit)
    }

    /// Total audit entries ever written, including any whose TTL has lapsed.
    pub fn get_audit_total(env: Env) -> u64 {
        audit::audit_total(&env)
    }

    /// Current audit thresholds.
    pub fn get_audit_config(env: Env) -> AuditConfig {
        audit::audit_config(&env)
    }

    /// Replace the audit thresholds. Admin only.
    pub fn set_audit_config(env: Env, config: AuditConfig) -> Result<(), Error> {
        let admin = require_admin(&env)?;
        audit::set_config(&env, config)?;
        audit::record(&env, &admin, symbol_short!("auditcfg"), None, 0);
        Ok(())
    }

    /// Map a raw error code from any ai-net contract to its standardized
    /// [`CommonExitCode`] equivalent.
    ///
    /// This is the single entry-point for cross-contract error interpretation.
    /// Callers pass the raw `u32` error code returned by any contract call and
    /// receive the standardized [`CommonExitCode`] if the code falls within the
    /// reserved common range (1..=15), or `None` if it is contract-specific.
    ///
    /// ```text
    /// // Off-chain usage:
    /// let result = registry.error_mapper(raw_error_code);
    /// match result {
    ///     Some(CommonExitCode::NotFound) => { /* handle */ }
    ///     Some(CommonExitCode::Unauthorized) => { /* handle */ }
    ///     None => { /* contract-specific code, inspect locally */ }
    /// }
    /// ```
    pub fn error_mapper(_env: Env, raw_code: u32) -> Option<CommonExitCode> {
        shared_exit_codes::CommonExitCode::from_raw(raw_code)
    }

    // ─── Agent Capability Versioning (issue #243) ────────────────────────────

    /// Parse a semver string `"major.minor.patch"` into an [`AgentVersion`].
    ///
    /// Returns `Err(Error::InvalidVersion)` if the string is not exactly three
    /// dot-separated non-negative integers.
    fn parse_version(_env: &Env, version_str: &soroban_sdk::String) -> Result<AgentVersion, Error> {
        let len = version_str.len();
        // Minimum: "0.0.0" = 5 chars; maximum: guard against runaway input.
        if len < 5 || len > 32 {
            return Err(Error::InvalidVersion);
        }

        let mut parts: [u32; 3] = [0, 0, 0];
        let mut part_idx: usize = 0;
        let mut digit_seen = false;

        // Copy into a fixed-size on-stack buffer to avoid Bytes allocation.
        let mut buf = [0u8; 32];
        version_str.copy_into_slice(&mut buf[..len as usize]);

        let mut i: usize = 0;
        while i < len as usize {
            let b = buf[i];
            i += 1;
            if b == b'.' {
                if !digit_seen || part_idx >= 2 {
                    return Err(Error::InvalidVersion);
                }
                part_idx += 1;
                digit_seen = false;
            } else if b >= b'0' && b <= b'9' {
                let digit = (b - b'0') as u32;
                parts[part_idx] = parts[part_idx]
                    .checked_mul(10)
                    .and_then(|v| v.checked_add(digit))
                    .ok_or(Error::InvalidVersion)?;
                digit_seen = true;
            } else {
                return Err(Error::InvalidVersion);
            }
        }

        if part_idx != 2 || !digit_seen {
            return Err(Error::InvalidVersion);
        }

        Ok(AgentVersion {
            major: parts[0],
            minor: parts[1],
            patch: parts[2],
        })
    }

    /// Compare two [`AgentVersion`]s: returns `true` when `a < b`.
    fn version_lt(a: &AgentVersion, b: &AgentVersion) -> bool {
        if a.major != b.major {
            return a.major < b.major;
        }
        if a.minor != b.minor {
            return a.minor < b.minor;
        }
        a.patch < b.patch
    }

    /// Publish a new capability version for an existing registered agent.
    ///
    /// - `version_str` must be `"major.minor.patch"` semver.
    /// - The new version must be strictly greater than any previously published
    ///   version (prevents version rollback).
    /// - The previous latest version (if any) is marked `superseded = true` and
    ///   an [`AgentVersionSupersededEvent`] is emitted for it.
    /// - An [`AgentVersionPublishedEvent`] is emitted for the new version.
    ///
    /// The base `AgentRecord` must already exist (registered via
    /// `register_agent`).  This function does **not** modify the base record —
    /// it creates a parallel versioned history.
    pub fn register_agent_version(
        env: Env,
        record: AgentRecord,
        version_str: soroban_sdk::String,
    ) -> Result<(), Error> {
        require_not_paused(&env)?;
        require_not_frozen(&env, &record.id)?;

        record.owner.require_auth();
        validate_record(&env, &record)?;

        // Base agent must already be registered.
        let agent_key = DataKey::Agent(record.id.clone());
        if !env.storage().persistent().has(&agent_key) {
            return Err(Error::NotFound);
        }

        let new_ver = Self::parse_version(&env, &version_str)?;

        let idx_key = DataKey::AgentVersionIndex(record.id.clone());
        let mut index: Vec<(u32, u32, u32)> = env
            .storage()
            .persistent()
            .get(&idx_key)
            .unwrap_or_else(|| Vec::new(&env));

        // Ensure the new version is strictly greater than all existing ones.
        for i in 0..index.len() {
            let (maj, min, pat) = index.get(i).unwrap();
            let existing = AgentVersion {
                major: maj,
                minor: min,
                patch: pat,
            };
            if !Self::version_lt(&existing, &new_ver) {
                // new_ver <= existing — reject to prevent rollback / duplicate.
                return Err(Error::AlreadyExists);
            }
        }

        // Mark the current latest version as superseded.
        if let Some((prev_maj, prev_min, prev_pat)) = index.last() {
            let prev_key =
                DataKey::AgentVersionRecord(record.id.clone(), prev_maj, prev_min, prev_pat);
            if let Some(mut prev_versioned) = env
                .storage()
                .persistent()
                .get::<_, VersionedAgentRecord>(&prev_key)
            {
                prev_versioned.superseded = true;
                env.storage().persistent().set(&prev_key, &prev_versioned);
                extend_ttl_for_existing_key(&env, &prev_key);

                env.events().publish(
                    (symbol_short!("registry"), symbol_short!("ver_sup")),
                    events::AgentVersionSupersededEvent {
                        agent_id: record.id.clone(),
                        major: prev_maj,
                        minor: prev_min,
                        patch: prev_pat,
                    },
                );
            }
        }

        // Store the new versioned record.
        let versioned = VersionedAgentRecord {
            record: record.clone(),
            version: new_ver.clone(),
            superseded: false,
            published_at: env.ledger().timestamp(),
        };
        let ver_key = DataKey::AgentVersionRecord(
            record.id.clone(),
            new_ver.major,
            new_ver.minor,
            new_ver.patch,
        );
        env.storage().persistent().set(&ver_key, &versioned);
        extend_ttl_for_existing_key(&env, &ver_key);

        // Append to the index.
        index.push_back((new_ver.major, new_ver.minor, new_ver.patch));
        env.storage().persistent().set(&idx_key, &index);
        extend_ttl_for_existing_key(&env, &idx_key);

        env.events().publish(
            (symbol_short!("registry"), symbol_short!("ver_pub")),
            events::AgentVersionPublishedEvent {
                agent_id: record.id.clone(),
                owner: record.owner.clone(),
                major: new_ver.major,
                minor: new_ver.minor,
                patch: new_ver.patch,
            },
        );

        Ok(())
    }

    /// Return all published versions for `agent_id`, oldest-first.
    ///
    /// Returns `Err(Error::NoVersionsFound)` when no versions have been
    /// registered via `register_agent_version`.
    pub fn get_agent_versions(env: Env, agent_id: Symbol) -> Result<AgentVersionPage, Error> {
        let idx_key = DataKey::AgentVersionIndex(agent_id.clone());
        let index: Vec<(u32, u32, u32)> = env
            .storage()
            .persistent()
            .get(&idx_key)
            .unwrap_or_else(|| Vec::new(&env));

        if index.is_empty() {
            return Err(Error::NoVersionsFound);
        }

        let mut versions: Vec<VersionedAgentRecord> = Vec::new(&env);
        let mut ttl_keys: Vec<DataKey> = Vec::new(&env);

        for i in 0..index.len() {
            let (maj, min, pat) = index.get(i).unwrap();
            let ver_key = DataKey::AgentVersionRecord(agent_id.clone(), maj, min, pat);
            if let Some(v) = env
                .storage()
                .persistent()
                .get::<_, VersionedAgentRecord>(&ver_key)
            {
                ttl_keys.push_back(ver_key);
                versions.push_back(v);
            }
        }

        extend_ttl_batch_existing(&env, &ttl_keys);

        Ok(AgentVersionPage { versions })
    }

    /// Look up agents by capability with an optional version constraint.
    ///
    /// When `version_constraint` is `None` this behaves identically to
    /// `lookup_agents`.  When a constraint is provided only the latest
    /// non-superseded version of each agent that satisfies
    /// `agent_version >= constraint` is included.
    pub fn lookup_agents_versioned(
        env: Env,
        capability: Symbol,
        version_constraint: Option<AgentVersion>,
    ) -> Vec<AgentRecord> {
        let cap_key = DataKey::CapabilityIndex(capability.clone());
        let stored_ids: Option<Vec<Symbol>> = env.storage().persistent().get(&cap_key);
        let ids = stored_ids.clone().unwrap_or_else(|| Vec::new(&env));

        if stored_ids.is_some() {
            extend_ttl_for_existing_key(&env, &cap_key);
        }

        let mut ttl_keys: Vec<DataKey> = Vec::new(&env);
        let mut records: Vec<AgentRecord> = Vec::new(&env);

        for id in ids.iter() {
            let agent_key = DataKey::Agent(id.clone());
            if let Some(record) = env.storage().persistent().get::<_, AgentRecord>(&agent_key) {
                // When no constraint is given, include every agent.
                let passes = match &version_constraint {
                    None => true,
                    Some(constraint) => {
                        // Find the latest non-superseded version for this agent.
                        let idx_key = DataKey::AgentVersionIndex(id.clone());
                        let index: Vec<(u32, u32, u32)> = env
                            .storage()
                            .persistent()
                            .get(&idx_key)
                            .unwrap_or_else(|| Vec::new(&env));

                        let mut found = false;
                        // The index is oldest-first; walk backwards for latest.
                        let mut j = index.len();
                        while j > 0 {
                            j -= 1;
                            let (maj, min, pat) = index.get(j).unwrap();
                            let ver_key = DataKey::AgentVersionRecord(id.clone(), maj, min, pat);
                            if let Some(vr) = env
                                .storage()
                                .persistent()
                                .get::<_, VersionedAgentRecord>(&ver_key)
                            {
                                if !vr.superseded {
                                    // Agent passes if its version >= constraint.
                                    found = !Self::version_lt(&vr.version, constraint);
                                    break;
                                }
                            }
                        }
                        found
                    }
                };

                if passes {
                    ttl_keys.push_back(agent_key);
                    records.push_back(record);
                }
            }
        }

        extend_ttl_batch_existing(&env, &ttl_keys);
        records
    }
}

impl gas_interface::GasEstimator for AgentRegistryContract {
    fn estimate(operation: Symbol, params: Map<Symbol, Val>) -> u64 {
        gas::estimate_shared(operation, params.len())
    }
}

fn get_metadata_u32(
    env: &Env,
    metadata: &Map<Symbol, Val>,
    key1: &Symbol,
    key2: &Symbol,
    default_val: u32,
) -> u32 {
    if let Some(val) = metadata.get(key1.clone()) {
        if let Ok(v) = u32::try_from_val(env, &val) {
            return v;
        }
    }
    if let Some(val) = metadata.get(key2.clone()) {
        if let Ok(v) = u32::try_from_val(env, &val) {
            return v;
        }
    }
    default_val
}

#[cfg(test)]
mod audit_tests;
#[cfg(test)]
mod bond_tests;
#[cfg(test)]
mod bridge_tests;
#[cfg(test)]
mod property_tests;
#[cfg(test)]
mod test;
#[cfg(test)]
mod test_multisig;
#[cfg(test)]
mod test_heartbeat;
