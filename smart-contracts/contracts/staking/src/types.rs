use soroban_sdk::{contracttype, Address, Symbol};

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum StakeStatus {
    /// At or above the minimum stake: eligible for tasks.
    Active = 0,
    /// Slashed below the minimum: not eligible until topped back up.
    Suspended = 1,
    /// `initiate_unstake` was called: not eligible, withdrawable after notice.
    Unstaking = 2,
    /// The stake was withdrawn.
    Withdrawn = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StakeRecord {
    /// Address that staked for the agent; signs top-ups and withdrawals.
    pub owner: Address,
    /// Current stake, in stroops of the staking token.
    pub amount: i128,
    /// Ledger timestamp of the stake that (re)activated the agent.
    pub staked_at: u64,
    /// Ledger timestamp of `initiate_unstake`, if one is pending.
    pub unstake_initiated_at: Option<u64>,
    pub status: StakeStatus,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    /// Instance: admin address.
    Admin,
    /// Instance: token (XLM SAC) that stakes are held in.
    Token,
    /// Instance: minimum stake, in stroops.
    MinStake,
    /// Instance: the only contract allowed to slash and track disputes.
    DisputeContract,
    /// Persistent: an agent's `StakeRecord`.
    Stake(Symbol),
    /// Persistent: number of open disputes against an agent.
    OpenDisputes(Symbol),
}
