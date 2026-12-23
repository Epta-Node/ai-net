#![no_std]

//! # Dispute Contract (#1026)
//!
//! Holds a task's payment in a time-locked escrow so the task submitter can
//! dispute low-quality or incorrect work before the agent is paid.
//!
//! ## Flow
//!
//! 1. `create_escrow` – the submitter (payer) deposits the payment. It can be
//!    disputed for 48 hours.
//! 2. Without a dispute, `release_escrow` pays the agent once that window has
//!    passed (or earlier, if the payer signs).
//! 3. `open_dispute` – within the window, the payer files a claim with the
//!    SHA-256 of an off-chain reason. This freezes the escrow and starts a
//!    48-hour arbitration window.
//! 4. `vote` – each of the three arbitrators fixed at initialization may vote
//!    once, `Uphold` or `Reject`.
//! 5. `resolve` – as soon as one verdict has two votes, or once the
//!    arbitration window has passed. `Uphold` claws the payment back to the
//!    claimant; `Reject` releases it to the agent. If the window passes
//!    without two matching votes the claim is rejected: the claimant failed
//!    to convince a majority.
//!
//! ## Staking integration (#1027)
//!
//! When the admin links a staking contract, opening and resolving a dispute
//! are reported to it (so the agent cannot withdraw its bond mid-dispute),
//! and an upheld dispute slashes the configured amount of the agent's bond to
//! the claimant. A failed slash (for example, an agent that never staked)
//! does not block the clawback.

mod errors;
pub mod storage_keys;
mod types;

#[cfg(test)]
mod test;

pub use errors::Error;
pub use types::{
    DataKey, DisputeRecord, DisputeStatus, DisputeVerdict, Escrow, EscrowStatus, StakingConfig,
};

use soroban_sdk::{
    contract, contractclient, contractimpl, symbol_short, token, Address, BytesN, Env, Symbol, Vec,
};

/// How long after escrow creation a dispute may be opened: 48 hours.
pub const DISPUTE_WINDOW_SECS: u64 = 48 * 60 * 60;
/// How long arbitrators have to vote once a dispute is opened: 48 hours.
pub const ARBITRATION_WINDOW_SECS: u64 = 48 * 60 * 60;
/// Size of the arbitrator set.
pub const ARBITRATOR_COUNT: u32 = 3;
/// Matching votes needed to decide a dispute (2-of-3).
pub const VOTES_TO_DECIDE: u32 = 2;

/// Persistent entries are kept alive for ~30 days (5s ledgers) after each write.
const TTL_LEDGERS: u32 = 518_400;
const TTL_THRESHOLD: u32 = TTL_LEDGERS / 2;

/// The part of the staking contract this contract calls.
#[contractclient(name = "StakingClient")]
pub trait StakingInterface {
    fn slash(env: Env, agent_id: Symbol, amount: i128, recipient: Address) -> i128;
    fn on_dispute_opened(env: Env, agent_id: Symbol) -> u32;
    fn on_dispute_closed(env: Env, agent_id: Symbol) -> u32;
}

#[contract]
pub struct DisputeContract;

#[contractimpl]
impl DisputeContract {
    /// One-time setup with exactly three distinct arbitrators. The arbitrator
    /// set cannot be changed afterwards.
    pub fn initialize(env: Env, admin: Address, arbitrators: Vec<Address>) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        admin.require_auth();
        if arbitrators.len() != ARBITRATOR_COUNT {
            return Err(Error::InvalidArbitrators);
        }
        for i in 0..arbitrators.len() {
            for j in (i + 1)..arbitrators.len() {
                if arbitrators.get_unchecked(i) == arbitrators.get_unchecked(j) {
                    return Err(Error::InvalidArbitrators);
                }
            }
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::Arbitrators, &arbitrators);
        Ok(())
    }

    /// Link a staking contract. `slash_amount` (≥ 0) of the agent's bond is
    /// slashed to the claimant when a dispute is upheld. Admin only.
    pub fn set_staking(env: Env, staking: Address, slash_amount: i128) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)?;
        admin.require_auth();
        if slash_amount < 0 {
            return Err(Error::InvalidSlashAmount);
        }
        env.storage().instance().set(
            &DataKey::Staking,
            &StakingConfig {
                contract: staking,
                slash_amount,
            },
        );
        Ok(())
    }

    pub fn get_staking(env: Env) -> Option<StakingConfig> {
        env.storage().instance().get(&DataKey::Staking)
    }

    pub fn get_arbitrators(env: Env) -> Result<Vec<Address>, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Arbitrators)
            .ok_or(Error::NotInitialized)
    }

    /// Deposit `amount` of `token` from `payer` as the payment for `task_id`,
    /// payable to `agent`. Opens a 48-hour dispute window.
    pub fn create_escrow(
        env: Env,
        task_id: BytesN<32>,
        payer: Address,
        agent: Address,
        agent_id: Symbol,
        token: Address,
        amount: i128,
    ) -> Result<Escrow, Error> {
        payer.require_auth();
        if !env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::NotInitialized);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let key = DataKey::Escrow(task_id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::EscrowExists);
        }
        token::Client::new(&env, &token).transfer(&payer, &env.current_contract_address(), &amount);

        let now = env.ledger().timestamp();
        let escrow = Escrow {
            payer: payer.clone(),
            agent,
            agent_id,
            token,
            amount,
            created_at: now,
            dispute_window_ends_at: now + DISPUTE_WINDOW_SECS,
            status: EscrowStatus::Held,
        };
        save(&env, &key, &escrow);
        env.events().publish(
            (symbol_short!("dispute"), symbol_short!("escrowed")),
            (task_id, payer, amount, escrow.dispute_window_ends_at),
        );
        Ok(escrow)
    }

    /// Pay an undisputed escrow to the agent. Anyone may call this once the
    /// dispute window has passed; before that, only the payer can (by
    /// accepting the work early).
    pub fn release_escrow(env: Env, task_id: BytesN<32>) -> Result<(), Error> {
        let key = DataKey::Escrow(task_id.clone());
        let mut escrow: Escrow = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NoEscrowFound)?;
        match escrow.status {
            EscrowStatus::Held => {}
            EscrowStatus::Disputed => return Err(Error::EscrowDisputed),
            EscrowStatus::Released | EscrowStatus::ClawedBack => return Err(Error::NoEscrowFound),
        }
        if env.ledger().timestamp() <= escrow.dispute_window_ends_at {
            escrow.payer.require_auth();
        }
        pay(&env, &escrow, &escrow.agent);
        escrow.status = EscrowStatus::Released;
        save(&env, &key, &escrow);
        env.events().publish(
            (symbol_short!("dispute"), symbol_short!("released")),
            (task_id, escrow.agent, escrow.amount),
        );
        Ok(())
    }

    /// File a dispute against `task_id`'s escrow. Only the payer may do so,
    /// within 48 hours of the escrow's creation. Starts a 48-hour
    /// arbitration window.
    pub fn open_dispute(
        env: Env,
        task_id: BytesN<32>,
        claimant: Address,
        reason_hash: BytesN<32>,
    ) -> Result<DisputeRecord, Error> {
        claimant.require_auth();
        let escrow_key = DataKey::Escrow(task_id.clone());
        let mut escrow: Escrow = env
            .storage()
            .persistent()
            .get(&escrow_key)
            .ok_or(Error::NoEscrowFound)?;
        match escrow.status {
            EscrowStatus::Held => {}
            EscrowStatus::Disputed => return Err(Error::DisputeAlreadyOpen),
            EscrowStatus::Released | EscrowStatus::ClawedBack => return Err(Error::NoEscrowFound),
        }
        if escrow.payer != claimant {
            return Err(Error::NotPayer);
        }
        let now = env.ledger().timestamp();
        if now > escrow.dispute_window_ends_at {
            return Err(Error::DisputeWindowClosed);
        }

        let record = DisputeRecord {
            task_id: task_id.clone(),
            claimant: claimant.clone(),
            reason_hash,
            opened_at: now,
            dispute_deadline: now + ARBITRATION_WINDOW_SECS,
            uphold_votes: 0,
            reject_votes: 0,
            voters: Vec::new(&env),
            status: DisputeStatus::Open,
        };
        escrow.status = EscrowStatus::Disputed;
        save(&env, &escrow_key, &escrow);
        save(&env, &DataKey::Dispute(task_id.clone()), &record);

        if let Some(cfg) = Self::get_staking(env.clone()) {
            StakingClient::new(&env, &cfg.contract).on_dispute_opened(&escrow.agent_id);
        }

        env.events().publish(
            (symbol_short!("dispute"), symbol_short!("opened")),
            (task_id, claimant, record.dispute_deadline),
        );
        Ok(record)
    }

    /// Cast `arbitrator`'s vote on the dispute for `task_id`. Each arbitrator
    /// votes once, before the dispute deadline.
    pub fn vote(
        env: Env,
        task_id: BytesN<32>,
        arbitrator: Address,
        verdict: DisputeVerdict,
    ) -> Result<DisputeRecord, Error> {
        arbitrator.require_auth();
        let arbitrators = Self::get_arbitrators(env.clone())?;
        if !arbitrators.contains(&arbitrator) {
            return Err(Error::NotArbitrator);
        }
        let key = DataKey::Dispute(task_id.clone());
        let mut record: DisputeRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NoDisputeFound)?;
        if record.status != DisputeStatus::Open {
            return Err(Error::DisputeResolved);
        }
        if env.ledger().timestamp() > record.dispute_deadline {
            return Err(Error::VotingClosed);
        }
        if record.voters.contains(&arbitrator) {
            return Err(Error::AlreadyVoted);
        }

        record.voters.push_back(arbitrator.clone());
        match verdict {
            DisputeVerdict::Uphold => record.uphold_votes += 1,
            DisputeVerdict::Reject => record.reject_votes += 1,
        }
        save(&env, &key, &record);
        env.events().publish(
            (symbol_short!("dispute"), symbol_short!("voted")),
            (task_id, arbitrator, verdict),
        );
        Ok(record)
    }

    /// Settle the dispute for `task_id`. Callable by anyone once a verdict
    /// has two votes or the arbitration window has passed (no majority by
    /// then means `Reject`).
    pub fn resolve(env: Env, task_id: BytesN<32>) -> Result<DisputeVerdict, Error> {
        let dispute_key = DataKey::Dispute(task_id.clone());
        let mut record: DisputeRecord = env
            .storage()
            .persistent()
            .get(&dispute_key)
            .ok_or(Error::NoDisputeFound)?;
        if record.status != DisputeStatus::Open {
            return Err(Error::DisputeResolved);
        }

        let verdict = if record.uphold_votes >= VOTES_TO_DECIDE {
            DisputeVerdict::Uphold
        } else if record.reject_votes >= VOTES_TO_DECIDE
            // No majority by the deadline: the claim was not upheld.
            || env.ledger().timestamp() > record.dispute_deadline
        {
            DisputeVerdict::Reject
        } else {
            return Err(Error::DisputeStillOpen);
        };

        let escrow_key = DataKey::Escrow(task_id.clone());
        let mut escrow: Escrow = env
            .storage()
            .persistent()
            .get(&escrow_key)
            .ok_or(Error::NoEscrowFound)?;

        let mut slashed: i128 = 0;
        match verdict {
            DisputeVerdict::Uphold => {
                pay(&env, &escrow, &record.claimant);
                escrow.status = EscrowStatus::ClawedBack;
            }
            DisputeVerdict::Reject => {
                pay(&env, &escrow, &escrow.agent);
                escrow.status = EscrowStatus::Released;
            }
        }
        record.status = match verdict {
            DisputeVerdict::Uphold => DisputeStatus::Upheld,
            DisputeVerdict::Reject => DisputeStatus::Rejected,
        };
        save(&env, &escrow_key, &escrow);
        save(&env, &dispute_key, &record);

        if let Some(cfg) = Self::get_staking(env.clone()) {
            let staking = StakingClient::new(&env, &cfg.contract);
            if verdict == DisputeVerdict::Uphold && cfg.slash_amount > 0 {
                if let Ok(Ok(amount)) =
                    staking.try_slash(&escrow.agent_id, &cfg.slash_amount, &record.claimant)
                {
                    slashed = amount;
                }
            }
            // Ignore a failure here too: the funds are already settled.
            let _ = staking.try_on_dispute_closed(&escrow.agent_id);
        }

        env.events().publish(
            (symbol_short!("dispute"), symbol_short!("resolved")),
            (task_id, verdict, escrow.amount, slashed),
        );
        Ok(verdict)
    }

    pub fn get_dispute(env: Env, task_id: BytesN<32>) -> Result<DisputeRecord, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Dispute(task_id))
            .ok_or(Error::NoDisputeFound)
    }

    pub fn get_escrow(env: Env, task_id: BytesN<32>) -> Result<Escrow, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Escrow(task_id))
            .ok_or(Error::NoEscrowFound)
    }
}

fn pay(env: &Env, escrow: &Escrow, to: &Address) {
    token::Client::new(env, &escrow.token).transfer(
        &env.current_contract_address(),
        to,
        &escrow.amount,
    );
}

fn save<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &DataKey, value: &V) {
    env.storage().persistent().set(key, value);
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_LEDGERS);
}
