use soroban_sdk::{contracterror, contractimpl, contracttype, Address, Env, Map, Symbol, Vec};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Escrow {
    pub coordinator: Address,
    pub token: Address,
    pub total_amount: i128,
    pub amounts: Map<Address, i128>,
    pub deadline: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Escrow(u64), // Task ID
    /// Amount originally locked for `(task_id, node)` (#1156); never zeroed on release.
    Lock(u64, Address),
    /// Lifecycle status of a task's escrow (#1156).
    Status(u64),
}

/// Escrow lifecycle as seen by off-chain reconciliation (#1156).
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EscrowStatus {
    Locked = 0,
    Released = 1,
    Refunded = 2,
}
