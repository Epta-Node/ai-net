use soroban_sdk::{contracttype, Address, Bytes, BytesN};

/// Public view of an agent's reputation.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct ReputationRecord {
    /// Weighted score in `[0, 1000]`.
    pub score: i64,
    /// Tasks recorded for the agent, successful or not.
    pub total_tasks: u64,
    /// Successful tasks as a whole percentage of `total_tasks` (0–100).
    pub success_rate: u32,
}

/// What is stored per agent; `success_rate` is derived from it on read.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct AgentStats {
    pub score: i64,
    pub total_tasks: u64,
    pub successful_tasks: u64,
}

impl AgentStats {
    pub fn to_record(&self) -> ReputationRecord {
        let success_rate = if self.total_tasks == 0 {
            0
        } else {
            (self.successful_tasks * 100 / self.total_tasks) as u32
        };
        ReputationRecord {
            score: self.score,
            total_tasks: self.total_tasks,
            success_rate,
        }
    }
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LeaderboardEntry {
    pub agent_id: Bytes,
    pub score: i64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    /// Instance: the admin that manages the Coordinator allow-list.
    Admin,
    /// Persistent: `true` while the address may report outcomes.
    Coordinator(Address),
    /// Persistent: an agent's `AgentStats`.
    Agent(Bytes),
    /// Persistent: marks an `(agent_id, task_id)` outcome as recorded.
    Recorded(Bytes, BytesN<32>),
    /// Persistent: sorted, bounded `Vec<LeaderboardEntry>`.
    Leaderboard,
}
