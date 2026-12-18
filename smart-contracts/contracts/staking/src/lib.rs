#![no_std]

//! # Agent Bond Staking Contract (#1027)
//!
//! Agents stake a bond (default 10 XLM) before they are eligible for tasks.
//! The dispute contract may slash part of a bond to the disputing party; a
//! slash that leaves the stake below the minimum suspends the agent.
//!
//! ## Lifecycle
//!
//! - `stake` – the first stake for an agent id binds it to the staking
//!   `owner`, who signs every later top-up and withdrawal. A stake that
//!   reaches the minimum makes the agent `Active` (this also re-activates a
//!   suspended agent).
//! - `initiate_unstake` – starts a 7-day notice period; the agent stops being
//!   eligible immediately.
//! - `unstake` – after the notice period, withdraws the full stake, unless the
//!   agent has an open dispute.
//!
//! ## Dispute integration
//!
//! Only the configured dispute contract may call `slash`,
//! `on_dispute_opened` and `on_dispute_closed`. It calls the latter two as
//! disputes open and resolve, which is how `unstake` knows to wait.

mod errors;
pub mod storage_keys;
mod types;

#[cfg(test)]
mod test;

pub use errors::Error;
pub use types::{DataKey, StakeRecord, StakeStatus};

use soroban_sdk::{contract, contractimpl, symbol_short, token, Address, Env, Symbol};

/// Default minimum stake: 10 XLM in stroops.
pub const DEFAULT_MIN_STAKE: i128 = 100_000_000;
/// Notice period between `initiate_unstake` and `unstake`: 7 days.
pub const UNSTAKE_NOTICE_SECS: u64 = 7 * 24 * 60 * 60;

/// Persistent entries are kept alive for ~30 days (5s ledgers) after each write.
const TTL_LEDGERS: u32 = 518_400;
const TTL_THRESHOLD: u32 = TTL_LEDGERS / 2;

#[contract]
pub struct StakingContract;

#[contractimpl]
impl StakingContract {
    /// One-time setup. `token` is the asset stakes are held in (the native
    /// XLM SAC on Stellar). The minimum stake starts at 10 XLM.
    pub fn initialize(env: Env, admin: Address, token: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage()
            .instance()
            .set(&DataKey::MinStake, &DEFAULT_MIN_STAKE);
        Ok(())
    }

    /// Set the dispute contract allowed to slash and track disputes. Admin only.
    pub fn set_dispute_contract(env: Env, dispute_contract: Address) -> Result<(), Error> {
        require_admin(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::DisputeContract, &dispute_contract);
        Ok(())
    }

    /// Change the minimum stake for future eligibility checks. Admin only.
    pub fn set_min_stake(env: Env, amount: i128) -> Result<(), Error> {
        require_admin(&env)?;
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        env.storage().instance().set(&DataKey::MinStake, &amount);
        Ok(())
    }

    pub fn get_min_stake(env: Env) -> i128 {
        min_stake(&env)
    }

    pub fn get_dispute_contract(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::DisputeContract)
    }

    /// Deposit `amount` for `agent_id`, signed by `owner`. The agent's total
    /// stake must reach the minimum, or the call fails with
    /// `InsufficientStake` and nothing is transferred.
    pub fn stake(
        env: Env,
        agent_id: Symbol,
        owner: Address,
        amount: i128,
    ) -> Result<StakeRecord, Error> {
        owner.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }

        let now = env.ledger().timestamp();
        let existing = load_stake(&env, &agent_id);
        let (current, staked_at) = match &existing {
            Some(rec) => {
                if rec.owner != owner {
                    return Err(Error::Unauthorized);
                }
                match rec.status {
                    StakeStatus::Unstaking => return Err(Error::UnstakePending),
                    StakeStatus::Withdrawn => (0, now),
                    StakeStatus::Active | StakeStatus::Suspended => (rec.amount, rec.staked_at),
                }
            }
            None => (0, now),
        };

        let total = current.checked_add(amount).ok_or(Error::InvalidAmount)?;
        if total < min_stake(&env) {
            return Err(Error::InsufficientStake);
        }

        token_client(&env).transfer(&owner, &env.current_contract_address(), &amount);

        let record = StakeRecord {
            owner: owner.clone(),
            amount: total,
            staked_at,
            unstake_initiated_at: None,
            status: StakeStatus::Active,
        };
        save_stake(&env, &agent_id, &record);
        env.events().publish(
            (symbol_short!("stake"), symbol_short!("staked")),
            (agent_id, owner, amount, total),
        );
        Ok(record)
    }

    /// Start the 7-day notice period before `unstake`. The agent is no longer
    /// eligible for tasks from this point.
    pub fn initiate_unstake(env: Env, agent_id: Symbol) -> Result<StakeRecord, Error> {
        let mut record = load_stake(&env, &agent_id).ok_or(Error::NotFound)?;
        record.owner.require_auth();
        match record.status {
            StakeStatus::Unstaking => return Err(Error::UnstakePending),
            StakeStatus::Withdrawn => return Err(Error::NothingStaked),
            StakeStatus::Active | StakeStatus::Suspended => {}
        }
        let now = env.ledger().timestamp();
        record.unstake_initiated_at = Some(now);
        record.status = StakeStatus::Unstaking;
        save_stake(&env, &agent_id, &record);
        env.events().publish(
            (symbol_short!("stake"), symbol_short!("unst_init")),
            (agent_id, now + UNSTAKE_NOTICE_SECS),
        );
        Ok(record)
    }

    /// Withdraw the full stake to its owner. Requires `initiate_unstake` at
    /// least `UNSTAKE_NOTICE_SECS` earlier and no open disputes. Returns the
    /// amount withdrawn.
    pub fn unstake(env: Env, agent_id: Symbol) -> Result<i128, Error> {
        let mut record = load_stake(&env, &agent_id).ok_or(Error::NotFound)?;
        record.owner.require_auth();
        if record.status == StakeStatus::Withdrawn {
            return Err(Error::NothingStaked);
        }
        if open_disputes(&env, &agent_id) > 0 {
            return Err(Error::AgentHasOpenDispute);
        }
        let initiated = record
            .unstake_initiated_at
            .ok_or(Error::UnstakeNoticePeriod)?;
        if env.ledger().timestamp() < initiated + UNSTAKE_NOTICE_SECS {
            return Err(Error::UnstakeNoticePeriod);
        }

        let amount = record.amount;
        if amount > 0 {
            token_client(&env).transfer(&env.current_contract_address(), &record.owner, &amount);
        }
        record.amount = 0;
        record.unstake_initiated_at = None;
        record.status = StakeStatus::Withdrawn;
        save_stake(&env, &agent_id, &record);
        env.events().publish(
            (symbol_short!("stake"), symbol_short!("unstaked")),
            (agent_id, record.owner, amount),
        );
        Ok(amount)
    }

    /// Move up to `amount` of the agent's stake to `recipient`. Only the
    /// configured dispute contract may call this. An `Active` agent left
    /// below the minimum becomes `Suspended`. Returns the amount slashed,
    /// which is less than `amount` when the stake is smaller.
    pub fn slash(
        env: Env,
        agent_id: Symbol,
        amount: i128,
        recipient: Address,
    ) -> Result<i128, Error> {
        require_dispute_contract(&env)?;
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut record = load_stake(&env, &agent_id).ok_or(Error::NotFound)?;
        let slashed = amount.min(record.amount);
        if slashed > 0 {
            token_client(&env).transfer(&env.current_contract_address(), &recipient, &slashed);
        }
        record.amount -= slashed;
        env.events().publish(
            (symbol_short!("stake"), symbol_short!("slashed")),
            (agent_id.clone(), recipient, slashed, record.amount),
        );
        if record.status == StakeStatus::Active && record.amount < min_stake(&env) {
            record.status = StakeStatus::Suspended;
            env.events().publish(
                (symbol_short!("stake"), symbol_short!("suspended")),
                (agent_id.clone(), record.amount),
            );
        }
        save_stake(&env, &agent_id, &record);
        Ok(slashed)
    }

    /// Record that a dispute was opened against `agent_id`. Dispute contract only.
    pub fn on_dispute_opened(env: Env, agent_id: Symbol) -> Result<u32, Error> {
        require_dispute_contract(&env)?;
        let count = open_disputes(&env, &agent_id) + 1;
        set_open_disputes(&env, &agent_id, count);
        Ok(count)
    }

    /// Record that a dispute against `agent_id` was resolved. Dispute contract only.
    pub fn on_dispute_closed(env: Env, agent_id: Symbol) -> Result<u32, Error> {
        require_dispute_contract(&env)?;
        let count = open_disputes(&env, &agent_id);
        if count == 0 {
            return Err(Error::NoOpenDispute);
        }
        set_open_disputes(&env, &agent_id, count - 1);
        Ok(count - 1)
    }

    pub fn get_stake(env: Env, agent_id: Symbol) -> Result<StakeRecord, Error> {
        load_stake(&env, &agent_id).ok_or(Error::NotFound)
    }

    pub fn get_open_disputes(env: Env, agent_id: Symbol) -> u32 {
        open_disputes(&env, &agent_id)
    }

    /// `true` iff the agent is `Active` and holds at least the minimum stake.
    pub fn is_eligible(env: Env, agent_id: Symbol) -> bool {
        match load_stake(&env, &agent_id) {
            Some(rec) => rec.status == StakeStatus::Active && rec.amount >= min_stake(&env),
            None => false,
        }
    }
}

fn require_admin(env: &Env) -> Result<(), Error> {
    let admin: Address = env
        .storage()
        .instance()
        .get(&DataKey::Admin)
        .ok_or(Error::NotInitialized)?;
    admin.require_auth();
    Ok(())
}

fn require_dispute_contract(env: &Env) -> Result<(), Error> {
    let dispute: Address = env
        .storage()
        .instance()
        .get(&DataKey::DisputeContract)
        .ok_or(Error::DisputeContractNotSet)?;
    // Satisfied only when the dispute contract itself is the invoker.
    dispute.require_auth();
    Ok(())
}

fn min_stake(env: &Env) -> i128 {
    env.storage()
        .instance()
        .get(&DataKey::MinStake)
        .unwrap_or(DEFAULT_MIN_STAKE)
}

fn token_client(env: &Env) -> token::Client<'_> {
    let token: Address = env
        .storage()
        .instance()
        .get(&DataKey::Token)
        .expect("initialized");
    token::Client::new(env, &token)
}

fn load_stake(env: &Env, agent_id: &Symbol) -> Option<StakeRecord> {
    env.storage()
        .persistent()
        .get(&DataKey::Stake(agent_id.clone()))
}

fn save_stake(env: &Env, agent_id: &Symbol, record: &StakeRecord) {
    let key = DataKey::Stake(agent_id.clone());
    env.storage().persistent().set(&key, record);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_LEDGERS);
}

fn open_disputes(env: &Env, agent_id: &Symbol) -> u32 {
    env.storage()
        .persistent()
        .get(&DataKey::OpenDisputes(agent_id.clone()))
        .unwrap_or(0)
}

fn set_open_disputes(env: &Env, agent_id: &Symbol, count: u32) {
    let key = DataKey::OpenDisputes(agent_id.clone());
    if count == 0 {
        env.storage().persistent().remove(&key);
    } else {
        env.storage().persistent().set(&key, &count);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_LEDGERS);
    }
}
