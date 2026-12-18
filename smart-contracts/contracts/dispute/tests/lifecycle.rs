//! Integration test (#1026): the full dispute lifecycle against a real
//! Stellar asset contract — escrow, open, two votes, resolve.

use dispute::{
    DisputeContract, DisputeContractClient, DisputeStatus, DisputeVerdict, EscrowStatus,
};
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{token, vec, Address, BytesN, Env, Symbol};

const XLM: i128 = 10_000_000;

#[test]
fn full_dispute_lifecycle_returns_payment_to_claimant() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_700_000_000);

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let xlm = token::Client::new(&env, &sac.address());
    let submitter = Address::generate(&env);
    let agent = Address::generate(&env);
    token::StellarAssetClient::new(&env, &sac.address()).mint(&submitter, &(100 * XLM));

    let arbitrators = [
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    ];
    let dispute_id = env.register(DisputeContract, ());
    let dispute = DisputeContractClient::new(&env, &dispute_id);
    dispute.initialize(
        &admin,
        &vec![
            &env,
            arbitrators[0].clone(),
            arbitrators[1].clone(),
            arbitrators[2].clone(),
        ],
    );

    let task_id = BytesN::from_array(&env, &[42; 32]);
    let reason_hash = BytesN::from_array(&env, &[7; 32]); // sha256 of the off-chain reason

    // 1. The submitter pays 30 XLM into escrow for the task.
    dispute.create_escrow(
        &task_id,
        &submitter,
        &agent,
        &Symbol::new(&env, "coding_1"),
        &sac.address(),
        &(30 * XLM),
    );
    let after_payment = xlm.balance(&submitter);
    assert_eq!(after_payment, 70 * XLM);

    // 2. Twelve hours later, the submitter disputes the delivered work.
    env.ledger().with_mut(|l| l.timestamp += 12 * 60 * 60);
    let opened = dispute.open_dispute(&task_id, &submitter, &reason_hash);
    assert_eq!(opened.status, DisputeStatus::Open);

    // 3. Two of three arbitrators uphold the claim.
    dispute.vote(&task_id, &arbitrators[1], &DisputeVerdict::Uphold);
    dispute.vote(&task_id, &arbitrators[2], &DisputeVerdict::Uphold);

    // 4. Resolution claws the payment back.
    assert_eq!(dispute.resolve(&task_id), DisputeVerdict::Uphold);
    assert!(xlm.balance(&submitter) > after_payment);
    assert_eq!(xlm.balance(&submitter), 100 * XLM);
    assert_eq!(xlm.balance(&agent), 0);
    assert_eq!(xlm.balance(&dispute_id), 0);
    assert_eq!(
        dispute.get_escrow(&task_id).status,
        EscrowStatus::ClawedBack
    );
    assert_eq!(dispute.get_dispute(&task_id).status, DisputeStatus::Upheld);
}
