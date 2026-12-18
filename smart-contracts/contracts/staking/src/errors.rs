use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    /// The caller does not own this agent's stake.
    Unauthorized = 3,
    /// The amount is zero or negative.
    InvalidAmount = 4,
    /// The resulting stake would be below the minimum.
    InsufficientStake = 5,
    /// No stake exists for this agent.
    NotFound = 6,
    /// `unstake` was called without `initiate_unstake`, or before the
    /// 7-day notice period has elapsed.
    UnstakeNoticePeriod = 7,
    /// The agent has an open dispute.
    AgentHasOpenDispute = 8,
    /// An unstake is already pending for this agent.
    UnstakePending = 9,
    /// The agent has nothing staked.
    NothingStaked = 10,
    /// No dispute contract has been configured.
    DisputeContractNotSet = 11,
    /// `on_dispute_closed` was called with no open dispute.
    NoOpenDispute = 12,
}
