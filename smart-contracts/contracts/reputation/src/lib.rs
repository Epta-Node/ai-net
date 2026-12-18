#![no_std]

//! # Reputation Contract (#1025)
//!
//! Tamper-evident, on-chain agent reputation. Every task outcome reported by a
//! registered Coordinator moves the agent's score:
//!
//! - success: `+quality_score` (0–100)
//! - failure: `-25`
//!
//! and the score is always kept within `[0, 1000]`.
//!
//! Each `(agent_id, task_id)` pair can be recorded once, so a replayed or
//! duplicated report cannot inflate a score.
//!
//! ## Leaderboard
//!
//! The contract keeps a bounded, sorted top-[`MAX_LEADERBOARD`] list that is
//! updated on every write, so `get_leaderboard` is a single storage read and
//! never scans the agent set. The trade-off: a listed agent whose score drops
//! keeps its place (re-sorted) until something outranks it, so an unlisted
//! agent that now has a higher score only takes that place the next time its
//! own score changes.

mod errors;
pub mod storage_keys;
mod types;

#[cfg(test)]
mod test;

pub use errors::Error;
pub use types::{DataKey, LeaderboardEntry, ReputationRecord};

use soroban_sdk::{contract, contractimpl, symbol_short, Address, Bytes, BytesN, Env, Vec};
use types::AgentStats;

/// Highest score an agent can hold.
pub const MAX_SCORE: i64 = 1_000;
/// Lowest score an agent can hold.
pub const MIN_SCORE: i64 = 0;
/// Points removed for a failed task.
pub const FAILURE_PENALTY: i64 = 25;
/// Highest accepted `quality_score`.
pub const MAX_QUALITY_SCORE: u32 = 100;
/// Most entries the leaderboard holds and `get_leaderboard` may return.
pub const MAX_LEADERBOARD: u32 = 20;
/// Longest accepted agent id, in bytes.
pub const MAX_AGENT_ID_LEN: u32 = 64;

/// Persistent entries are kept alive for ~30 days (5s ledgers) after each write.
const TTL_LEDGERS: u32 = 518_400;
const TTL_THRESHOLD: u32 = TTL_LEDGERS / 2;

#[contract]
pub struct ReputationContract;

#[contractimpl]
impl ReputationContract {
    /// One-time setup. `admin` manages the Coordinator allow-list.
    pub fn initialize(env: Env, admin: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        Ok(())
    }

    /// Allow `coordinator` to report task outcomes. Admin only.
    pub fn add_coordinator(env: Env, coordinator: Address) -> Result<(), Error> {
        require_admin(&env)?;
        let key = DataKey::Coordinator(coordinator.clone());
        env.storage().persistent().set(&key, &true);
        bump(&env, &key);
        env.events().publish(
            (symbol_short!("rep"), symbol_short!("coord_add")),
            coordinator,
        );
        Ok(())
    }

    /// Revoke `coordinator`'s permission to report outcomes. Admin only.
    pub fn remove_coordinator(env: Env, coordinator: Address) -> Result<(), Error> {
        require_admin(&env)?;
        env.storage()
            .persistent()
            .remove(&DataKey::Coordinator(coordinator.clone()));
        env.events().publish(
            (symbol_short!("rep"), symbol_short!("coord_rm")),
            coordinator,
        );
        Ok(())
    }

    /// Whether `coordinator` may call `record_completion`.
    pub fn is_coordinator(env: Env, coordinator: Address) -> bool {
        is_coordinator(&env, &coordinator)
    }

    /// Record the outcome of `task_id` for `agent_id`.
    ///
    /// `coordinator` must authorize the call and be on the allow-list.
    /// `quality_score` (0–100) is added on success; a failure costs
    /// [`FAILURE_PENALTY`] whatever its quality score. The result is clamped
    /// to `[MIN_SCORE, MAX_SCORE]`. Returns the agent's updated record.
    pub fn record_completion(
        env: Env,
        coordinator: Address,
        agent_id: Bytes,
        task_id: BytesN<32>,
        success: bool,
        quality_score: u32,
    ) -> Result<ReputationRecord, Error> {
        coordinator.require_auth();
        if !is_coordinator(&env, &coordinator) {
            return Err(Error::Unauthorized);
        }
        if agent_id.is_empty() || agent_id.len() > MAX_AGENT_ID_LEN {
            return Err(Error::InvalidAgentId);
        }
        if quality_score > MAX_QUALITY_SCORE {
            return Err(Error::InvalidQualityScore);
        }

        let recorded_key = DataKey::Recorded(agent_id.clone(), task_id.clone());
        if env.storage().persistent().has(&recorded_key) {
            return Err(Error::AlreadyRecorded);
        }
        env.storage().persistent().set(&recorded_key, &true);
        bump(&env, &recorded_key);

        let agent_key = DataKey::Agent(agent_id.clone());
        let mut stats: AgentStats = env
            .storage()
            .persistent()
            .get(&agent_key)
            .unwrap_or_default();

        let delta = if success {
            quality_score as i64
        } else {
            -FAILURE_PENALTY
        };
        stats.score = (stats.score + delta).clamp(MIN_SCORE, MAX_SCORE);
        stats.total_tasks += 1;
        if success {
            stats.successful_tasks += 1;
        }
        env.storage().persistent().set(&agent_key, &stats);
        bump(&env, &agent_key);

        update_leaderboard(&env, &agent_id, stats.score);

        let record = stats.to_record();
        env.events().publish(
            (symbol_short!("rep"), symbol_short!("recorded")),
            (agent_id, task_id, success, quality_score, record.score),
        );
        Ok(record)
    }

    /// The agent's current reputation. An agent with no recorded tasks has a
    /// zero score, zero tasks and a zero success rate.
    pub fn get_reputation(env: Env, agent_id: Bytes) -> ReputationRecord {
        env.storage()
            .persistent()
            .get::<_, AgentStats>(&DataKey::Agent(agent_id))
            .unwrap_or_default()
            .to_record()
    }

    /// Up to `limit` top agents by score, highest first. Agents with equal
    /// scores keep the order in which they reached that score.
    pub fn get_leaderboard(env: Env, limit: u32) -> Result<Vec<(Bytes, i64)>, Error> {
        if limit > MAX_LEADERBOARD {
            return Err(Error::InvalidLimit);
        }
        let board = load_leaderboard(&env);
        let mut out = Vec::new(&env);
        for entry in board.iter().take(limit as usize) {
            out.push_back((entry.agent_id, entry.score));
        }
        Ok(out)
    }

    /// A page of the leaderboard (#1160): up to `limit` agents starting at
    /// `offset`, highest score first. `limit` above [`MAX_LEADERBOARD`] is
    /// clamped, and an `offset` past the end returns an empty list.
    pub fn get_leaderboard_page(env: Env, offset: u32, limit: u32) -> Vec<(Bytes, i64)> {
        let limit = limit.min(MAX_LEADERBOARD);
        let board = load_leaderboard(&env);
        let mut out = Vec::new(&env);
        for entry in board.iter().skip(offset as usize).take(limit as usize) {
            out.push_back((entry.agent_id, entry.score));
        }
        out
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

fn is_coordinator(env: &Env, coordinator: &Address) -> bool {
    env.storage()
        .persistent()
        .get(&DataKey::Coordinator(coordinator.clone()))
        .unwrap_or(false)
}

fn bump(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_LEDGERS);
}

fn load_leaderboard(env: &Env) -> Vec<LeaderboardEntry> {
    env.storage()
        .persistent()
        .get(&DataKey::Leaderboard)
        .unwrap_or_else(|| Vec::new(env))
}

/// Move `agent_id` to its place for `score` in the sorted, bounded board.
fn update_leaderboard(env: &Env, agent_id: &Bytes, score: i64) {
    let mut board = load_leaderboard(env);

    if let Some(pos) = board.iter().position(|e| e.agent_id == *agent_id) {
        board.remove(pos as u32);
    }

    // First entry with a strictly lower score: equal scores keep their order.
    let insert_at = board
        .iter()
        .position(|e| e.score < score)
        .map(|p| p as u32)
        .unwrap_or(board.len());

    if insert_at < MAX_LEADERBOARD {
        board.insert(
            insert_at,
            LeaderboardEntry {
                agent_id: agent_id.clone(),
                score,
            },
        );
        while board.len() > MAX_LEADERBOARD {
            board.pop_back();
        }
    }

    env.storage()
        .persistent()
        .set(&DataKey::Leaderboard, &board);
    bump(env, &DataKey::Leaderboard);
}
