use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    /// The caller is not a registered Coordinator.
    Unauthorized = 3,
    /// `quality_score` is above 100.
    InvalidQualityScore = 4,
    /// `agent_id` is empty or longer than `MAX_AGENT_ID_LEN` bytes.
    InvalidAgentId = 5,
    /// This `(agent_id, task_id)` outcome was already recorded.
    AlreadyRecorded = 6,
    /// `get_leaderboard` was asked for more than `MAX_LEADERBOARD` entries.
    InvalidLimit = 7,
}
