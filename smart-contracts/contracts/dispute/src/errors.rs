use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    /// `initialize` needs exactly three distinct arbitrators.
    InvalidArbitrators = 3,
    /// The amount is zero or negative.
    InvalidAmount = 4,
    /// An escrow already exists for this task.
    EscrowExists = 5,
    /// There is no active (held, undisputed) escrow for this task.
    NoEscrowFound = 6,
    /// The 48-hour window for opening a dispute has passed.
    DisputeWindowClosed = 7,
    /// A dispute is already open for this task.
    DisputeAlreadyOpen = 8,
    /// Only the payer who funded the escrow may dispute it.
    NotPayer = 9,
    /// No dispute exists for this task.
    NoDisputeFound = 10,
    /// The voter is not one of the three arbitrators.
    NotArbitrator = 11,
    /// This arbitrator already voted on this dispute.
    AlreadyVoted = 12,
    /// The arbitration window has closed; no more votes are accepted.
    VotingClosed = 13,
    /// The dispute was already resolved.
    DisputeResolved = 14,
    /// Neither verdict has two votes and the arbitration window is still open.
    DisputeStillOpen = 15,
    /// The escrow is disputed, so it can only be settled by `resolve`.
    EscrowDisputed = 16,
    /// `slash_amount` in `set_staking` is negative.
    InvalidSlashAmount = 17,
}
