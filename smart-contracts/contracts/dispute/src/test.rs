#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke};
use soroban_sdk::{token, vec, Address, BytesN, Env, IntoVal, Symbol, Vec};

const XLM: i128 = 10_000_000;
const HOUR: u64 = 60 * 60;
const START: u64 = 1_000_000;

struct Setup {
    env: Env,
    id: Address,
    client: DisputeContractClient<'static>,
    token: token::Client<'static>,
    payer: Address,
    agent: Address,
    arbitrators: [Address; 3],
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = START);

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token = token::Client::new(&env, &sac.address());
    let payer = Address::generate(&env);
    let agent = Address::generate(&env);
    token::StellarAssetClient::new(&env, &sac.address()).mint(&payer, &(1_000 * XLM));

    let arbitrators = [
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    ];
    let id = env.register(DisputeContract, ());
    let client = DisputeContractClient::new(&env, &id);
    client.initialize(
        &admin,
        &vec![
            &env,
            arbitrators[0].clone(),
            arbitrators[1].clone(),
            arbitrators[2].clone(),
        ],
    );

    Setup {
        env,
        id,
        client,
        token,
        payer,
        agent,
        arbitrators,
    }
}

fn task(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

fn reason(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[0xab; 32])
}

fn advance(env: &Env, secs: u64) {
    env.ledger().with_mut(|l| l.timestamp += secs);
}

impl Setup {
    fn escrow(&self, n: u8, amount: i128) -> Escrow {
        self.client.create_escrow(
            &task(&self.env, n),
            &self.payer,
            &self.agent,
            &Symbol::new(&self.env, "agent_1"),
            &self.token.address,
            &amount,
        )
    }

    fn open(&self, n: u8) -> DisputeRecord {
        self.client
            .open_dispute(&task(&self.env, n), &self.payer, &reason(&self.env))
    }

    fn vote(&self, n: u8, arbitrator: usize, verdict: DisputeVerdict) -> DisputeRecord {
        self.client
            .vote(&task(&self.env, n), &self.arbitrators[arbitrator], &verdict)
    }
}

#[test]
fn create_escrow_holds_payment() {
    let t = setup();
    let escrow = t.escrow(1, 50 * XLM);
    assert_eq!(escrow.status, EscrowStatus::Held);
    assert_eq!(escrow.dispute_window_ends_at, START + 48 * HOUR);
    assert_eq!(t.token.balance(&t.id), 50 * XLM);
    assert_eq!(t.client.get_escrow(&task(&t.env, 1)), escrow);
    assert_eq!(
        t.client.try_create_escrow(
            &task(&t.env, 1),
            &t.payer,
            &t.agent,
            &Symbol::new(&t.env, "agent_1"),
            &t.token.address,
            &XLM
        ),
        Err(Ok(Error::EscrowExists))
    );
}

#[test]
fn open_dispute_without_escrow_fails() {
    let t = setup();
    assert_eq!(
        t.client
            .try_open_dispute(&task(&t.env, 9), &t.payer, &reason(&t.env)),
        Err(Ok(Error::NoEscrowFound))
    );
}

#[test]
fn open_dispute_on_settled_escrow_fails() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    t.client.release_escrow(&task(&t.env, 1)); // payer accepts early
    assert_eq!(
        t.client
            .try_open_dispute(&task(&t.env, 1), &t.payer, &reason(&t.env)),
        Err(Ok(Error::NoEscrowFound))
    );
}

#[test]
fn open_dispute_after_window_fails() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    advance(&t.env, 48 * HOUR);
    assert_eq!(
        t.open(1).opened_at,
        START + 48 * HOUR,
        "last second still open"
    );

    t.escrow(2, 10 * XLM);
    advance(&t.env, 48 * HOUR + 1);
    assert_eq!(
        t.client
            .try_open_dispute(&task(&t.env, 2), &t.payer, &reason(&t.env)),
        Err(Ok(Error::DisputeWindowClosed))
    );
}

#[test]
fn only_payer_may_dispute_and_only_once() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    let stranger = Address::generate(&t.env);
    assert_eq!(
        t.client
            .try_open_dispute(&task(&t.env, 1), &stranger, &reason(&t.env)),
        Err(Ok(Error::NotPayer))
    );
    let record = t.open(1);
    assert_eq!(record.dispute_deadline, START + 48 * HOUR);
    assert_eq!(record.reason_hash, reason(&t.env));
    assert_eq!(
        t.client
            .try_open_dispute(&task(&t.env, 1), &t.payer, &reason(&t.env)),
        Err(Ok(Error::DisputeAlreadyOpen))
    );
    assert_eq!(
        t.client.try_release_escrow(&task(&t.env, 1)),
        Err(Ok(Error::EscrowDisputed))
    );
}

#[test]
fn two_uphold_votes_claw_back_to_claimant() {
    let t = setup();
    t.escrow(1, 40 * XLM);
    let before = t.token.balance(&t.payer);
    t.open(1);
    t.vote(1, 0, DisputeVerdict::Uphold);
    t.vote(1, 2, DisputeVerdict::Uphold);

    assert_eq!(t.client.resolve(&task(&t.env, 1)), DisputeVerdict::Uphold);
    assert_eq!(t.token.balance(&t.payer), before + 40 * XLM);
    assert_eq!(t.token.balance(&t.agent), 0);
    assert_eq!(
        t.client.get_escrow(&task(&t.env, 1)).status,
        EscrowStatus::ClawedBack
    );
    assert_eq!(
        t.client.get_dispute(&task(&t.env, 1)).status,
        DisputeStatus::Upheld
    );
}

#[test]
fn two_reject_votes_release_to_agent() {
    let t = setup();
    t.escrow(1, 40 * XLM);
    t.open(1);
    t.vote(1, 0, DisputeVerdict::Reject);
    t.vote(1, 1, DisputeVerdict::Uphold);
    t.vote(1, 2, DisputeVerdict::Reject);

    assert_eq!(t.client.resolve(&task(&t.env, 1)), DisputeVerdict::Reject);
    assert_eq!(t.token.balance(&t.agent), 40 * XLM);
    assert_eq!(t.token.balance(&t.id), 0);
    assert_eq!(
        t.client.get_escrow(&task(&t.env, 1)).status,
        EscrowStatus::Released
    );
}

#[test]
fn resolve_before_deadline_without_majority_fails() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    t.open(1);
    assert_eq!(
        t.client.try_resolve(&task(&t.env, 1)),
        Err(Ok(Error::DisputeStillOpen))
    );
    t.vote(1, 0, DisputeVerdict::Uphold);
    assert_eq!(
        t.client.try_resolve(&task(&t.env, 1)),
        Err(Ok(Error::DisputeStillOpen))
    );
    advance(&t.env, 48 * HOUR);
    assert_eq!(
        t.client.try_resolve(&task(&t.env, 1)),
        Err(Ok(Error::DisputeStillOpen)),
        "the deadline itself is still inside the window"
    );
}

#[test]
fn deadline_without_majority_rejects_the_claim() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    t.open(1);
    t.vote(1, 0, DisputeVerdict::Uphold);
    advance(&t.env, 48 * HOUR + 1);
    assert_eq!(
        t.client
            .try_vote(&task(&t.env, 1), &t.arbitrators[1], &DisputeVerdict::Uphold),
        Err(Ok(Error::VotingClosed))
    );
    assert_eq!(t.client.resolve(&task(&t.env, 1)), DisputeVerdict::Reject);
    assert_eq!(t.token.balance(&t.agent), 10 * XLM);
}

#[test]
fn non_arbitrator_cannot_vote() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    t.open(1);
    let outsider = Address::generate(&t.env);
    assert_eq!(
        t.client
            .try_vote(&task(&t.env, 1), &outsider, &DisputeVerdict::Uphold),
        Err(Ok(Error::NotArbitrator))
    );
}

#[test]
fn vote_requires_the_arbitrators_signature() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    t.open(1);

    // An outsider tries to vote in arbitrator 0's name: their signature is
    // not the arbitrator's, so require_auth fails.
    let outsider = Address::generate(&t.env);
    let arbitrator = t.arbitrators[0].clone();
    let task_id = task(&t.env, 1);
    t.env.mock_auths(&[MockAuth {
        address: &outsider,
        invoke: &MockAuthInvoke {
            contract: &t.id,
            fn_name: "vote",
            args: (&task_id, &arbitrator, DisputeVerdict::Uphold).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t
        .client
        .try_vote(&task_id, &arbitrator, &DisputeVerdict::Uphold)
        .is_err());
    t.env.mock_all_auths();
    assert_eq!(t.client.get_dispute(&task_id).uphold_votes, 0);
}

#[test]
fn arbitrator_votes_once_and_not_after_resolution() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    t.open(1);
    t.vote(1, 0, DisputeVerdict::Reject);
    assert_eq!(
        t.client
            .try_vote(&task(&t.env, 1), &t.arbitrators[0], &DisputeVerdict::Uphold),
        Err(Ok(Error::AlreadyVoted))
    );
    t.vote(1, 1, DisputeVerdict::Reject);
    t.client.resolve(&task(&t.env, 1));
    assert_eq!(
        t.client
            .try_vote(&task(&t.env, 1), &t.arbitrators[2], &DisputeVerdict::Uphold),
        Err(Ok(Error::DisputeResolved))
    );
    assert_eq!(
        t.client.try_resolve(&task(&t.env, 1)),
        Err(Ok(Error::DisputeResolved))
    );
}

#[test]
fn release_waits_for_window_unless_payer_signs() {
    let t = setup();
    t.escrow(1, 10 * XLM);

    // Before the window closes only the payer can release.
    let task_id = task(&t.env, 1);
    let outsider = Address::generate(&t.env);
    t.env.mock_auths(&[MockAuth {
        address: &outsider,
        invoke: &MockAuthInvoke {
            contract: &t.id,
            fn_name: "release_escrow",
            args: (&task_id,).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.client.try_release_escrow(&task_id).is_err());

    // After the window anyone can, with no signature at all.
    advance(&t.env, 48 * HOUR + 1);
    t.env.mock_auths(&[]);
    t.client.release_escrow(&task_id);
    assert_eq!(t.token.balance(&t.agent), 10 * XLM);
    t.env.mock_all_auths();
    assert_eq!(
        t.client.try_release_escrow(&task_id),
        Err(Ok(Error::NoEscrowFound))
    );
}

#[test]
fn initialize_requires_three_distinct_arbitrators() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let a = Address::generate(&env);
    let b = Address::generate(&env);
    let id = env.register(DisputeContract, ());
    let client = DisputeContractClient::new(&env, &id);

    let two: Vec<Address> = vec![&env, a.clone(), b.clone()];
    assert_eq!(
        client.try_initialize(&admin, &two),
        Err(Ok(Error::InvalidArbitrators))
    );
    let dup: Vec<Address> = vec![&env, a.clone(), b.clone(), a.clone()];
    assert_eq!(
        client.try_initialize(&admin, &dup),
        Err(Ok(Error::InvalidArbitrators))
    );
    let c = Address::generate(&env);
    client.initialize(&admin, &vec![&env, a, b, c]);
    assert_eq!(client.get_arbitrators().len(), 3);
}

#[test]
fn initialize_twice_fails_so_arbitrators_are_immutable() {
    let t = setup();
    let admin = Address::generate(&t.env);
    let others = vec![
        &t.env,
        Address::generate(&t.env),
        Address::generate(&t.env),
        Address::generate(&t.env),
    ];
    assert_eq!(
        t.client.try_initialize(&admin, &others),
        Err(Ok(Error::AlreadyInitialized))
    );
}

#[test]
fn invalid_escrow_amount_and_slash_config_are_rejected() {
    let t = setup();
    assert_eq!(
        t.client.try_create_escrow(
            &task(&t.env, 1),
            &t.payer,
            &t.agent,
            &Symbol::new(&t.env, "agent_1"),
            &t.token.address,
            &0
        ),
        Err(Ok(Error::InvalidAmount))
    );
    let staking = Address::generate(&t.env);
    assert_eq!(
        t.client.try_set_staking(&staking, &-1),
        Err(Ok(Error::InvalidSlashAmount))
    );
}

// ---- Deadline boundaries (#1158) ----
// Fixed fixtures: escrows are created at START (1_000_000), so the dispute
// window closes at 1_172_800 (START + 48h). A dispute opened at START then has
// an arbitration deadline of the same value.

const WINDOW_END: u64 = 1_172_800;
const ARBITRATION_END: u64 = 1_172_800;

fn set_time(env: &Env, ts: u64) {
    env.ledger().with_mut(|l| l.timestamp = ts);
}

#[test]
fn open_dispute_one_second_before_window_end_succeeds() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    set_time(&t.env, WINDOW_END - 1);
    assert_eq!(t.open(1).status, DisputeStatus::Open);
}

#[test]
fn open_dispute_exactly_at_window_end_succeeds_because_the_window_is_inclusive() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    set_time(&t.env, WINDOW_END);
    assert_eq!(t.open(1).status, DisputeStatus::Open);
}

#[test]
fn open_dispute_one_second_after_window_end_is_rejected() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    set_time(&t.env, WINDOW_END + 1);
    assert_eq!(
        t.client
            .try_open_dispute(&task(&t.env, 1), &t.payer, &reason(&t.env)),
        Err(Ok(Error::DisputeWindowClosed))
    );
}

#[test]
fn resolve_without_votes_is_rejected_before_and_at_the_arbitration_deadline() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    let record = t.open(1);
    assert_eq!(record.dispute_deadline, ARBITRATION_END);

    set_time(&t.env, ARBITRATION_END - 1);
    assert_eq!(
        t.client.try_resolve(&task(&t.env, 1)),
        Err(Ok(Error::DisputeStillOpen))
    );

    set_time(&t.env, ARBITRATION_END);
    assert_eq!(
        t.client.try_resolve(&task(&t.env, 1)),
        Err(Ok(Error::DisputeStillOpen))
    );
}

#[test]
fn resolve_one_second_after_the_deadline_rejects_the_claim_and_keeps_the_tallies() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    t.open(1);
    // One vote for each side: no majority, so the deadline decides.
    t.vote(1, 0, DisputeVerdict::Uphold);
    t.vote(1, 1, DisputeVerdict::Reject);

    set_time(&t.env, ARBITRATION_END + 1);
    assert_eq!(t.client.resolve(&task(&t.env, 1)), DisputeVerdict::Reject);

    let record = t.client.get_dispute(&task(&t.env, 1));
    assert_eq!(record.status, DisputeStatus::Rejected);
    assert_eq!(record.uphold_votes, 1);
    assert_eq!(record.reject_votes, 1);
    assert_eq!(t.token.balance(&t.agent), 10 * XLM);
}

#[test]
fn voting_is_closed_one_second_after_the_arbitration_deadline() {
    let t = setup();
    t.escrow(1, 10 * XLM);
    t.open(1);

    set_time(&t.env, ARBITRATION_END);
    assert_eq!(t.vote(1, 0, DisputeVerdict::Uphold).uphold_votes, 1);

    set_time(&t.env, ARBITRATION_END + 1);
    assert_eq!(
        t.client
            .try_vote(&task(&t.env, 1), &t.arbitrators[1], &DisputeVerdict::Uphold),
        Err(Ok(Error::VotingClosed))
    );
}
