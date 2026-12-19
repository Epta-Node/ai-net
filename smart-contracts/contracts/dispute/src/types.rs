use soroban_sdk::{contracttype, Address, BytesN, Symbol, Vec};

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DisputeVerdict {
    /// The claim is upheld: the payment is clawed back to the claimant.
    Uphold,
    /// The claim is rejected: the payment is released to the agent.
    Reject,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DisputeStatus {
    /// Awaiting votes or resolution.
    Open = 0,
    /// Resolved for the claimant.
    Upheld = 1,
    /// Resolved for the agent.
    Rejected = 2,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EscrowStatus {
    /// Funds are held and may still be disputed or released.
    Held = 0,
    /// A dispute is open; only `resolve` can settle the funds.
    Disputed = 1,
    /// Paid to the agent.
    Released = 2,
    /// Returned to the payer after an upheld dispute.
    ClawedBack = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Escrow {
    /// Task submitter who funded the escrow; the only party who may dispute.
    pub payer: Address,
    /// Address paid when the escrow is released.
    pub agent: Address,
    /// Agent id in the registry and staking contracts.
    pub agent_id: Symbol,
    pub token: Address,
    pub amount: i128,
    pub created_at: u64,
    /// Last moment a dispute may be opened (`created_at` + 48 hours).
    pub dispute_window_ends_at: u64,
    pub status: EscrowStatus,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeRecord {
    pub task_id: BytesN<32>,
    pub claimant: Address,
    /// SHA-256 of the dispute reason, which is stored off-chain.
    pub reason_hash: BytesN<32>,
    pub opened_at: u64,
    /// End of the arbitration window (`opened_at` + 48 hours).
    pub dispute_deadline: u64,
    pub uphold_votes: u32,
    pub reject_votes: u32,
    /// Arbitrators who have voted (at most three).
    pub voters: Vec<Address>,
    pub status: DisputeStatus,
}

/// Optional link to the staking contract, set by the admin.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StakingConfig {
    pub contract: Address,
    /// Bond slashed to the claimant when a dispute is upheld (0 = none).
    pub slash_amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    /// Instance: admin address.
    Admin,
    /// Instance: the three arbitrators, fixed at initialization.
    Arbitrators,
    /// Instance: optional `StakingConfig`.
    Staking,
    /// Persistent: a task's `Escrow`.
    Escrow(BytesN<32>),
    /// Persistent: a task's `DisputeRecord`.
    Dispute(BytesN<32>),
}
