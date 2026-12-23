# Contract Function Reference

Generated from Rust `pub fn` signatures and doc comments by `npm run docs:contracts`.

## agent_bidding

### abort_auction

```rust
pub fn abort_auction(env: Env, caller: Address, task_id: Symbol) -> Result<(), Error>
```

> Cancel an auction whose reveal window closed without a single reveal,
> releasing every bond.
>
> Without this path, an auction where nobody reveals — because the task
> became irrelevant, or every bidder simply walked — would sit in
> `Bidding` forever with `reveal_bids` permanently returning
> [`Error::NotEnoughBids`], stranding all bonds. Bonds are refunded, not
> forfeited: with no winner there is no counterparty the forfeiture would
> compensate, so burning them would destroy value without deterring
> anything.
>
> Permissionless but authenticated, so a vanished creator cannot strand
> other people's bonds. Emits `(bidding, aborted)`.

### admin

```rust
pub fn admin(env: Env) -> Option<Address>
```

### award_contract

```rust
pub fn award_contract(env: Env, caller: Address, task_id: Symbol) -> Result<(), Error>
```

> Award the contract to the winner determined by `reveal_bids`.
>
> `caller` must authorise and must be either the auction creator or the
> winning bidder — the two parties the escrow binds. Anyone else gets
> [`Error::Unauthorized`].
>
> Creates an escrow entry locking the winning price for the winning
> agent, then settles every bond: bidders who revealed get theirs back,
> bidders who never revealed **forfeit** theirs. The bond is an anti-spam
> deposit separate from the escrow amount; forfeiting it is what stops a
> sealed bid from being a free option to walk away after seeing everyone
> else's price.
>
> Phase transitions to `Awarded`. Emits `(bidding, cntrct_aw)` and, on
> acceptance of the winning bid, `(bidding, bid_accpt)`.

### claim_bid_refund

```rust
pub fn claim_bid_refund(env: Env, task_id: Symbol, bidder: Address) -> Result<(), Error>
```

> Allow a losing bidder to claim their bid bond refund after a winner is selected.
>
> This path intentionally excludes the winner because the winning bid proceeds to
> escrow award. It lets unsuccessful bidders recover independently if `award_contract`
> is delayed by the creator or an off-chain coordinator.

### claim_refund

```rust
pub fn claim_refund(env: Env, task_id: Symbol, bidder: Address) -> Result<(), Error>
```

> Let a bidder reclaim their own bond directly, without depending on the
> creator ever calling `reveal_bids`/`award_contract`.
>
> `award_contract` already refunds every bidder's bond automatically
> once the auction resolves normally — this function exists for the
> case it never does (the creator goes silent, nobody reveals, the
> auction stalls in `Bidding`/`Reveal` forever). Without it, a bidder
> whose bond is stuck in an abandoned auction has no way to get it back.
>
> Idempotency and "proof of loss" both fall out of the same check: a
> bond that's already `refunded` — whether from a prior claim or from
> `award_contract` (which includes the winner) — cannot be claimed
> again, so there's no need to separately look up who the winner was.
>
> Only callable once the bidding period has definitively closed
> (`now >= auction.deadline`) and before the claim window's resolution
> deadline (`auction.deadline + CLAIM_WINDOW_SECS`) elapses. Emits
> `(bidding, refnd_clm)`.

### commitment_of

```rust
pub fn commitment_of(env: Env, task_id: Symbol, bidder: Address, price_stroops: i128, terms: String, salt: BytesN<32>,) -> BytesN<32>
```

> Compute the commitment an off-chain bidder must submit for this task.
>
> Exposed so tooling never has to re-implement the pre-image layout and
> silently drift from what `reveal_bid` verifies. Callers should compute
> this **locally** when preparing a bid — invoking it against a public RPC
> hands the plaintext price to whoever runs that node, which defeats the
> seal.

### contract_version

```rust
pub fn contract_version(env: Env) -> String
```

### create_auction

```rust
pub fn create_auction(env: Env, creator: Address, task_id: Symbol, config: AuctionConfig,) -> Result<(), Error>
```

> Initialise a new auction for `task_id`.
>
> The `creator` must authorise the call. Zero values in `config` fall back
> to defaults: [`DEFAULT_BIDDING_DURATION_SECS`] for `duration_secs`,
> [`DEFAULT_REVEAL_DURATION_SECS`] for `reveal_duration_secs`, and
> [`MAX_BID_PRICE`] for `max_price`. The task must not already have an
> auction. The stored config is the normalised one, so readers never see
> a placeholder zero. Emits `(bidding, created)`.

### estimate

```rust
pub fn estimate(env: Env, operation: Symbol, params: soroban_sdk::Map<Symbol, soroban_sdk::Val>,) -> u64
```

### estimate

```rust
pub fn estimate(operation: Symbol, count: u32) -> u64
```

### estimate_gas

```rust
pub fn estimate_gas(env: Env, operation: Symbol, count: u32) -> u64
```

> Estimate CPU instructions for a supported operation and item count.

### get_agent_bond

```rust
pub fn get_agent_bond(env: Env, agent_id: Address) -> i128
```

> Get an agent's current security bond balance.

### get_auction

```rust
pub fn get_auction(env: Env, task_id: Symbol) -> Option<Auction>
```

> Return the auction record for a task, if it exists.

### get_bid

```rust
pub fn get_bid(env: Env, task_id: Symbol, bidder: Address) -> Option<SealedBid>
```

> Return the (possibly sealed or revealed) bid for a given bidder.

### get_bidder_count

```rust
pub fn get_bidder_count(env: Env, task_id: Symbol) -> u32
```

> Return the number of bidders who submitted bids for this task.

### get_bidders

```rust
pub fn get_bidders(env: Env, task_id: Symbol, start: u32, limit: u32) -> Vec<Address>
```

> Return one page of the bidder list, in submission order.
>
> `limit` is clamped to [`MAX_PAGE_SIZE`] so a single call can never be
> asked to materialise an unbounded vector.

### get_bidders_paginated

```rust
pub fn get_bidders_paginated(env: Env, task_id: Symbol, offset: u32, limit: u32,) -> Result<Vec<Address>, Error>
```

> Return a cursor-paginated list of bidder addresses for a task.

### get_escrow

```rust
pub fn get_escrow(env: Env, task_id: Symbol) -> Option<Escrow>
```

> Return the escrow record for a task, if one has been created.

### get_paused

```rust
pub fn get_paused(env: Env) -> bool
```

> Alias of [`is_paused`](Self::is_paused) for coordinator reads.

### get_payment_asset

```rust
pub fn get_payment_asset(env: Env) -> Option<Address>
```

> Returns the configured payment asset, if any.

### get_winner

```rust
pub fn get_winner(env: Env, task_id: Symbol) -> Option<Address>
```

> Return the winning bidder's address, if `reveal_bids` has been called.

### initialize

```rust
pub fn initialize(env: Env, admin: Address) -> Result<(), Error>
```

### is_paused

```rust
pub fn is_paused(env: Env) -> bool
```

> Returns whether the contract is currently paused.

### pause

```rust
pub fn pause(env: Env) -> Result<(), Error>
```

> Admin: pause the contract.
>
> Blocks auction creation, bid submission, reveal, and award until
> `unpause`. Emits `(bidding, paused)` with `(admin, ledger_sequence)`.

### pause_by_pause_admin

```rust
pub fn pause_by_pause_admin(env: Env) -> Result<(), Error>
```

> Pause-admin: pause the contract without holding the admin key.

### refund_escrow

```rust
pub fn refund_escrow(env: Env, task_id: Symbol) -> Result<(), Error>
```

> Admin: refund the escrowed winning price to the creator (e.g. the
> agent failed to deliver). Emits `(bidding, esc_ref)` with the
> transferred amount.

### release_escrow

```rust
pub fn release_escrow(env: Env, task_id: Symbol) -> Result<(), Error>
```

> Creator: release the escrowed winning price to the winning agent once
> the work is accepted. Emits `(bidding, esc_rel)` with the transferred
> amount.

### reveal_bid

```rust
pub fn reveal_bid(env: Env, task_id: Symbol, bidder: Address, price_stroops: i128, terms: String, salt: BytesN<32>,) -> Result<(), Error>
```

> Reveal a previously sealed bid inside the reveal window.
>
> The caller provides the plaintext `(price_stroops, terms, salt)`. The
> contract recomputes the commitment hash and compares it to the stored
> commitment. A mismatch returns [`Error::InvalidCommitment`].
>
> * Timing — only while `deadline <= now < reveal_deadline`. Too early is
>   [`Error::BiddingPeriodActive`]; too late is
>   [`Error::RevealPeriodEnded`] and the bond is forfeited at award time.
> * `price_stroops` — must lie within `[reserve_price, max_price]`.
> * `terms` — arbitrary bid terms, at most [`MAX_TERMS_LEN`] bytes.
> * `salt` — 32-byte blinding factor used to hide the bid pre-image.
>
> Emits `(bidding, bid_rvld)`.

### reveal_bids

```rust
pub fn reveal_bids(env: Env, caller: Address, task_id: Symbol) -> Result<(), Error>
```

> Finalise the reveal phase and select the winning bidder.
>
> Permissionless but authenticated: any `caller` may finalise, because the
> outcome is a pure function of on-chain state, but the call still carries
> a signature so it is attributable.
>
> **Timing is the anti-front-running control.** The call is refused with
> [`Error::RevealPeriodActive`] while the reveal window is still open and
> at least one sealed bid remains unrevealed. Without that gate, an
> attacker could reveal their own bid and finalise in the same ledger the
> bidding closed, winning uncontested against bidders who had not yet had
> a chance to reveal. Once every bid is revealed there is nothing left to
> race, so the auction may be finalised early.
>
> Non-revealed bids do **not** enter the scoring and cannot win. Requires
> at least one revealed bid; an auction with none is resolved through
> [`AgentBiddingContract::abort_auction`] instead.
>
> Phase transitions to `Reveal`. Emits `(bidding, bids_rvld)`.

### set_agent_bond

```rust
pub fn set_agent_bond(env: Env, agent_id: Address, amount: i128) -> Result<(), Error>
```

> Admin: Stake or update an agent's security bond (for locking collateral).

### set_agent_registry

```rust
pub fn set_agent_registry(env: Env, registry: Address) -> Result<(), Error>
```

> Admin: set the agent registry address.

### set_pause_admin

```rust
pub fn set_pause_admin(env: Env, new_pause_admin: Address) -> Result<(), Error>
```

> Admin: set or replace the pause administrator.
>
> The pause administrator can pause (but not unpause) the contract, so a
> dedicated emergency responder can stop inflows without holding the
> upgrade key.

### set_paused

```rust
pub fn set_paused(env: Env, admin: Address, paused: bool) -> Result<(), Error>
```

### set_payment_asset

```rust
pub fn set_payment_asset(env: Env, asset: Address, decimals: u32) -> Result<(), Error>
```

> Admin: configure the Stellar Asset Contract used for bonds, creator
> budgets and escrow. `decimals` must match the token's own decimals,
> otherwise [`Error::AssetMismatch`].

### slash_agent_bond

```rust
pub fn slash_agent_bond(env: Env, agent_id: Address, percentage: u32) -> Result<i128, Error>
```

> Admin: Slash (burn a percentage of) an agent's staked security bond
> for non-delivery or contract violation. Returns the amount slashed.

### stroops_to_units

```rust
pub fn stroops_to_units(amount: i128, decimals: u32) -> Result<i128, Error>
```

> Convert a stroop-denominated amount into units of an asset with
> `decimals` decimals. Fails with [`Error::InvalidAmount`] for negative
> amounts or when the amount is not exactly representable in the asset.

### submit_bid

```rust
pub fn submit_bid(env: Env, task_id: Symbol, bidder: Address, commitment: BytesN<32>, bond: i128, reputation: u32,) -> Result<(), Error>
```

> Submit a sealed bid during the bidding period.
>
> * `bidder` — must authorise this call.
> * `commitment` — see [`AgentBiddingContract::commitment_of`].
> * `bond` — must equal the auction's required bond.
> * `reputation` — self-declared score in `[0, 100]`.
>
> One bid per bidder per auction; a second attempt is
> [`Error::BidAlreadyExists`], which is what makes a commitment binding
> (a bidder cannot keep re-committing until they like the field). The
> auction accepts at most [`MAX_BIDDERS`] bids so that the loops in
> `reveal_bids` and `award_contract` stay bounded.
>
> Emits `(bidding, bid_sbmtd)`.

### unpause

```rust
pub fn unpause(env: Env) -> Result<(), Error>
```

> Admin: unpause the contract.
>
> Emits `(bidding, unpaused)` with `(admin, ledger_sequence)`.

### upgrade

```rust
pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>, new_version: String) -> Result<(), Error>
```

### withdraw_bid

```rust
pub fn withdraw_bid(env: Env, task_id: Symbol, bidder: Address) -> Result<(), Error>
```

> Withdraw a sealed bid before the auction is finalized.
>
> Allows a bidder to withdraw their sealed bid and retrieve their bond
> **before the reveal phase ends**. After `reveal_bids` is called, the
> auction is finalized and withdrawal is no longer possible.
>
> * `bidder` — must authorise the call and must have submitted a bid.
> * Timing — only during the bidding or reveal phase, before the auction
>   is finalized (phase = `Reveal` or `Awarded`).
> * The bid must exist and not be revealed yet.
>
> Returns the bond amount in stroops to the bidder.
> Emits `(bidding, bid_wdrw)`.

## agent_governance

### add_admins_to_set

```rust
pub fn add_admins_to_set(env: Env, new_admins: Vec<Address>) -> Result<(), Error>
```

> Initialize multi-admin mode by adding admins to the admin set.
> Only the current single admin can call this. Once set, admin changes
> require majority vote.

### approve_admin_change

```rust
pub fn approve_admin_change(env: Env, approver: Address, proposal_id: u64,) -> Result<(), Error>
```

> Approve an admin role change proposal.

### cancel_proposal

```rust
pub fn cancel_proposal(env: Env, proposal_id: u64) -> Result<(), Error>
```

> Cancel a queued proposal before its timelock elapses. Admin only.

### create_proposal

```rust
pub fn create_proposal(env: Env, proposer: Address, proposal_type: ProposalType, title: String, description: String, voting_period_secs: u64, payload: ExecutionPayload,) -> Result<u64, Error>
```

> Create a governance proposal. The `proposer` must be a registered
> agent and must authorise the call.
>
> * `voting_period_secs` — `0` uses [`DEFAULT_VOTING_PERIOD_SECS`]
>   (7 days); otherwise must be within
>   `[MIN_VOTING_PERIOD_SECS, MAX_VOTING_PERIOD_SECS]`.
>
> * `payload` — execution payload. `ProtocolUpgrade` requires a target;
>   `ParameterChange` always targets the configured parameter registry;
>   `AgentDispute` may be signal-only (`target: None`). `calldata` is
>   bounded by [`MAX_CALLDATA_LEN`] and, if `expected_hash` is given, must
>   hash to it.
>
> Returns the new proposal id. Emits `(gov, created)`.

### execute_proposal

```rust
pub fn execute_proposal(env: Env, proposal_id: u64) -> Result<ProposalStatus, Error>
```

> Execute a proposal. Callable by anyone after voting ends.
>
> If the proposal is in `Queued` state, it can be executed after its timelock
> has elapsed. If the proposal is in `Active` state, quorum and majority are
> evaluated first; failing votes mark the proposal `Failed`, while passing votes
> execute the payload. The status becomes `Executed` only if invocation succeeded.
> AUTH_PERMISSIONLESS: permissionless keeper call; execution is constrained by queued/active state + timelock/quorum checks.

### get_admin

```rust
pub fn get_admin(env: Env) -> Result<Address, Error>
```

> Return the current governance admin.

### get_admin_proposal

```rust
pub fn get_admin_proposal(env: Env, proposal_id: u64) -> Option<types::AdminProposal>
```

> Get an admin role change proposal by ID.

### get_admin_set

```rust
pub fn get_admin_set(env: Env) -> Option<Vec<Address>>
```

> Get the current admin set. Returns None if multi-admin mode is not enabled.

### get_agent

```rust
pub fn get_agent(env: Env, agent: Address) -> Option<AgentInfo>
```

> Return the registration record for an agent, if registered.

### get_param_registry

```rust
pub fn get_param_registry(env: Env) -> Option<Address>
```

> Return the configured parameter registry, if any.

### get_proposal

```rust
pub fn get_proposal(env: Env, id: u64) -> Option<Proposal>
```

> Return the proposal record for `id`, if it exists.

### get_proposal_count

```rust
pub fn get_proposal_count(env: Env) -> u64
```

> Return the number of proposals created so far.

### get_total_voting_power

```rust
pub fn get_total_voting_power(env: Env) -> i128
```

> Return the electorate's aggregate voting power.

### get_vote

```rust
pub fn get_vote(env: Env, proposal_id: u64, voter: Address) -> Option<VoteRecord>
```

> Return a specific agent's vote on a proposal, if cast.

### initialize

```rust
pub fn initialize(env: Env, admin: Address) -> Result<(), Error>
```

> Set the governance admin. Callable exactly once.

### is_paused

```rust
pub fn is_paused(env: Env) -> bool
```

> Whether proposal creation and voting are currently paused.

### pause

```rust
pub fn pause(env: Env) -> Result<(), Error>
```

> Pause proposal creation and voting. Admin only.

### propose_add_admin

```rust
pub fn propose_add_admin(env: Env, proposer: Address, new_admin: Address,) -> Result<u64, Error>
```

> Propose adding a new admin to the admin set. Requires majority approval.

### propose_remove_admin

```rust
pub fn propose_remove_admin(env: Env, proposer: Address, admin_to_remove: Address,) -> Result<u64, Error>
```

> Propose removing an admin from the admin set. Requires majority approval.

### queue_proposal

```rust
pub fn queue_proposal(env: Env, proposal_id: u64) -> Result<(), Error>
```

> Evaluate proposal vote after voting period ends. If it passes,
> queue it for execution after the 48-hour timelock. Callable by anyone.
>
> Evaluates quorum (>= 30 % of snapshotted total power cast) and majority
> (> 50 % of decisive `for + against` power). If the vote passes, the
> proposal is placed in the timelock queue and can be executed only after
> PROPOSAL_TIMELOCK_SECS (48 hours) have elapsed.

### register_agent

```rust
pub fn register_agent(env: Env, agent: Address, reputation: u32, stake: i128,) -> Result<(), Error>
```

> Register `agent` as a stakeholder with a reputation score and stake.
>
> * `reputation` — must be in `[0, 100]`.
> * `stake` — must be `>= 0`.
>
> Voting power is `stake + reputation * REPUTATION_POWER_UNIT` and is
> added to the electorate's aggregate total. The agent must authorise.

### remove_agent

```rust
pub fn remove_agent(env: Env, agent: Address) -> Result<(), Error>
```

> Remove `agent` from the electorate, unlocking its declared stake.
>
> The agent's power is subtracted from the aggregate total and a zero
> power checkpoint is recorded, so `TotalPower` shrinks as agents leave.
> Proposals created before removal keep their snapshots, but a removed
> agent can no longer vote. The agent must authorise.

### set_admin

```rust
pub fn set_admin(env: Env, new_admin: Address) -> Result<(), Error>
```

> Transfer the admin role. Requires auth from **both** the current admin
> and `new_admin`, so the role can never be handed to an address that
> cannot sign.

### set_agent_registry

```rust
pub fn set_agent_registry(env: Env, registry: Address) -> Result<(), Error>
```

> Set the agent registry contract address.

### set_param_registry

```rust
pub fn set_param_registry(env: Env, registry: Address) -> Result<(), Error>
```

> Set the parameter registry that `ParameterChange` proposals target.
> Admin only; the registry must be a contract address.

### unpause

```rust
pub fn unpause(env: Env) -> Result<(), Error>
```

> Resume proposal creation and voting. Admin only.

### update_agent

```rust
pub fn update_agent(env: Env, agent: Address, reputation: u32, stake: i128,) -> Result<(), Error>
```

> Update an already-registered agent's reputation and/or stake.
>
> The aggregate total voting power is adjusted by the delta. The agent
> must authorise the call.

### vote_on_proposal

```rust
pub fn vote_on_proposal(env: Env, proposal_id: u64, voter: Address, choice: VoteChoice,) -> Result<(), Error>
```

> Cast a vote on an active proposal. The `voter` must be a registered
> agent, must authorise the call, and must not have voted already.
>
> The vote weight is the agent's voting power at the proposal's
> creation timestamp (the same snapshot used for quorum), so power
> changes after creation do not affect this proposal. Emits
> `(gov, vote_cast)`.

### voting_power

```rust
pub fn voting_power(stake: i128, reputation: u32) -> i128
```

> Compute an agent's voting power from its stake and reputation score.

## agent_marketplace

### book_agent

```rust
pub fn book_agent(env: Env, listing_id: Symbol, client: Address, asset: Address, payment_amount: i128, booking_id: Symbol,) -> Result<(), Error>
```

> Book an agent's service with escrow payment.
>
> `payment_amount` is in stroops (like `price_stroops`) and is converted
> to units of the configured asset, then transferred from `client` into
> contract custody. `asset` must equal the configured payment asset,
> otherwise [`Error::AssetMismatch`].

### cancel_action

```rust
pub fn cancel_action(env: Env, id: u32) -> Result<(), Error>
```

> Admin: cancel a queued action before it is executed.

### cancel_booking

```rust
pub fn cancel_booking(env: Env, booking_id: Symbol) -> Result<(), Error>
```

> Cancel a booking and refund the client.

### complete_booking

```rust
pub fn complete_booking(env: Env, booking_id: Symbol) -> Result<(), Error>
```

> Complete a booking and release escrow payment to the agent owner.

### estimate

```rust
pub fn estimate(env: Env, operation: Symbol, params: soroban_sdk::Map<Symbol, soroban_sdk::Val>,) -> u64
```

### estimate

```rust
pub fn estimate(operation: Symbol, count: u32) -> u64
```

### estimate_gas

```rust
pub fn estimate_gas(env: Env, operation: Symbol, count: u32) -> u64
```

> Estimate CPU instructions for listing, searching, or purchasing.
> `count` is the number of listings scanned for search or operations.

### execute_action

```rust
pub fn execute_action(env: Env, id: u32) -> Result<(), Error>
```

> Admin: execute a queued action once its delay has elapsed.

### from_code

```rust
pub fn from_code(code: u32) -> Option<Self>
```

### get_admin

```rust
pub fn get_admin(env: Env) -> Option<Address>
```

> Returns the current admin address.

### get_agent_rating

```rust
pub fn get_agent_rating(env: Env, agent_id: Symbol) -> AgentRating
```

> Get aggregate rating for an agent.

### get_asset_decimals

```rust
pub fn get_asset_decimals(env: Env) -> Option<u32>
```

> Returns the configured payment asset's decimals, if any.

### get_booking

```rust
pub fn get_booking(env: Env, booking_id: Symbol) -> Option<Booking>
```

> Get a booking.

### get_listing

```rust
pub fn get_listing(env: Env, listing_id: Symbol) -> Option<ServiceListing>
```

> Get a service listing.

### get_payment_asset

```rust
pub fn get_payment_asset(env: Env) -> Option<Address>
```

> Returns the configured payment asset, if any.

### get_price_history

```rust
pub fn get_price_history(env: Env, listing_id: Symbol) -> Vec<PriceHistoryEntry>
```

> Get price history for a listing to detect manipulation patterns.

### initialize

```rust
pub fn initialize(env: Env, admin: Address) -> Result<(), Error>
```

> Initialize the marketplace with an admin.

### is_paused

```rust
pub fn is_paused(env: Env) -> bool
```

> Returns whether the contract is currently paused.

### list_service

```rust
pub fn list_service(env: Env, listing_id: Symbol, agent_id: Symbol, owner: Address, capability: Symbol, price_stroops: i128, max_response_time: u32, availability_hours: u32,) -> Result<(), Error>
```

> List a service on the marketplace.
> Prevents the same agent from listing the same capability multiple times
> (deduplication). Updates must wait MINIMUM_LISTING_DURATION before price changes.

### pause

```rust
pub fn pause(env: Env) -> Result<(), Error>
```

> Admin: pause.

### queue_action

```rust
pub fn queue_action(env: Env, action: AdminAction) -> Result<u32, Error>
```

> Admin: queue a privileged action (unpause or payment-asset change).
> It becomes executable after [`TIMELOCK_DELAY`] and can be cancelled
> while queued. Pausing stays immediate so it can be used as an
> emergency stop. Returns the action id.

### rate_booking

```rust
pub fn rate_booking(env: Env, booking_id: Symbol, rating: u32) -> Result<(), Error>
```

> Rate a completed booking (1-5 stars).

### search_services

```rust
pub fn search_services(env: Env, capability: Symbol, max_price: i128, max_response_time: u32,) -> Vec<ServiceListing>
```

> Search for services by capability with optional filters.

### set_admin

```rust
pub fn set_admin(env: Env, new_admin: Address) -> Result<(), Error>
```

> Admin: transfer admin rights. Requires authorization from both current and new admin.

### stroops_to_units

```rust
pub fn stroops_to_units(amount: i128, decimals: u32) -> Result<i128, Error>
```

> Convert a stroop-denominated amount into units of an asset with
> `decimals` decimals. Fails with [`Error::InvalidAmount`] for negative
> amounts or when the amount is not exactly representable in the asset.

### update_listing_price

```rust
pub fn update_listing_price(env: Env, listing_id: Symbol, new_price_stroops: i128,) -> Result<(), Error>
```

> Update a service listing's price. Must respect minimum listing duration.
> Once MINIMUM_LISTING_DURATION has passed, owner can update price.

## agent_registry

### add_authorized_caller

```rust
pub fn add_authorized_caller(env: Env, caller: Address) -> Result<(), Error>
```

> Add an outcome reporter. The instance allowlist is deliberately bounded.

### admin

```rust
pub fn admin(env: Env) -> Option<Address>
```

### approve_operation

```rust
pub fn approve_operation(env: Env, approver: Address, proposal_id: u64) -> Result<(), Error>
```

### audit_config

```rust
pub fn audit_config(env: &Env) -> AuditConfig
```

> The configured thresholds, or the defaults when none have been set.

### audit_total

```rust
pub fn audit_total(env: &Env) -> u64
```

> Total entries ever written, which is also the next sequence number.

### batch_update_reputation

```rust
pub fn batch_update_reputation(env: Env, caller: Address, updates: Vec<ReputationUpdate>,) -> Vec<BatchResult>
```

> Score multiple agents atomically. The whole batch is validated (every
> agent registered) before any write commits; any failure aborts all
> writes while still reporting per-item results.

### bridge_identity

```rust
pub fn bridge_identity(env: Env, agent_id: Symbol, stellar_pubkey: BytesN<32>, target_chain: TargetChain, ttl_secs: u64, signature: BytesN<64>,) -> Result<BridgeProof, Error>
```

> Mint a time-limited proof that `agent_id` is controlled by
> `stellar_pubkey`, for use on `target_chain`.
>
> The agent's registered owner must authorise the call, and `signature`
> must be `stellar_pubkey`'s ed25519 signature over the canonical message
> described in `bridge::canonical_message`. Supplying `0` for `ttl_secs`
> uses the 24-hour default; the ceiling is 30 days.
>
> Re-bridging the same agent to the same chain replaces the previous
> proof, which is how a proof is rotated.

### cancel_operation

```rust
pub fn cancel_operation(env: Env, canceller: Address, proposal_id: u64) -> Result<(), Error>
```

### canonical_message

```rust
pub fn canonical_message(env: &Env, agent_id: &Symbol, stellar_pubkey: &BytesN<32>, target_chain: &TargetChain, issued_at: u64, expiry: u64,) -> Bytes
```

> Build the canonical byte string a proof's digest is taken over.
>
> Layout, in order:
>
> ```text
> domain tag        31 bytes  "ai-net.agent-registry.bridge.v1"
> agent id length    4 bytes  big-endian length of the field below
> agent id           n bytes  ScVal XDR of the agent id symbol
> chain tag          1 byte   1 = EVM, 2 = Solana
> chain id           4 bytes  big-endian EIP-155 id; zero for Solana
> stellar pubkey    32 bytes
> issued_at          8 bytes  big-endian seconds
> expiry             8 bytes  big-endian seconds
> ```
>
> The agent id is encoded as its `ScVal` XDR rather than raw characters:
> `Symbol` exposes no byte accessor that survives the `wasm32v1-none` build,
> whereas XDR serialisation is a host function and is a documented Stellar
> encoding an off-chain verifier can reproduce exactly.
>
> It is length-prefixed so that `("ab", "c")` and `("a", "bc")` cannot produce
> the same bytes.

### check_sla_compliance

```rust
pub fn check_sla_compliance(env: Env, caller: Address, agent_id: Symbol, actual_response_time: u32, actual_uptime: u32, actual_quality: u32,) -> Result<bool, Error>
```

> Check SLA compliance for an agent and apply penalties/bonuses.

### check_upgrade_compatibility

```rust
pub fn check_upgrade_compatibility(env: Env, target_version: String,) -> Result<VersionCompatibility, Error>
```

> Check if upgrade is available and get upgrade info

### claim_bond

```rust
pub fn claim_bond(env: Env, agent_id: Symbol) -> Result<i128, Error>
```

> Complete the bond return after the configured ledger cooldown.

### cleanup_expired_errors

```rust
pub fn cleanup_expired_errors(env: Env, error_ids: Vec<BytesN<32>>) -> u32
```

> Remove expired error entries from persistent storage.
>
> Soroban has no iterator over all contract keys, so callers pass the
> set of error ids to check (e.g. from off-chain indexing of
> `report_error` events). Permissionless: anyone can pay to garbage
> collect entries that are already past their `expires_at`, unresolved
> or not. Returns the number of entries actually removed.

### clear_multisig_config

```rust
pub fn clear_multisig_config(env: Env, caller: Address) -> Result<(), Error>
```

### contract_version

```rust
pub fn contract_version(env: Env) -> String
```

### default_config

```rust
pub fn default_config() -> Self
```

### deposit_bond

```rust
pub fn deposit_bond(env: Env, agent_id: Symbol, amount_stroops: i128) -> Result<(), Error>
```

> Add collateral to an active agent's bond. The caller must be the owner.

### deregister_agent

```rust
pub fn deregister_agent(env: Env, agent_id: Symbol) -> Result<(), Error>
```

### digest_of

```rust
pub fn digest_of(env: &Env, agent_id: &Symbol, stellar_pubkey: &BytesN<32>, target_chain: &TargetChain, issued_at: u64, expiry: u64,) -> BytesN<32>
```

> Digest a verifier signs and checks: SHA-256 over [`canonical_message`].

### discover_agents

```rust
pub fn discover_agents(env: Env, query: DiscoveryQuery) -> Vec<DiscoveryResult>
```

> Discover and rank agents matching multi-criteria criteria:
> required capability, max price, min reputation, and max latency.
>
> Returns a list of [`DiscoveryResult`] structs ordered descending by composite score.
> Results are cached in temporary storage for gas efficiency within the same transaction.

### emergency_rollback

```rust
pub fn emergency_rollback(env: Env, rollback_wasm_hash: BytesN<32>, rollback_version: String,) -> Result<(), Error>
```

> Force emergency rollback (admin only, within rollback window)

### error_mapper

```rust
pub fn error_mapper(_env: Env, raw_code: u32) -> Option<CommonExitCode>
```

> Map a raw error code from any ai-net contract to its standardized
> [`CommonExitCode`] equivalent.
>
> This is the single entry-point for cross-contract error interpretation.
> Callers pass the raw `u32` error code returned by any contract call and
> receive the standardized [`CommonExitCode`] if the code falls within the
> reserved common range (1..=15), or `None` if it is contract-specific.
>
> ```text
> // Off-chain usage:
> let result = registry.error_mapper(raw_error_code);
> match result {
>     Some(CommonExitCode::NotFound) => { /* handle */ }
>     Some(CommonExitCode::Unauthorized) => { /* handle */ }
>     None => { /* contract-specific code, inspect locally */ }
> }
> ```

### estimate

```rust
pub fn estimate(env: &Env, operation: String, count: u32, cfg: &crate::GasConfig) -> u64
```

### estimate

```rust
pub fn estimate(env: Env, operation: Symbol, params: Map<Symbol, Val>) -> u64
```

### estimate_gas

```rust
pub fn estimate_gas(env: Env, operation: String, count: u32) -> u64
```

> Estimate CPU instruction budget for a batch operation.
>
> `operation` is one of:
> - `"register_agent"` / `"register_agents"`
> - `"resolve_error"` / `"resolve_errors"`
> - `"cleanup_expired_errors"`
>
> Returns `0` for unknown operations. Values come from [`GasConfig`]
> (defaults match the tables in `docs/gas_costs.md`).
>
> Additional supported operations:
> - `"slash_bond"` — flat cost per invocation, `count` is ignored beyond 1
> - `"deregister_with_bond"` — flat cost per invocation

### estimate_shared

```rust
pub fn estimate_shared(operation: Symbol, count: u32) -> u64
```

### execute_operation

```rust
pub fn execute_operation(env: Env, executor: Address, proposal_id: u64) -> Result<(), Error>
```

### freeze_agent

```rust
pub fn freeze_agent(env: Env, agent_id: Symbol) -> Result<(), Error>
```

### from_code

```rust
pub fn from_code(code: u32) -> Option<Self>
```

> Recover typed variant from raw error code.

### from_raw

```rust
pub fn from_raw(code: u32) -> Option<Self>
```

> Convert a raw `u32` status code to a [`CommonExitCode`].
>
> Returns `None` when the code is outside the reserved range or is
> not a recognized common code (i.e. it is contract-specific).

### get

```rust
pub fn get(env: &Env, agent_id: Symbol, target_chain: TargetChain) -> Option<BridgeProof>
```

> Read the stored proof for an agent and chain, if one exists.

### get_admin

```rust
pub fn get_admin(env: Env) -> Option<Address>
```

### get_agent_health

```rust
pub fn get_agent_health(env: Env, agent_id: Symbol) -> AgentHealth
```

### get_agent_versions

```rust
pub fn get_agent_versions(env: Env, agent_id: Symbol) -> Result<AgentVersionPage, Error>
```

> Return all published versions for `agent_id`, oldest-first.
>
> Returns `Err(Error::NoVersionsFound)` when no versions have been
> registered via `register_agent_version`.

### get_agents

```rust
pub fn get_agents(env: Env, cursor: Option<u32>, limit: Option<u32>) -> AgentPage
```

> Cursor-based paginated agent listing with upper bound on page size (issue #339).
>
> - `cursor`: Starting registration sequence index (defaults to 0 if `None`).
> - `limit`: Number of items requested (defaults to [`DEFAULT_PAGE_SIZE`], capped at [`MAX_PAGE_SIZE`]).
>
> Returns [`AgentPage`] containing matching agents, `next_cursor` for subsequent page,
> and `total_count` of active registered agents.

### get_analytics

```rust
pub fn get_analytics(env: Env, agent_id: Symbol) -> AgentMetrics
```

> Get aggregated analytics for an agent.

### get_audit_config

```rust
pub fn get_audit_config(env: Env) -> AuditConfig
```

> Current audit thresholds.

### get_audit_log

```rust
pub fn get_audit_log(env: Env, before_seq: Option<u64>, limit: u32,) -> Result<AuditPage, Error>
```

> Read a page of audit entries, newest first.
>
> Pass `None` for `before_seq` to start at the newest entry, then the
> returned `next_cursor` to continue. `limit` of `0` uses the default page
> size; anything above `MAX_AUDIT_PAGE_SIZE` is rejected.

### get_audit_total

```rust
pub fn get_audit_total(env: Env) -> u64
```

> Total audit entries ever written, including any whose TTL has lapsed.

### get_bond

```rust
pub fn get_bond(env: Env, agent_id: Symbol) -> Option<bond::BondRecord>
```

> Read an agent's bond balance and lifecycle state.

### get_bond_reward_pool

```rust
pub fn get_bond_reward_pool(env: Env) -> i128
```

> Read value available for protocol bond rewards.

### get_bridge_proof

```rust
pub fn get_bridge_proof(env: Env, agent_id: Symbol, target_chain: TargetChain,) -> Option<BridgeProof>
```

> Read the stored bridge proof for an agent and chain, if any.

### get_coordinator

```rust
pub fn get_coordinator(env: Env) -> Option<Address>
```

> Return the configured coordinator, if any.

### get_discovery_stats

```rust
pub fn get_discovery_stats(env: Env) -> DiscoveryStats
```

> Retrieve aggregate discovery oracle statistics.

### get_error

```rust
pub fn get_error(env: Env, error_id: BytesN<32>) -> Option<ErrorEntry>
```

> Fetch a single error entry (for tests / off-chain indexing).
> Extends the entry's storage TTL on access, like agent records.

### get_error_ttl

```rust
pub fn get_error_ttl(env: Env) -> u64
```

> Read the currently configured error retention (defaults if never set).

### get_gas_config

```rust
pub fn get_gas_config(env: Env) -> GasConfig
```

### get_leaderboard

```rust
pub fn get_leaderboard(env: Env, metric: Symbol, limit: u32) -> Vec<LeaderboardEntry>
```

> Get top N agents by a configurable metric.

### get_min_bond

```rust
pub fn get_min_bond(env: Env) -> i128
```

> Read the current minimum bond from instance storage, falling back to the
> compile-time default (10 XLM = 100_000_000 stroops).

### get_multisig_config

```rust
pub fn get_multisig_config(env: Env) -> Option<MultisigConfig>
```

### get_proposal

```rust
pub fn get_proposal(env: Env, proposal_id: u64) -> Result<Proposal, Error>
```

### get_reputation

```rust
pub fn get_reputation(env: Env, agent_id: Symbol) -> Result<ReputationScore, Error>
```

> Return the current score with its last-update timestamp, applying lazy
> decay for whole elapsed epochs. Decay is computed on read (no timer);
> when epochs elapsed, the record is written back and `ReputationDecayed`
> is emitted. Unknown agents are `NotFound`; registered agents without a
> record yet report a zero score stamped at `now`.

### get_reputation_config

```rust
pub fn get_reputation_config(env: Env) -> ReputationConfig
```

> Return the active decay schedule (defaults: 5% per weekly epoch).

### get_sla_status

```rust
pub fn get_sla_status(env: Env, agent_id: Symbol) -> Option<(AgentMetrics, u32)>
```

> Get SLA status and compliance percentage for an agent.

### get_storage_config

```rust
pub fn get_storage_config(env: Env) -> StorageConfig
```

> Read storage limits configuration.

### get_total_agents

```rust
pub fn get_total_agents(env: Env) -> u32
```

> Return total active registered agents count (issue #943).

### get_upgrade_status

```rust
pub fn get_upgrade_status(env: Env) -> UpgradeStatus
```

> Get current upgrade status

### initialize

```rust
pub fn initialize(env: &Env, agent: &AgentRecord)
```

### initialize

```rust
pub fn initialize(env: Env, admin: Address) -> Result<(), Error>
```

### initiate_bond_return

```rust
pub fn initiate_bond_return(env: Env, agent_id: Symbol) -> Result<(), Error>
```

> Begin the bond cooldown for an agent.

### is_agent_frozen

```rust
pub fn is_agent_frozen(env: Env, agent_id: Symbol) -> bool
```

### is_authorized_caller

```rust
pub fn is_authorized_caller(env: Env, caller: Address) -> bool
```

### is_live

```rust
pub fn is_live(env: Env, agent_id: Symbol, max_age_ledgers: u32) -> bool
```

> `true` when `agent_id` sent a heartbeat no more than `max_age_ledgers`
> ledgers ago. An age equal to `max_age_ledgers` is still live; one more
> ledger makes it stale. Agents that never sent a heartbeat are not live.

### is_paused

```rust
pub fn is_paused(env: Env) -> bool
```

### is_trusted_contract

```rust
pub fn is_trusted_contract(env: Env, contract: Address) -> bool
```

### issue

```rust
pub fn issue(env: &Env, agent_id: Symbol, stellar_pubkey: BytesN<32>, target_chain: TargetChain, ttl_secs: u64, signature: BytesN<64>,) -> Result<BridgeProof, Error>
```

> Mint a bridge proof for `agent_id` on `target_chain`.
>
> `ttl_secs` of zero means [`DEFAULT_BRIDGE_TTL_SECS`]. The signature must be
> the agent owner's ed25519 signature over the digest; an invalid one aborts
> the invocation through the host's verification, which does not return.
>
> Re-bridging the same agent to the same chain overwrites the previous proof,
> which is how a proof is rotated.

### label

```rust
pub fn label(&self) -> &'static str
```

> Human-readable label for the exit code.

### list_agents

```rust
pub fn list_agents(env: Env, cursor: Option<u32>, limit: Option<u32>) -> AgentPage
```

> Paginated list function with cursor and limit (issue #943).
>
> ## Gas cost per page
> Bounded cursor-based pagination costs ~45,000 CU (base per-transaction overhead)
> plus ~12,000 CU per agent in the page (reading AgentByIndex + Agent persistent storage
> and batch extending TTLs). Max gas per call is capped by [`MAX_PAGE_SIZE`] (50 items)
> to remain well within a single ledger footprint budget (~645,000 CU max).
>
> - `cursor`: Starting registration sequence index (defaults to 0 if `None`).
> - `limit`: Number of items requested (defaults to [`DEFAULT_PAGE_SIZE`], capped at [`MAX_PAGE_SIZE`]).
>
> Returns [`AgentPage`] containing matching agents, `next_cursor` for subsequent page,
> and `total_count` of active registered agents.

### load

```rust
pub fn load(env: &Env, agent_id: &Symbol) -> Result<BondRecord, Error>
```

### lock_bond_for_dispute

```rust
pub fn lock_bond_for_dispute(env: Env, caller: Address, agent_id: Symbol) -> Result<(), Error>
```

> Reserve an agent's bond until its dispute is finally resolved.

### lookup_agents

```rust
pub fn lookup_agents(env: Env, capability: Symbol) -> Vec<AgentRecord>
```

### lookup_agents_paginated

```rust
pub fn lookup_agents_paginated(env: Env, capability: Symbol, offset: u32, limit: u32,) -> Result<Vec<AgentRecord>, Error>
```

> Return a cursor-paginated list of agent records for a given capability.

### lookup_agents_versioned

```rust
pub fn lookup_agents_versioned(env: Env, capability: Symbol, version_constraint: Option<AgentVersion>,) -> Vec<AgentRecord>
```

> Look up agents by capability with an optional version constraint.
>
> When `version_constraint` is `None` this behaves identically to
> `lookup_agents`.  When a constraint is provided only the latest
> non-superseded version of each agent that satisfies
> `agent_version >= constraint` is included.

### page

```rust
pub fn page(env: &Env, before_seq: Option<u64>, limit: u32) -> Result<AuditPage, Error>
```

> Read a page of audit entries, newest first.
>
> `before_seq` is exclusive: pass `None` to start at the newest entry, or the
> `next_cursor` from the previous page to continue. Entries whose TTL has
> lapsed are skipped rather than ending the page, so an expired record in the
> middle of the range does not truncate the history behind it.

### pause

```rust
pub fn pause(env: Env) -> Result<(), Error>
```

### propose_operation

```rust
pub fn propose_operation(env: Env, proposer: Address, action: AdminAction, expiry_seconds: Option<u64>,) -> Result<u64, Error>
```

### record

```rust
pub fn record(env: &Env, caller: &Address, operation: Symbol, target: Option<Symbol>, amount_stroops: i128,) -> u64
```

> Write one audit entry and run the anomaly checks over it.
>
> `amount_stroops` is zero for operations that move no value. Returns the
> sequence number written.

### record_heartbeat

```rust
pub fn record_heartbeat(env: Env, agent_id: Symbol) -> Result<(), Error>
```

> Stamp the current ledger sequence as `agent_id`'s latest heartbeat.
> Only the agent's owner may call this.

### record_task_completion

```rust
pub fn record_task_completion(env: Env, caller: Address, agent_id: Symbol, success: bool, response_time: u32, earnings: i128,) -> Result<(), Error>
```

> Record task completion for an agent's analytics.

### record_task_outcome

```rust
pub fn record_task_outcome(env: Env, caller: Address, agent_id: Symbol, success: bool, score_delta: i32, task_id: Symbol,) -> Result<(), Error>
```

> Record an idempotent task outcome. `score_delta` uses the registry's
> fixed-point score units; failed tasks cannot increase the score.

### register_agent

```rust
pub fn register_agent(env: Env, record: AgentRecord) -> Result<(), Error>
```

### register_agent_version

```rust
pub fn register_agent_version(env: Env, record: AgentRecord, version_str: soroban_sdk::String,) -> Result<(), Error>
```

> Publish a new capability version for an existing registered agent.
>
> - `version_str` must be `"major.minor.patch"` semver.
> - The new version must be strictly greater than any previously published
>   version (prevents version rollback).
> - The previous latest version (if any) is marked `superseded = true` and
>   an [`AgentVersionSupersededEvent`] is emitted for it.
> - An [`AgentVersionPublishedEvent`] is emitted for the new version.
>
> The base `AgentRecord` must already exist (registered via
> `register_agent`).  This function does **not** modify the base record —
> it creates a parallel versioned history.

### register_agents

```rust
pub fn register_agents(env: Env, agents: Vec<AgentRecord>) -> Vec<BatchResult>
```

### release_bond_after_dispute

```rust
pub fn release_bond_after_dispute(env: Env, caller: Address, agent_id: Symbol,) -> Result<(), Error>
```

> Release a reserved bond after a final ruling that does not slash it.

### remove_authorized_caller

```rust
pub fn remove_authorized_caller(env: Env, caller: Address) -> Result<(), Error>
```

### report_error

```rust
pub fn report_error(env: Env, error_id: BytesN<32>, reporter: Address, message: String,) -> Result<(), Error>
```

### resolve_errors

```rust
pub fn resolve_errors(env: Env, error_ids: Vec<BytesN<32>>, resolution: Resolution,) -> Result<Vec<VoidBatchResult>, Error>
```

> Resolve multiple errors in one transaction (atomic all-or-nothing).
>
> Validates every id first; writes only if all succeed. Per-item results
> are always returned so callers can see which ids failed validation.

### restore_slashed_bond

```rust
pub fn restore_slashed_bond(env: Env, agent_id: Symbol, amount_stroops: i128,) -> Result<i128, Error>
```

> Restore a slashed bond. The original owner must replenish the bond
> before the agent identity can be registered again.

### revoke

```rust
pub fn revoke(env: &Env, agent_id: Symbol, target_chain: TargetChain, revoked_by: Address,) -> Result<(), Error>
```

> Drop a proof before its expiry.
>
> Only affects this registry's record: a verifier that checks the signature
> offline cannot learn about the revocation, which is why proof lifetimes are
> capped at [`MAX_BRIDGE_TTL_SECS`].

### revoke_bridge_proof

```rust
pub fn revoke_bridge_proof(env: Env, caller: Address, agent_id: Symbol, target_chain: TargetChain,) -> Result<(), Error>
```

> Revoke a bridge proof before its expiry.
>
> `caller` must be either the agent's owner or the registry admin; the
> admin is allowed so a compromised agent key cannot strand a live proof.
> Soroban cannot attempt an authorisation and fall back, so the caller is
> named explicitly and checked before `require_auth`.
>
> This only clears the registry's record: a verifier checking the
> signature offline cannot learn about the revocation, which is why proof
> lifetimes are capped at `bridge::MAX_BRIDGE_TTL_SECS`.

### reward_bond

```rust
pub fn reward_bond(env: Env, agent_id: Symbol, amount_stroops: i128) -> Result<(), Error>
```

> Reward an active agent using value accumulated from bond slashes.

### reward_pool

```rust
pub fn reward_pool(env: &Env) -> i128
```

### save

```rust
pub fn save(env: &Env, agent_id: &Symbol, record: &BondRecord)
```

### set_admin

```rust
pub fn set_admin(env: Env, new_admin: Address) -> Result<(), Error>
```

### set_audit_config

```rust
pub fn set_audit_config(env: Env, config: AuditConfig) -> Result<(), Error>
```

> Replace the audit thresholds. Admin only.

### set_config

```rust
pub fn set_config(env: &Env, config: AuditConfig) -> Result<(), Error>
```

> Replace the audit thresholds. Admin-only; validated by the caller.

### set_coordinator

```rust
pub fn set_coordinator(env: Env, coordinator: Address) -> Result<(), Error>
```

> Designate the coordinator worker authorized to post reputation updates.
> Admin-only; the admin remains authorized as a fallback so automation
> never needs master admin keys, but admin access is never locked out.

### set_dispute_resolver

```rust
pub fn set_dispute_resolver(env: Env, resolver: Address) -> Result<(), Error>
```

> Admin: configure the dispute-resolution contract allowed to slash bonds.

### set_error_ttl

```rust
pub fn set_error_ttl(env: Env, ttl_ledgers: u64) -> Result<(), Error>
```

> Configure how many ledger sequences newly reported errors live for
> before becoming eligible for `cleanup_expired_errors`.

### set_gas_config

```rust
pub fn set_gas_config(env: Env, config: GasConfig) -> Result<(), Error>
```

> Override empirical gas parameters stored in instance config.

### set_min_bond

```rust
pub fn set_min_bond(env: Env, amount_stroops: i128) -> Result<(), Error>
```

> Admin: set the minimum bond required for agent registration (stroops).

### set_multisig_config

```rust
pub fn set_multisig_config(env: Env, caller: Address, admins: Vec<Address>, threshold: u32, timelock_delay: u64,) -> Result<(), Error>
```

### set_reputation_config

```rust
pub fn set_reputation_config(env: Env, decay_pct: u32, epoch_secs: u64) -> Result<(), Error>
```

> Update the decay schedule. `epoch_secs` must be > 0 and
> `decay_pct` must be ≤ 100; anything else is `InvalidConfig`.

### set_sla

```rust
pub fn set_sla(env: Env, agent_id: Symbol, max_response_time: u32, min_uptime: u32, min_quality_score: u32,) -> Result<(), Error>
```

> Set SLA terms for an agent.

### set_storage_config

```rust
pub fn set_storage_config(env: Env, config: StorageConfig) -> Result<(), Error>
```

> Update storage configuration (admin only).

### set_trusted_contract

```rust
pub fn set_trusted_contract(env: Env, contract: Address, trusted: bool) -> Result<(), Error>
```

> Admin: manage trusted cross-contract caller allowlist.

### slash_bond

```rust
pub fn slash_bond(env: Env, agent_id: Symbol, percentage: u32, reason: String,) -> Result<(), Error>
```

> Admin: slash a percentage of an agent's bond for a stated reason.

### slash_bond_amount

```rust
pub fn slash_bond_amount(env: Env, agent_id: Symbol, penalty_stroops: i128,) -> Result<(), Error>
```

> Admin: slash an agent's bond by an absolute amount (legacy multisig API).

### slash_bond_from_dispute

```rust
pub fn slash_bond_from_dispute(env: Env, caller: Address, agent_id: Symbol, percentage: u32, reason: String,) -> Result<i128, Error>
```

> Slash a percentage of the bond after a verified dispute resolution.
> Only the configured dispute contract may invoke this entry point.

### start_cooldown

```rust
pub fn start_cooldown(env: &Env, agent_id: &Symbol, expiry_ledger: u32) -> Result<(), Error>
```

### total_agents

```rust
pub fn total_agents(env: Env) -> u32
```

> Read current total agent count.

### unfreeze_agent

```rust
pub fn unfreeze_agent(env: Env, agent_id: Symbol) -> Result<(), Error>
```

### unpause

```rust
pub fn unpause(env: Env) -> Result<(), Error>
```

### update_agent

```rust
pub fn update_agent(env: Env, caller: Address, agent_id: Symbol, endpoint: Option<String>, capability: Option<Symbol>, price_stroops: Option<i128>,) -> Result<(), Error>
```

> Batch-register agents atomically.
> Update an existing agent's metadata in place (#1152).
>
> Only the registering owner may call this; each field is optional and
> updates independently when supplied, avoiding deregister/re-register
> churn for endpoint or capability changes. Emits an `agent_updt` event
> whose payload distinguishes updated vs unchanged fields.

### update_pricing

```rust
pub fn update_pricing(env: Env, agent_id: Symbol, new_price: i128) -> Result<(), Error>
```

### update_reputation

```rust
pub fn update_reputation(env: Env, caller: Address, agent_id: Symbol, input: ReputationInput,) -> Result<u64, Error>
```

> Score an agent after task completion. Callable by the coordinator (or
> admin fallback). The agent must be registered; component scores are
> clamped to [0, 100] and combined 40/30/20/10 into fixed-point.

### upgrade

```rust
pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>, new_version: String) -> Result<(), Error>
```

### upgrade_contract

```rust
pub fn upgrade_contract(env: Env, new_wasm_hash: BytesN<32>, new_version: String, _description: String,) -> Result<(), Error>
```

> Upgrade the contract with new WASM hash (admin only)

### verify

```rust
pub fn verify(env: &Env, proof: &BridgeProof) -> Result<(), Error>
```

> Check a presented proof against the registry's record.
>
> Returns `Ok(())` only when the proof matches the stored record field for
> field and has not expired. A verification attempt is always reported through
> [`BridgeProofVerifiedEvent`], including failures, so an indexer can see a
> chain repeatedly presenting stale proofs.

### verify_agent_eligible

```rust
pub fn verify_agent_eligible(env: Env, agent_id: Symbol) -> Result<(), Error>
```

> Cross-contract eligibility check helper.
>
> Verifies that `agent_id` refers to a registered, unfrozen, solvent agent.

### verify_bridge_proof

```rust
pub fn verify_bridge_proof(env: Env, proof: BridgeProof) -> Result<(), Error>
```

> Check a presented bridge proof against the registry's record.
>
> Returns `Ok(())` only when the proof matches field for field and has not
> expired. Every attempt, successful or not, emits a
> `BridgeProofVerifiedEvent`.

## dispute

### create_escrow

```rust
pub fn create_escrow(env: Env, task_id: BytesN<32>, payer: Address, agent: Address, agent_id: Symbol, token: Address, amount: i128,) -> Result<Escrow, Error>
```

> Deposit `amount` of `token` from `payer` as the payment for `task_id`,
> payable to `agent`. Opens a 48-hour dispute window.

### get_arbitrators

```rust
pub fn get_arbitrators(env: Env) -> Result<Vec<Address>, Error>
```

### get_dispute

```rust
pub fn get_dispute(env: Env, task_id: BytesN<32>) -> Result<DisputeRecord, Error>
```

### get_escrow

```rust
pub fn get_escrow(env: Env, task_id: BytesN<32>) -> Result<Escrow, Error>
```

### get_staking

```rust
pub fn get_staking(env: Env) -> Option<StakingConfig>
```

### initialize

```rust
pub fn initialize(env: Env, admin: Address, arbitrators: Vec<Address>) -> Result<(), Error>
```

> One-time setup with exactly three distinct arbitrators. The arbitrator
> set cannot be changed afterwards.

### open_dispute

```rust
pub fn open_dispute(env: Env, task_id: BytesN<32>, claimant: Address, reason_hash: BytesN<32>,) -> Result<DisputeRecord, Error>
```

> File a dispute against `task_id`'s escrow. Only the payer may do so,
> within 48 hours of the escrow's creation. Starts a 48-hour
> arbitration window.

### release_escrow

```rust
pub fn release_escrow(env: Env, task_id: BytesN<32>) -> Result<(), Error>
```

> Pay an undisputed escrow to the agent. Anyone may call this once the
> dispute window has passed; before that, only the payer can (by
> accepting the work early).

### resolve

```rust
pub fn resolve(env: Env, task_id: BytesN<32>) -> Result<DisputeVerdict, Error>
```

> Settle the dispute for `task_id`. Callable by anyone once a verdict
> has two votes or the arbitration window has passed (no majority by
> then means `Reject`).

### set_staking

```rust
pub fn set_staking(env: Env, staking: Address, slash_amount: i128) -> Result<(), Error>
```

> Link a staking contract. `slash_amount` (≥ 0) of the agent's bond is
> slashed to the claimant when a dispute is upheld. Admin only.

### vote

```rust
pub fn vote(env: Env, task_id: BytesN<32>, arbitrator: Address, verdict: DisputeVerdict,) -> Result<DisputeRecord, Error>
```

> Cast `arbitrator`'s vote on the dispute for `task_id`. Each arbitrator
> votes once, before the dispute deadline.

## dispute_resolution

### appeal_dispute

```rust
pub fn appeal_dispute(env: Env, dispute_id: Symbol, appellant: Address) -> Result<(), Error>
```

> The losing party may request one appeal during the first ruling's
> appeal window. The appeal receives a fresh bounded voting round.
>
> Only a dispute carrying a provisional ruling (`AppealPending`) can be
> appealed. A dispute with no ruling yet (`Filed`, `EvidencePhase`,
> `Voting`) returns [`Error::NotResolved`]; a finalized dispute
> (`Resolved`) returns [`Error::DisputeAlreadyResolved`].

### code

```rust
pub fn code(&self) -> u32
```

### estimate

```rust
pub fn estimate(operation: Symbol, juror_count: u32) -> u64
```

### estimate_gas

```rust
pub fn estimate_gas(_env: Env, operation: Symbol, juror_count: u32) -> u64
```

> Estimate the CPU-instruction cost of `operation` for a dispute with
> `juror_count` jurors. Backed by the calibrated model in [`gas`].

### file_dispute

```rust
pub fn file_dispute(env: Env, task_id: Symbol, filer: Address, agent_id: Address, reason: String,) -> Result<Symbol, Error>
```

> File a dispute. The task ID is the unique dispute ID and the agent ID is
> the agent's Stellar address, allowing evidence authorization on-chain.

### finalize_dispute

```rust
pub fn finalize_dispute(env: Env, dispute_id: Symbol) -> Result<(), Error>
```

> Finalize an unappealed ruling after its appeal window expires. This is
> the only path that emits settlement amounts for the escrow coordinator.

### from_code

```rust
pub fn from_code(code: u32) -> Option<Self>
```

### get_admin

```rust
pub fn get_admin(env: Env) -> Option<Address>
```

> Returns the current admin address.

### get_agent_bond

```rust
pub fn get_agent_bond(env: Env, agent_id: Address) -> i128
```

### get_arbiter_pool

```rust
pub fn get_arbiter_pool(env: Env) -> Option<Vec<Address>>
```

> Get the current 3-arbiter pool.

### get_dispute

```rust
pub fn get_dispute(env: Env, dispute_id: Symbol) -> Option<Dispute>
```

### get_evidence

```rust
pub fn get_evidence(env: Env, dispute_id: Symbol, evidence_id: u32) -> Option<Evidence>
```

### get_evidence_count

```rust
pub fn get_evidence_count(env: Env, dispute_id: Symbol) -> u32
```

### get_reputation

```rust
pub fn get_reputation(env: Env, account: Address) -> u32
```

### get_vote

```rust
pub fn get_vote(env: Env, dispute_id: Symbol, voter: Address) -> Option<Vote>
```

### initialize

```rust
pub fn initialize(env: Env, admin: Address) -> Result<(), Error>
```

> Initialize the contract once.

### is_paused

```rust
pub fn is_paused(env: Env) -> bool
```

### pause

```rust
pub fn pause(env: Env) -> Result<(), Error>
```

> Admin: pause.

### resolve

```rust
pub fn resolve(env: Env, dispute_id: Symbol) -> Result<DisputeOutcome, Error>
```

> Record the outcome after a voting round. The first outcome is provisional;
> an unappealed ruling must be finalized after its appeal window.
>
> Resolution is only permitted once the voting window has closed, i.e.
> `now >= voting_deadline`. Calling earlier returns
> [`Error::VotingStillOpen`]; calling on a finalized dispute returns
> [`Error::DisputeAlreadyResolved`].

### set_admin

```rust
pub fn set_admin(env: Env, new_admin: Address) -> Result<(), Error>
```

> Admin: transfer admin rights. Requires authorization from both current and new admin.

### set_agent_bond

```rust
pub fn set_agent_bond(env: Env, agent_id: Address, bond_amount: i128) -> Result<(), Error>
```

> Record a bond snapshot for provisional ruling details. Final slashes
> are computed from the registry's live bond balance.

### set_agent_registry

```rust
pub fn set_agent_registry(env: Env, registry: Address) -> Result<(), Error>
```

> Admin: configure the registry contract that owns agent bond records.

### set_agent_registry_id

```rust
pub fn set_agent_registry_id(env: Env, agent: Address, registry_agent_id: Symbol,) -> Result<(), Error>
```

> Admin: map the dispute-party address to its registry agent identifier.

### set_arbiter_pool

```rust
pub fn set_arbiter_pool(env: Env, arbiters: Vec<Address>) -> Result<(), Error>
```

> Admin: set the fixed 3-arbiter pool for 2-of-3 voting protocol.
> Must be exactly 3 unique addresses. Replaces any previous pool.

### set_reputation

```rust
pub fn set_reputation(env: Env, account: Address, reputation: u32) -> Result<(), Error>
```

> Set the registry-sourced reputation used for voter eligibility and
> ruling consequences. Reputation is bounded to 0..=100.

### set_task_escrow

```rust
pub fn set_task_escrow(env: Env, task_id: Symbol, amount: i128) -> Result<(), Error>
```

> Record escrow associated with a task. The final `resolved` event supplies
> destination amounts to the configured payment coordinator.

### set_voters

```rust
pub fn set_voters(env: Env, voters: Vec<Address>) -> Result<(), Error>
```

> Configure the bounded pool of registered voters. Their reputation must
> be set to at least 3 with `set_reputation` before they can vote.

### slash_bond

```rust
pub fn slash_bond(env: Env, dispute_id: Symbol, percentage: u32, reason: String,) -> Result<i128, Error>
```

> Admin: Manually slash an agent's bond for a specific dispute.
>
> Supports partial (percentage < 100) or full (percentage = 100) slashing.
> This can be called during or after dispute resolution for additional
> penalties or enforcement actions.
>
> * `dispute_id` — the dispute related to the slashing
> * `percentage` — slash percentage (0-100), where 100 = full bond forfeit
> * `reason` — human-readable reason for the slash
>
> Returns the amount slashed. Emits `(dispute, bnd_slsh)`.

### submit_evidence

```rust
pub fn submit_evidence(env: Env, dispute_id: Symbol, submitter: Address, evidence_hash: BytesN<32>,) -> Result<u32, Error>
```

> Submit evidence during the 48-hour evidence phase. Only either dispute
> party may submit evidence, and each submission is recorded persistently.

### unpause

```rust
pub fn unpause(env: Env) -> Result<(), Error>
```

### vote

```rust
pub fn vote(env: Env, dispute_id: Symbol, voter: Address, ruling: VoteSide,) -> Result<(), Error>
```

> Cast one vote during the 72-hour voting phase. A voter must be in the
> registered voter pool and have reputation of at least 3.

### vote_as_arbiter

```rust
pub fn vote_as_arbiter(env: Env, dispute_id: Symbol, arbiter: Address, ruling: VoteSide,) -> Result<(), Error>
```

> Cast a binding arbiter vote (2-of-3 protocol). Voter must be in the
> configured 3-arbiter pool. Requires exactly 2 matching votes to bind.

## error-registry

### admin

```rust
pub fn admin(env: Env) -> Option<Address>
```

### cleanup_expired_errors

```rust
pub fn cleanup_expired_errors(env: Env, max_batch: u32) -> CleanupStats
```

### contract_version

```rust
pub fn contract_version(env: Env) -> String
```

> Return the deployed contract version.

### count_active_by_code

```rust
pub fn count_active_by_code(env: Env, error_code: u32) -> u32
```

### emergency_rollback

```rust
pub fn emergency_rollback(env: Env, _rollback_wasm_hash: BytesN<32>, rollback_version: String,) -> Result<(), Error>
```

### estimate_migration_gas

```rust
pub fn estimate_migration_gas(_env: Env, _target_version: String) -> u64
```

### get_admin

```rust
pub fn get_admin(env: Env) -> Option<Address>
```

### get_error

```rust
pub fn get_error(env: Env, error_id: BytesN<32>) -> Option<ErrorRecord>
```

### get_error_stats

```rust
pub fn get_error_stats(env: Env) -> Map<u32, u32>
```

> Return a map from error code to count of active errors under that code.

### get_errors_by_agent

```rust
pub fn get_errors_by_agent(env: Env, agent_id: Symbol) -> Vec<ErrorRecord>
```

> Return all active error records submitted by `agent_id`.

### get_errors_by_code

```rust
pub fn get_errors_by_code(env: Env, error_code: u32) -> Vec<ErrorRecord>
```

### initialize

```rust
pub fn initialize(env: Env, admin: Address) -> Result<(), Error>
```

### is_paused

```rust
pub fn is_paused(env: Env) -> bool
```

### pause

```rust
pub fn pause(env: Env) -> Result<(), Error>
```

### post_upgrade_hook

```rust
pub fn post_upgrade_hook(env: Env, old_version: String, new_version: String,) -> Result<(), Error>
```

### pre_upgrade_hook

```rust
pub fn pre_upgrade_hook(env: Env, new_version: String, _new_wasm_hash: BytesN<32>,) -> Result<Vec<String>, Error>
```

### submit_error

```rust
pub fn submit_error(env: Env, error_id: BytesN<32>, error_code: u32, message: Symbol, agent_id: Symbol, ttl_seconds: u64,) -> Result<(), Error>
```

### unpause

```rust
pub fn unpause(env: Env) -> Result<(), Error>
```

### upgrade

```rust
pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>, new_version: String) -> Result<(), Error>
```

> Upgrade this contract's WASM. Only the admin may call this.

### upgrade_contract

```rust
pub fn upgrade_contract(env: Env, new_wasm_hash: BytesN<32>, new_version: String, _description: String,) -> Result<(), Error>
```

## error-resolver

### add_authorized_caller

```rust
pub fn add_authorized_caller(env: Env, caller: Address) -> Result<(), ContractError>
```

> Allowlists a contract address (e.g. agent-registry) to call
> `record_error` and `clear_agent_errors`. Admin only.

### add_signer

```rust
pub fn add_signer(env: Env, proposer: Address, signer: Address) -> Result<(), ContractError>
```

> Adds a signer. The caller must be an existing signer.

### all_mappings

```rust
pub fn all_mappings(&self) -> &HashMap<(ErrorCategory, String), String>
```

> Get a reference to the internal mappings map.

### approve_allowlist_op

```rust
pub fn approve_allowlist_op(env: Env, approver: Address, op_id: BytesN<32>,) -> Result<(), ContractError>
```

> Approves a pending allowlist operation. The approver must be a signer
> who hasn't already approved this operation.

### clear_agent_errors

```rust
pub fn clear_agent_errors(env: Env, caller: Address, agent_id: Symbol,) -> Result<(), ContractError>
```

> Clears the error ledger for `agent_id`. `caller` must be an
> allowlisted contract. This is what `agent-registry` calls when an
> agent is deregistered, so errors don't outlive the agent record.

### contract_error_codes

```rust
pub fn contract_error_codes(&self, contract: &str) -> Vec<u32>
```

> All codes known for `contract`, sorted ascending.

### execute_allowlist_op

```rust
pub fn execute_allowlist_op(env: Env, executor: Address, op_id: BytesN<32>,) -> Result<(), ContractError>
```

> Executes a pending allowlist operation after quorum is met and
> timelock has expired. Removes the op from the pending list.

### from_toml

```rust
pub fn from_toml(content: &str) -> Result<Self, toml::de::Error>
```

> Load the resolver from a custom TOML string content.

### get_admin

```rust
pub fn get_admin(env: Env) -> Option<Address>
```

### get_agent_error_count

```rust
pub fn get_agent_error_count(env: Env, agent_id: Symbol) -> u32
```

> Read-only: number of errors on record for `agent_id`, 0 if none.

### get_audit_log

```rust
pub fn get_audit_log(env: Env) -> Vec<AuditEntry>
```

### get_pending_op

```rust
pub fn get_pending_op(env: Env, op_id: BytesN<32>) -> Option<PendingOp>
```

### get_quorum

```rust
pub fn get_quorum(env: Env) -> u32
```

### get_signers

```rust
pub fn get_signers(env: Env) -> Vec<Address>
```

### global_resolver

```rust
pub fn global_resolver() -> &'static ErrorResolver
```

> Global static resolver instance initialized once on first access.

### initialize

```rust
pub fn initialize(env: Env, admin: Address) -> Result<(), ContractError>
```

### is_authorized_caller

```rust
pub fn is_authorized_caller(env: Env, caller: Address) -> bool
```

### is_paused

```rust
pub fn is_paused(env: Env) -> bool
```

> Returns whether the contract is currently paused.

### lookup

```rust
pub fn lookup(&self, category: ErrorCategory, code: ErrorCode) -> Option<&str>
```

> Lookup a suggestion using category and error code enums.

### lookup_contract_error

```rust
pub fn lookup_contract_error(&self, contract: &str, code: u32) -> Option<&ContractErrorEntry>
```

> Lookup the entry for a contract-specific error code.

### lookup_str

```rust
pub fn lookup_str(&self, category: ErrorCategory, code: &str) -> Option<&str>
```

> Lookup a suggestion using category enum and string representation of the error code.

### lookup_suggestion

```rust
pub fn lookup_suggestion(category: ErrorCategory, code: ErrorCode) -> Option<&'static str>
```

> Lookup a suggestion globally using enums.

### lookup_suggestion_str

```rust
pub fn lookup_suggestion_str(category: ErrorCategory, code: &str) -> Option<&'static str>
```

> Lookup a suggestion globally using category enum and string code.

### new

```rust
pub fn new() -> Self
```

> Create a new resolver by loading the embedded TOML database.

### pause

```rust
pub fn pause(env: Env) -> Result<(), ContractError>
```

> Pause the contract. Only admin can call this.

### propose_allowlist_op

```rust
pub fn propose_allowlist_op(env: Env, proposer: Address, op_type: Symbol, target: Address,) -> Result<BytesN<32>, ContractError>
```

> Proposes an allowlist add/remove operation with a timelock.
> The proposer must be a signer. Returns the operation ID.

### record_error

```rust
pub fn record_error(env: Env, caller: Address, agent_id: Symbol) -> Result<u32, ContractError>
```

> Records an error occurrence for `agent_id`. `caller` must be an
> allowlisted contract (see `add_authorized_caller`) and must be the
> genuine direct invoker of this call.

### remove_authorized_caller

```rust
pub fn remove_authorized_caller(env: Env, caller: Address) -> Result<(), ContractError>
```

> Revokes a previously allowlisted caller. Admin only.

### remove_signer

```rust
pub fn remove_signer(env: Env, proposer: Address, signer: Address,) -> Result<(), ContractError>
```

> Removes a signer. The caller must be an existing signer. Quorum
> must not exceed the remaining signer count.

### resolve_contract_error

```rust
pub fn resolve_contract_error(&self, contract: &str, code: u32) -> &str
```

> Resolve a contract-specific error code to a fix suggestion, returning
> [`UNKNOWN_CONTRACT_ERROR_FALLBACK`] when no entry exists.

### set_quorum

```rust
pub fn set_quorum(env: Env, new_quorum: u32) -> Result<(), ContractError>
```

> Sets the quorum threshold. Only the admin can call this.

### unpause

```rust
pub fn unpause(env: Env) -> Result<(), ContractError>
```

> Unpause the contract. Only admin can call this.

## oracle_manager

### get_admin

```rust
pub fn get_admin(env: Env) -> Result<Address, Error>
```

> Return the admin address.

### get_authorized_oracles

```rust
pub fn get_authorized_oracles(env: Env) -> Vec<Address>
```

> All addresses currently allowed to call `update_price`.

### get_fallback_price

```rust
pub fn get_fallback_price(env: Env, pair: Symbol) -> Option<i128>
```

> Return the admin-set fallback price for `pair`, if any.

### get_oracle

```rust
pub fn get_oracle(env: Env) -> Option<Address>
```

> Return the configured oracle address, if any.

### get_reported_price

```rust
pub fn get_reported_price(env: Env, pair: Symbol) -> Option<ReportedPrice>
```

> Latest price pushed for `pair` by an authorized oracle, if any.

### initialize

```rust
pub fn initialize(env: Env, admin: Address, oracle: Option<Address>) -> Result<(), Error>
```

> Initialise the Oracle Manager.
>
> # Arguments
>
> * `admin`  – Address that will manage oracle selection and fallback prices.
> * `oracle` – Optional price-feed contract to read live prices from.
>   `None` starts in fallback-only mode; it can be set later with
>   `set_oracle`.

### is_authorized_oracle

```rust
pub fn is_authorized_oracle(env: Env, oracle: Address) -> bool
```

> Whether `oracle` may call `update_price`.

### is_paused

```rust
pub fn is_paused(env: Env) -> bool
```

> Return whether contract is paused.

### pause

```rust
pub fn pause(env: Env) -> Result<(), Error>
```

> Pause the contract. Only admin can call this.

### register_oracle

```rust
pub fn register_oracle(env: Env, oracle: Address) -> Result<(), Error>
```

> Admin: authorize `oracle` to push prices with `update_price`.

### remove_oracle

```rust
pub fn remove_oracle(env: Env, oracle: Address) -> Result<(), Error>
```

> Admin: revoke `oracle`'s permission to push prices. Prices it already
> reported are kept.

### resolve_price

```rust
pub fn resolve_price(env: Env, pair: Symbol) -> Result<ResolvedPrice, Error>
```

> Resolve the current price for `pair` following the priority order:
>
> 1. Live oracle price (if oracle configured and price is fresh)
> 2. Admin-set fallback price
> 3. The oracle's typed failure (`FeedNotFound`, `PriceStale`,
>    `OraclePaused`, `OracleNotInitialized`, `OracleCallFailed`), or
>    `NoPriceAvailable` when no oracle is configured
>
> A stale oracle response is **never** returned; the fallback is used
> instead and the result is tagged `PriceSource::Fallback`.

### set_admin

```rust
pub fn set_admin(env: Env, new_admin: Address) -> Result<(), Error>
```

> Transfer admin rights to a new address. Requires authorization from both current and new admin.

### set_fallback_price

```rust
pub fn set_fallback_price(env: Env, pair: Symbol, price: i128) -> Result<(), Error>
```

> Set (or overwrite) the admin-controlled fallback price for `pair`.
>
> The fallback is used when:
>   * no oracle is configured, or
>   * the oracle returns a stale / missing price.
>
> # Arguments
>
> * `pair`  – Asset pair (must match what the oracle uses, e.g. `XLM_USD`).
> * `price` – Fallback price in stroops (must be > 0).

### set_oracle

```rust
pub fn set_oracle(env: Env, oracle: Option<Address>) -> Result<(), Error>
```

> Select the on-chain oracle to use for live prices.
>
> Pass `None` to remove the oracle and rely entirely on fallback prices.

### unpause

```rust
pub fn unpause(env: Env) -> Result<(), Error>
```

> Unpause the contract. Only admin can call this.

### update_price

```rust
pub fn update_price(env: Env, oracle: Address, pair: Symbol, price: i128) -> Result<(), Error>
```

> Push a price for `pair`. `oracle` must authorize the call and be in
> the authorized oracle set; anyone else is rejected with
> [`Error::OracleNotAuthorized`].

## payment-splitter

### create_split

```rust
pub fn create_split(env: Env, task_id: u64, coordinator: Address, token: Address, recipients: Vec<(Address, u32)>, total_amount: i128,) -> Result<(), Error>
```

> Creates a split and locks `total_amount` tokens from `coordinator`.
> `recipients` is a list of (agent_address, weight_bps) summing to 10000.

### get_split

```rust
pub fn get_split(env: Env, task_id: u64) -> Option<SplitRecord>
```

> Returns the split record for a task.

### mark_completed

```rust
pub fn mark_completed(env: Env, task_id: u64) -> Result<(), Error>
```

> Marks a task as completed. Only coordinator may call.

### refund_split

```rust
pub fn refund_split(env: Env, task_id: u64, _reason: soroban_sdk::String) -> Result<(), Error>
```

> Refunds total_amount back to coordinator. Not allowed if any agent already received payment.

### release_split

```rust
pub fn release_split(env: Env, task_id: u64) -> Result<(), Error>
```

> Atomically releases each agent's proportional share.
> Callable only after all nodes are marked completed.

## payment_router

### create_task_escrow

```rust
pub fn create_task_escrow(env: Env, task_id: u64, coordinator: Address, token: Address, total_amount: i128, amounts: Map<Address, i128>, deadline: u64,) -> Result<(), Error>
```

### get_balance_id

```rust
pub fn get_balance_id(env: Env, task_id: u64, node_id: Address,) -> Option<(BytesN<32>, i128, EscrowStatus)>
```

> Look up the escrow balance for a `(task_id, node_id)` pair (#1156).
>
> Returns `(balance_id, locked_amount, status)`, or `None` for an unknown
> pair. `balance_id` is `sha256(task_id_be || node_xdr)`, so it is stable
> and stays the same after release or refund; `locked_amount` is what was
> originally locked for the node.

### refund_coordinator

```rust
pub fn refund_coordinator(env: Env, task_id: u64) -> Result<(), Error>
```

### release_to_agent

```rust
pub fn release_to_agent(env: Env, task_id: u64, agents: Vec<Address>,) -> Result<(), Error>
```

## price_oracle

### get_admin

```rust
pub fn get_admin(env: Env) -> Result<Address, Error>
```

> Return the admin address.  Useful for on-chain permission checks.

### get_max_age

```rust
pub fn get_max_age(env: Env) -> Result<u64, Error>
```

> Return the currently configured staleness tolerance in seconds.

### get_price

```rust
pub fn get_price(env: Env, pair: Symbol) -> Result<PriceResult, Error>
```

> Return the latest price for `pair`.
>
> Returns `Error::FeedNotFound` if no price has ever been submitted for
> this pair, and `Error::PriceStale` if the most-recent price is older
> than the configured `max_price_age`.
>
> Callers **must not** silently ignore `Error::PriceStale`.

### initialize

```rust
pub fn initialize(env: Env, admin: Address, max_price_age: u64) -> Result<(), Error>
```

> Initialise the contract.  Must be called exactly once.
>
> # Arguments
>
> * `admin`         – Address that will own the feed.
> * `max_price_age` – Staleness tolerance in seconds.  Pass `0` to use
>                     the default of 3 600 s (1 hour).

### is_paused

```rust
pub fn is_paused(env: Env) -> bool
```

> Return whether contract is paused.

### pause

```rust
pub fn pause(env: Env) -> Result<(), Error>
```

> Pause the contract. Only admin can call this.

### set_admin

```rust
pub fn set_admin(env: Env, new_admin: Address) -> Result<(), Error>
```

> Transfer admin rights to a new address. Requires authorization from both current and new admin.

### set_max_price_age

```rust
pub fn set_max_price_age(env: Env, new_max_age: u64) -> Result<(), Error>
```

> Update the staleness tolerance.
>
> * `new_max_age` – New tolerance in seconds (must be > 0).

### submit_price

```rust
pub fn submit_price(env: Env, pair: Symbol, price: i128, timestamp: u64) -> Result<(), Error>
```

> Push a new price observation for `pair`.
>
> The `timestamp` is the off-chain observation time.  It must not exceed
> the current ledger timestamp (no future-dated prices).
>
> # Arguments
>
> * `pair`      – Asset pair symbol (e.g. `XLM_USD`).
> * `price`     – Price in stroops (must be > 0).
> * `timestamp` – Off-chain observation time (Unix seconds, must be within
>                 `max_price_age` of `env.ledger().timestamp()`).

### unpause

```rust
pub fn unpause(env: Env) -> Result<(), Error>
```

> Unpause the contract. Only admin can call this.

## reputation

### add_coordinator

```rust
pub fn add_coordinator(env: Env, coordinator: Address) -> Result<(), Error>
```

> Allow `coordinator` to report task outcomes. Admin only.

### get_leaderboard

```rust
pub fn get_leaderboard(env: Env, limit: u32) -> Result<Vec<(Bytes, i64)>, Error>
```

> Up to `limit` top agents by score, highest first. Agents with equal
> scores keep the order in which they reached that score.

### get_leaderboard_page

```rust
pub fn get_leaderboard_page(env: Env, offset: u32, limit: u32) -> Vec<(Bytes, i64)>
```

> A page of the leaderboard (#1160): up to `limit` agents starting at
> `offset`, highest score first. `limit` above [`MAX_LEADERBOARD`] is
> clamped, and an `offset` past the end returns an empty list.

### get_reputation

```rust
pub fn get_reputation(env: Env, agent_id: Bytes) -> ReputationRecord
```

> The agent's current reputation. An agent with no recorded tasks has a
> zero score, zero tasks and a zero success rate.

### initialize

```rust
pub fn initialize(env: Env, admin: Address) -> Result<(), Error>
```

> One-time setup. `admin` manages the Coordinator allow-list.

### is_coordinator

```rust
pub fn is_coordinator(env: Env, coordinator: Address) -> bool
```

> Whether `coordinator` may call `record_completion`.

### record_completion

```rust
pub fn record_completion(env: Env, coordinator: Address, agent_id: Bytes, task_id: BytesN<32>, success: bool, quality_score: u32,) -> Result<ReputationRecord, Error>
```

> Record the outcome of `task_id` for `agent_id`.
>
> `coordinator` must authorize the call and be on the allow-list.
> `quality_score` (0–100) is added on success; a failure costs
> [`FAILURE_PENALTY`] whatever its quality score. The result is clamped
> to `[MIN_SCORE, MAX_SCORE]`. Returns the agent's updated record.

### remove_coordinator

```rust
pub fn remove_coordinator(env: Env, coordinator: Address) -> Result<(), Error>
```

> Revoke `coordinator`'s permission to report outcomes. Admin only.

### to_record

```rust
pub fn to_record(&self) -> ReputationRecord
```

## staking

### get_dispute_contract

```rust
pub fn get_dispute_contract(env: Env) -> Option<Address>
```

### get_min_stake

```rust
pub fn get_min_stake(env: Env) -> i128
```

### get_open_disputes

```rust
pub fn get_open_disputes(env: Env, agent_id: Symbol) -> u32
```

### get_stake

```rust
pub fn get_stake(env: Env, agent_id: Symbol) -> Result<StakeRecord, Error>
```

### initialize

```rust
pub fn initialize(env: Env, admin: Address, token: Address) -> Result<(), Error>
```

> One-time setup. `token` is the asset stakes are held in (the native
> XLM SAC on Stellar). The minimum stake starts at 10 XLM.

### initiate_unstake

```rust
pub fn initiate_unstake(env: Env, agent_id: Symbol) -> Result<StakeRecord, Error>
```

> Start the 7-day notice period before `unstake`. The agent is no longer
> eligible for tasks from this point.

### is_eligible

```rust
pub fn is_eligible(env: Env, agent_id: Symbol) -> bool
```

> `true` iff the agent is `Active` and holds at least the minimum stake.

### on_dispute_closed

```rust
pub fn on_dispute_closed(env: Env, agent_id: Symbol) -> Result<u32, Error>
```

> Record that a dispute against `agent_id` was resolved. Dispute contract only.

### on_dispute_opened

```rust
pub fn on_dispute_opened(env: Env, agent_id: Symbol) -> Result<u32, Error>
```

> Record that a dispute was opened against `agent_id`. Dispute contract only.

### set_dispute_contract

```rust
pub fn set_dispute_contract(env: Env, dispute_contract: Address) -> Result<(), Error>
```

> Set the dispute contract allowed to slash and track disputes. Admin only.

### set_min_stake

```rust
pub fn set_min_stake(env: Env, amount: i128) -> Result<(), Error>
```

> Change the minimum stake for future eligibility checks. Admin only.

### slash

```rust
pub fn slash(env: Env, agent_id: Symbol, amount: i128, recipient: Address,) -> Result<i128, Error>
```

> Move up to `amount` of the agent's stake to `recipient`. Only the
> configured dispute contract may call this. An `Active` agent left
> below the minimum becomes `Suspended`. Returns the amount slashed,
> which is less than `amount` when the stake is smaller.

### stake

```rust
pub fn stake(env: Env, agent_id: Symbol, owner: Address, amount: i128,) -> Result<StakeRecord, Error>
```

> Deposit `amount` for `agent_id`, signed by `owner`. The agent's total
> stake must reach the minimum, or the call fails with
> `InsufficientStake` and nothing is transferred.

### unstake

```rust
pub fn unstake(env: Env, agent_id: Symbol) -> Result<i128, Error>
```

> Withdraw the full stake to its owner. Requires `initiate_unstake` at
> least `UNSTAKE_NOTICE_SECS` earlier and no open disputes. Returns the
> amount withdrawn.

## task_store

### admin

```rust
pub fn admin(env: Env) -> Option<Address>
```

### cleanup_expired_tasks

```rust
pub fn cleanup_expired_tasks(env: Env, task_ids: Vec<BytesN<32>>,) -> Result<CleanupResult, Error>
```

> Remove all persistent-storage entries for every expired task id in
> `task_ids`.
>
> A task is considered expired once `env.ledger().timestamp()` ≥
> `expires_at`.  For DAG tasks (`DataKey::Task`) the expiry is read from
> the stored `TaskMetadata`; for lifecycle tasks (`DataKey::LifecycleTask`)
> it is re-derived from `created_at` using the same `lifecycle_expires_at`
> formula used at creation time.
>
> For each expired task the following persistent keys are removed:
> `Task`/`LifecycleTask`, `TaskHistory`, `TaskVersionCount`, `TaskCreator`.
> The `CreatorTasks` index is *not* modified here — that is a per-creator
> vector that the host prunes automatically when its own rent window
> expires, and rebuilding it on every cleanup call would cost unbounded gas.
>
> An entry that is not found is silently skipped (idempotent: calling
> cleanup twice on the same id is safe).  Live (non-expired) tasks are
> never touched. The function is permissionless so off-chain keepers do not
> need admin credentials to run it.
>
> `task_ids` is bounded by `MAX_TASK_QUERY_BATCH` (50); a larger batch is
> rejected with [`Error::BatchTooLarge`] to bound per-call gas.

### contract_version

```rust
pub fn contract_version(env: Env) -> String
```

### create_task

```rust
pub fn create_task(env: Env, task_id: BytesN<32>, creator: Address, prompt_hash: BytesN<32>, budget_xlm: i128,) -> Result<(), Error>
```

> Register a new task and seed its version history.
>
> The task starts at [`TaskStatus::Created`] with exactly one history
> record attributed to `creator`. The budget is committed here and is
> immutable for the lifetime of the record; the contract does not escrow
> it, it only records what the creator committed to.
>
> `budget_xlm` is denominated in stroops (1 XLM = 10_000_000 stroops), the
> same unit as `quoted_price_stroops`, and must not be negative.

### estimate

```rust
pub fn estimate(operation: Symbol, count: u32) -> u64
```

### estimate_gas

```rust
pub fn estimate_gas(_env: Env, operation: Symbol, count: u32) -> u64
```

> Estimate the CPU-instruction cost of `operation` over `count` task
> records. Backed by the calibrated model in [`gas`].

### extend_task_ttl

```rust
pub fn extend_task_ttl(env: Env, task_id: BytesN<32>, updater: Address, extension_days: u32,) -> Result<(), Error>
```

> Extend the rent window of an active task by `extension_days` additional
> days (capped so the new total does not exceed `MAX_TTL_DAYS` from now).
>
> Only the task's creator or the configured coordinator may extend a task
> they did not create; the `updater` address must sign via `require_auth`.
>
> The function updates:
>   - `TaskMetadata::expires_at` / `TaskRecord` (the timestamp gate)
>   - The persistent-storage TTL on `Task`/`LifecycleTask`, `TaskHistory`,
>     and `TaskVersionCount` (the rent gate)
>
> Returns [`Error::Expired`] when called on a task whose `expires_at` has
> already passed.  Returns [`Error::InvalidTtl`] when `extension_days` is
> zero or would push the window beyond `MAX_TTL_DAYS`.

### get_admin

```rust
pub fn get_admin(env: Env) -> Option<Address>
```

> Return the current admin address, if set.

### get_coordinator

```rust
pub fn get_coordinator(env: Env) -> Option<Address>
```

### get_history

```rust
pub fn get_history(env: Env, task_id: BytesN<32>) -> Result<Vec<TaskVersionRecord>, Error>
```

> Returns the append-only version history for `task_id`, oldest record
> first.
>
> The first record is always the one written at creation (`Created` for a
> [`TaskRecord`], `Assigned` for a [`TaskMetadata`]); every accepted status
> update appends exactly one further record. Records are never modified or
> deleted, so this is the task's audit trail, and it covers tasks created
> through either submission path.
>
> No transaction hash is included, because a Soroban contract cannot read
> the hash of its own invoking transaction. See [`TaskVersionRecord`] for
> how indexers are expected to recover it.
>
> Returns `Error::NotFound` for an unknown task and `Error::Expired` once
> the task's retention window has passed.

### get_oracle_manager

```rust
pub fn get_oracle_manager(env: Env) -> Option<Address>
```

### get_task

```rust
pub fn get_task(env: Env, task_id: BytesN<32>) -> Result<TaskWithHistory, Error>
```

> Return the full task record together with its version history.
>
> Returns `Error::NotFound` for an unknown task and `Error::Expired` once
> the retention window has passed. The `history` field is identical to
> `get_history(task_id)`; it is included so a caller can render the full
> audit trail from a single read.

### get_task_creator

```rust
pub fn get_task_creator(env: Env, task_id: BytesN<32>) -> Option<Address>
```

> Returns the address that created `task_id`, or `None` if the task is
> unknown or predates the creator index.

### get_task_lifecycle_status

```rust
pub fn get_task_lifecycle_status(env: Env, task_id: BytesN<32>) -> Result<TaskStatus, Error>
```

> Return the current status of a budget-based task.

### get_task_metadata

```rust
pub fn get_task_metadata(env: Env, task_id: BytesN<32>) -> Result<TaskMetadata, Error>
```

### get_task_metadata_batch

```rust
pub fn get_task_metadata_batch(env: Env, task_ids: Vec<BytesN<32>>,) -> Result<Vec<TaskMetadata>, Error>
```

> Read a bounded set of task records in one invocation.

### get_task_status

```rust
pub fn get_task_status(env: Env, task_id: BytesN<32>) -> Result<TaskStatus, Error>
```

### get_tasks_by_creator

```rust
pub fn get_tasks_by_creator(env: Env, creator: Address, cursor: u32, limit: u32) -> TaskPage
```

> Returns one page of the task ids created by `creator`, oldest first.
>
> The per-creator index is a persistent vector, so it is paginated rather
> than returned whole. Start with `cursor: 0`; pass the `next_cursor` from
> the previous page to continue, and stop when `next_cursor` is `None`.
> `limit` is clamped to [`MAX_TASKS_PAGE_SIZE`], and a `limit` of `0`
> returns an empty page that still reports `total` (useful for counting).
>
> Only the most recent [`MAX_TRACKED_TASKS_PER_CREATOR`] task ids are
> retained per creator; older ids are evicted from the index.

### initialize

```rust
pub fn initialize(env: Env, admin: Address) -> Result<(), Error>
```

> Initialise the contract with an admin. Can only be called once.

### is_paused

```rust
pub fn is_paused(env: Env) -> bool
```

> Returns whether the contract is currently paused.

### is_terminal

```rust
pub fn is_terminal(self) -> bool
```

> A status no further transition may leave.
>
> Terminal states are absorbing: `Completed`, `Failed` and `Cancelled` all
> reject every outgoing transition with
> [`Error::InvalidStatusTransition`](crate::Error::InvalidStatusTransition).

### pause

```rust
pub fn pause(env: Env) -> Result<(), Error>
```

> Pause the contract. Only admin can call this.

### set_coordinator

```rust
pub fn set_coordinator(env: Env, coordinator: Option<Address>) -> Result<(), Error>
```

> Set (or clear) the coordinator address.
>
> The coordinator is the off-chain service allowed to drive status
> transitions on tasks it did not create, e.g. to move a task to
> `Assigned` once bidding has closed. It can never move a task out of a
> terminal status, because the transition table rejects that regardless of
> who asks. Admin only.

### set_oracle_manager

```rust
pub fn set_oracle_manager(env: Env, oracle_manager: Option<Address>) -> Result<(), Error>
```

### store_task_metadata

```rust
pub fn store_task_metadata(env: Env, submitter: Address, task_id: BytesN<32>, prompt_hash: BytesN<32>, assigned_agents: Vec<Address>, compressed_dag: Bytes, ttl_days: u32, price_pair: Option<Symbol>,) -> Result<(), Error>
```

### unpause

```rust
pub fn unpause(env: Env) -> Result<(), Error>
```

> Unpause the contract. Only admin can call this.

### update_status

```rust
pub fn update_status(env: Env, task_id: BytesN<32>, new_status: TaskStatus, updater: Address,) -> Result<(), Error>
```

> Move a task to `new_status`, appending one version record.
>
> `updater` must be the task's creator or the coordinator configured by
> the admin; anything else is rejected with
> [`Error::NotAuthorizedUpdater`]. The transition itself must be admitted
> by the state machine, so a terminal task can never move again and no
> caller can skip execution by jumping straight to `Completed`.

### update_task_status

```rust
pub fn update_task_status(env: Env, task_id: BytesN<32>, agent: Address, new_status: TaskStatus,) -> Result<(), Error>
```

### upgrade

```rust
pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>, new_version: String) -> Result<(), Error>
```

## upgrade-manager

### approve_upgrade

```rust
pub fn approve_upgrade(env: Env, approver: Address, proposal_id: u64,) -> Result<(), UpgradeError>
```

> Record a governance member's approval.
>
> The timelock starts on the approval that *reaches the threshold*, not at
> proposal creation. This is an intentional, security-motivated deviation
> from `agent_registry`, which sets `eta` at propose time — under that
> scheme a proposal that sits below threshold past its `eta` becomes
> instantly executable the moment the final approval lands, so the timelock
> never actually delays anything.

### can_rollback

```rust
pub fn can_rollback(env: Env, proposal_id: u64) -> bool
```

> Whether the given proposal can still be rolled back.

### check_compatibility

```rust
pub fn check_compatibility(env: &Env, current: String, target: String,) -> Result<VersionCompatibility, UpgradeableError>
```

> Check if upgrade from one version to another is compatible

### compare_version_bytes

```rust
pub fn compare_version_bytes(a: &[u8], b: &[u8]) -> Option<Ordering>
```

> Semver-style precedence of two raw version tags.
>
> * Numeric components are compared as integers, component-wise; missing
>   trailing components count as `0` (`1.0` == `1.0.0`).
> * A pre-release (`1.0.0-rc.1`) sorts **below** its release (`1.0.0`).
>   Pre-release identifiers are compared per SemVer 2.0 §11: numeric
>   identifiers numerically, alphanumeric ones byte-wise, numeric < alpha,
>   and a shorter identifier list sorts first when all shared ones are equal.
> * Build metadata (`+build.5`) is ignored.
>
> Returns `None` when either tag is malformed (empty/non-numeric component,
> overflow, more than [`MAX_VERSION_COMPONENTS`] components, bad suffix).

### compare_versions

```rust
pub fn compare_versions(a: &String, b: &String) -> Option<Ordering>
```

> [`compare_version_bytes`] over host strings. Tags longer than
> [`MAX_TAG_LEN`] are treated as malformed.

### compare_versions

```rust
pub fn compare_versions(v1: &String, v2: &String) -> Result<Ordering, UpgradeableError>
```

> Semver precedence of two version tags (see
> [`crate::strutil::compare_versions`]): numeric components compare as
> integers (`"1.10.0"` > `"1.9.0"`) and pre-releases sort below their
> release. Malformed tags return [`UpgradeableError::IncompatibleVersion`].

### estimate_migration_complexity

```rust
pub fn estimate_migration_complexity(migration_plan: &MigrationPlan) -> u32
```

> Helper function to estimate migration complexity

### estimate_migration_gas

```rust
pub fn estimate_migration_gas(env: Env, migration_plan: MigrationPlan) -> u64
```

> Estimate gas costs for a migration plan.

### execute_post_upgrade_migration

```rust
pub fn execute_post_upgrade_migration(env: &Env, migration_plan: &MigrationPlan,) -> Result<(), UpgradeError>
```

> Execute post-upgrade migration with progress tracking

### execute_pre_upgrade_validation

```rust
pub fn execute_pre_upgrade_validation(env: &Env, proposal: &UpgradeProposal,) -> Result<Vec<String>, UpgradeError>
```

> Execute pre-upgrade validation checks

### execute_upgrade

```rust
pub fn execute_upgrade(env: Env, executor: Address, proposal_id: u64,) -> Result<(), UpgradeError>
```

> Execute an approved, timelocked proposal: replace this contract's WASM.
>
> Requires BOTH the timelock to have elapsed AND the approval threshold to
> be met. The WASM swap itself is deferred by the host until this
> invocation finishes successfully, so the bookkeeping below still runs
> under the outgoing code.

### generate_migration_steps

```rust
pub fn generate_migration_steps(env: &Env, from_version: &String, to_version: &String,) -> Result<Vec<String>, UpgradeableError>
```

> Generate migration steps based on version difference

### get_admin

```rust
pub fn get_admin(env: Env) -> Option<Address>
```

> Get the current admin.

### get_contract_version

```rust
pub fn get_contract_version(env: Env) -> Option<(ContractVersion, Vec<ContractVersion>)>
```

> Get current version plus the last 5 upgrades in reverse-chronological order.

### get_current_version

```rust
pub fn get_current_version(env: Env) -> Option<ContractVersion>
```

> Get the current contract version.

### get_multisig_config

```rust
pub fn get_multisig_config(env: Env) -> Option<MultisigConfig>
```

> Read the multisig configuration, if one is configured.

### get_proposal

```rust
pub fn get_proposal(env: Env, proposal_id: u64) -> Option<UpgradeProposal>
```

> Read a proposal, resolving the derived `Ready` status.

### get_rollback_info

```rust
pub fn get_rollback_info(env: Env, proposal_id: u64) -> Option<RollbackRecord>
```

> Get rollback information for a proposal, if one is recorded.

### get_version

```rust
pub fn get_version(env: Env, version: String) -> Option<ContractVersion>
```

> Get version history for a specific version.

### get_version_history

```rust
pub fn get_version_history(env: Env) -> Vec<ContractVersion>
```

> Get all version history, newest first (for debugging/auditing).

### initialize

```rust
pub fn initialize(env: Env, admin: Address, initial_version: String, initial_wasm_hash: BytesN<32>,) -> Result<(), UpgradeError>
```

> Initialize the upgrade manager with an admin and initial version.

### is_migration_reversible

```rust
pub fn is_migration_reversible(migration_plan: &MigrationPlan) -> bool
```

> Helper function to check if a migration is reversible

### is_paused

```rust
pub fn is_paused(env: Env) -> bool
```

> Returns whether the contract is currently paused.

### is_terminal

```rust
pub fn is_terminal(&self) -> bool
```

> Terminal states can never transition again.

### is_valid_version

```rust
pub fn is_valid_version(value: &String) -> bool
```

> Returns `true` if `value` represents a valid semantic version string (e.g. "1.0.0", "0.9.0", "99.0.0").

### mock_swap_calls

```rust
pub fn mock_swap_calls(env: &Env) -> Vec<BytesN<32>>
```

> Every hash the mock deployer was asked to swap to (test builds only).

### next_proposal_id

```rust
pub fn next_proposal_id(env: Env) -> u64
```

> Get the proposal id that will be assigned to the next proposal.

### pause

```rust
pub fn pause(env: Env) -> Result<(), UpgradeError>
```

> Pause the contract. Only admin can call this.

### propose_upgrade

```rust
pub fn propose_upgrade(env: Env, proposer: Address, new_version: String, new_wasm_hash: BytesN<32>, description: String, migration_plan: MigrationPlan,) -> Result<u64, UpgradeError>
```

> Create an upgrade proposal and start governance.
>
> Returns the new proposal id. The proposer is recorded as the first
> approver, so a 1-of-N configuration becomes immediately timelocked while
> a higher threshold stays in [`ProposalStatus::Proposed`].

### record_wasm_hash

```rust
pub fn record_wasm_hash(env: &Env, hash: &BytesN<32>)
```

> Record the Wasm hash the contract is running (e.g. at deployment).

### rollback_upgrade

```rust
pub fn rollback_upgrade(env: Env, executor: Address, proposal_id: u64,) -> Result<(), UpgradeError>
```

> Revert this contract's executable to the hash captured at execution.
>
> CODE-ONLY REVERT. This restores the previous WASM; it does **not** undo
> any storage mutation the post-upgrade migration performed. It reuses
> `update_current_contract_wasm` because that is the only primitive the
> platform offers, so "rollback" and "upgrade" are the same operation
> pointed at a different hash.

### set_admin

```rust
pub fn set_admin(env: Env, new_admin: Address) -> Result<(), UpgradeError>
```

> Set a new admin for the upgrade manager.
>
> Intentionally single-signature even when a multisig is configured, so a
> misconfigured signer set can always be repaired.

### set_multisig_config

```rust
pub fn set_multisig_config(env: Env, admins: Vec<Address>, threshold: u32, timelock_delay: u64,) -> Result<(), UpgradeError>
```

> Configure the multisig signer set, threshold, and timelock delay.
>
> Single-signature (admin) on purpose — see [`UpgradeManager::set_admin`].

### starts_with

```rust
pub fn starts_with(value: &String, prefix: &str) -> bool
```

> Returns `true` when `value` begins with `prefix`.
>
> Used for major-version checks such as `"1."`. Like [`str_eq`], a value
> longer than [`MAX_TAG_LEN`] returns `false` instead of panicking.

### stored_wasm_hash

```rust
pub fn stored_wasm_hash(env: &Env) -> Option<BytesN<32>>
```

> The Wasm hash recorded by the last swap, if any.

### str_eq

```rust
pub fn str_eq(value: &String, literal: &str) -> bool
```

> Returns `true` when `value` holds exactly the bytes of `literal`.
>
> Returns `false` for anything longer than [`MAX_TAG_LEN`] rather than
> panicking, so an oversized caller-supplied tag is treated as "no match".

### swap_wasm

```rust
pub fn swap_wasm(env: &Env, hash: &BytesN<32>) -> Result<(), UpgradeableError>
```

> Replace the running contract's Wasm with `hash` and record it.
>
> * On-chain (`wasm32`, no `testutils`): calls
>   `update_current_contract_wasm`.
> * Test / `testutils` builds: a mock deployer appends `hash` to
>   [`MOCK_SWAP_KEY`] so tests can assert the swap target, since the test
>   host cannot load a real replacement Wasm.
> * Any other build (native without `testutils`): returns
>   [`UpgradeableError::SwapUnavailable`] so callers never report an upgrade
>   that did not happen.

### sweep_expired_proposals

```rust
pub fn sweep_expired_proposals(env: Env, caller: Address) -> Result<u32, UpgradeError>
```

> Mark expired, non-terminal proposals as `Expired`.
>
> Bounded by [`MAX_SWEEP_PROPOSALS`] to cap gas. Returns how many
> proposals were transitioned.

### unpause

```rust
pub fn unpause(env: Env) -> Result<(), UpgradeError>
```

> Unpause the contract. Only admin can call this.

### validate_proposal

```rust
pub fn validate_proposal(env: Env, caller: Address, proposal_id: u64,) -> Result<u64, UpgradeError>
```

> Run the pre-upgrade validation hook and estimate migration gas.
