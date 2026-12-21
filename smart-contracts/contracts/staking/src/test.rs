#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke};
use soroban_sdk::{token, Address, Env, IntoVal, Symbol};

const XLM: i128 = 10_000_000;
const DAY: u64 = 24 * 60 * 60;

struct Setup {
    env: Env,
    id: Address,
    client: StakingContractClient<'static>,
    token: token::Client<'static>,
    owner: Address,
    dispute: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token = token::Client::new(&env, &sac.address());
    let owner = Address::generate(&env);
    token::StellarAssetClient::new(&env, &sac.address()).mint(&owner, &(1_000 * XLM));

    let id = env.register(StakingContract, ());
    let client = StakingContractClient::new(&env, &id);
    client.initialize(&admin, &sac.address());
    let dispute = Address::generate(&env);
    client.set_dispute_contract(&dispute);

    Setup {
        env,
        id,
        client,
        token,
        owner,
        dispute,
    }
}

fn agent(env: &Env) -> Symbol {
    Symbol::new(env, "agent_1")
}

fn advance(env: &Env, secs: u64) {
    env.ledger().with_mut(|l| l.timestamp += secs);
}

#[test]
fn staking_minimum_activates_agent() {
    let t = setup();
    let rec = t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    assert_eq!(rec.status, StakeStatus::Active);
    assert_eq!(rec.amount, 10 * XLM);
    assert_eq!(rec.staked_at, 1_000_000);
    assert_eq!(rec.unstake_initiated_at, None);
    assert!(t.client.is_eligible(&agent(&t.env)));
    assert_eq!(t.token.balance(&t.id), 10 * XLM);
    assert_eq!(t.client.get_stake(&agent(&t.env)), rec);
}

#[test]
fn staking_below_minimum_is_rejected() {
    let t = setup();
    let res = t
        .client
        .try_stake(&agent(&t.env), &t.owner, &(99 * XLM / 10));
    assert_eq!(res, Err(Ok(Error::InsufficientStake)));
    assert_eq!(t.token.balance(&t.id), 0);
    assert!(!t.client.is_eligible(&agent(&t.env)));
    assert_eq!(
        t.client.try_get_stake(&agent(&t.env)),
        Err(Ok(Error::NotFound))
    );
}

#[test]
fn non_positive_amount_is_rejected() {
    let t = setup();
    assert_eq!(
        t.client.try_stake(&agent(&t.env), &t.owner, &0),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        t.client.try_stake(&agent(&t.env), &t.owner, &-5),
        Err(Ok(Error::InvalidAmount))
    );
}

#[test]
fn top_up_keeps_original_stake_time_and_owner_is_bound() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    advance(&t.env, 100);
    let rec = t.client.stake(&agent(&t.env), &t.owner, &XLM);
    assert_eq!(rec.amount, 11 * XLM);
    assert_eq!(rec.staked_at, 1_000_000);

    let intruder = Address::generate(&t.env);
    assert_eq!(
        t.client.try_stake(&agent(&t.env), &intruder, &(10 * XLM)),
        Err(Ok(Error::Unauthorized))
    );
}

#[test]
fn unstake_requires_initiation_and_notice_period() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));

    assert_eq!(
        t.client.try_unstake(&agent(&t.env)),
        Err(Ok(Error::UnstakeNoticePeriod))
    );

    let rec = t.client.initiate_unstake(&agent(&t.env));
    assert_eq!(rec.status, StakeStatus::Unstaking);
    assert_eq!(rec.unstake_initiated_at, Some(1_000_000));
    assert!(
        !t.client.is_eligible(&agent(&t.env)),
        "unstaking agents take no tasks"
    );

    advance(&t.env, 7 * DAY - 1);
    assert_eq!(
        t.client.try_unstake(&agent(&t.env)),
        Err(Ok(Error::UnstakeNoticePeriod))
    );

    advance(&t.env, 1);
    let before = t.token.balance(&t.owner);
    assert_eq!(t.client.unstake(&agent(&t.env)), 10 * XLM);
    assert_eq!(t.token.balance(&t.owner), before + 10 * XLM);
    assert_eq!(t.token.balance(&t.id), 0);
    let rec = t.client.get_stake(&agent(&t.env));
    assert_eq!(rec.status, StakeStatus::Withdrawn);
    assert_eq!(rec.amount, 0);
    assert_eq!(
        t.client.try_unstake(&agent(&t.env)),
        Err(Ok(Error::NothingStaked))
    );
}

#[test]
fn cannot_top_up_or_reinitiate_while_unstaking() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    t.client.initiate_unstake(&agent(&t.env));
    assert_eq!(
        t.client.try_stake(&agent(&t.env), &t.owner, &XLM),
        Err(Ok(Error::UnstakePending))
    );
    assert_eq!(
        t.client.try_initiate_unstake(&agent(&t.env)),
        Err(Ok(Error::UnstakePending))
    );
}

#[test]
fn withdrawn_agent_can_stake_again() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    t.client.initiate_unstake(&agent(&t.env));
    advance(&t.env, 7 * DAY);
    t.client.unstake(&agent(&t.env));

    let rec = t.client.stake(&agent(&t.env), &t.owner, &(12 * XLM));
    assert_eq!(rec.status, StakeStatus::Active);
    assert_eq!(rec.amount, 12 * XLM);
    assert_eq!(rec.staked_at, 1_000_000 + 7 * DAY);
}

#[test]
fn slash_below_minimum_suspends_agent() {
    let t = setup();
    let claimant = Address::generate(&t.env);
    t.client.stake(&agent(&t.env), &t.owner, &(12 * XLM));

    assert_eq!(
        t.client.slash(&agent(&t.env), &(3 * XLM), &claimant),
        3 * XLM
    );
    assert_eq!(t.token.balance(&claimant), 3 * XLM);
    let rec = t.client.get_stake(&agent(&t.env));
    assert_eq!(rec.amount, 9 * XLM);
    assert_eq!(rec.status, StakeStatus::Suspended);
    assert!(!t.client.is_eligible(&agent(&t.env)));

    // Topping back up to the minimum re-activates the agent.
    let rec = t.client.stake(&agent(&t.env), &t.owner, &XLM);
    assert_eq!(rec.status, StakeStatus::Active);
    assert!(t.client.is_eligible(&agent(&t.env)));
}

#[test]
fn slash_above_minimum_keeps_agent_active() {
    let t = setup();
    let claimant = Address::generate(&t.env);
    t.client.stake(&agent(&t.env), &t.owner, &(20 * XLM));
    t.client.slash(&agent(&t.env), &(5 * XLM), &claimant);
    assert!(t.client.is_eligible(&agent(&t.env)));
}

#[test]
fn slash_is_capped_at_the_stake() {
    let t = setup();
    let claimant = Address::generate(&t.env);
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    assert_eq!(
        t.client.slash(&agent(&t.env), &(50 * XLM), &claimant),
        10 * XLM
    );
    assert_eq!(t.client.get_stake(&agent(&t.env)).amount, 0);
    assert_eq!(t.token.balance(&t.id), 0);
}

#[test]
fn slash_requires_the_dispute_contract() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    let claimant = Address::generate(&t.env);
    let impostor = Address::generate(&t.env);
    let args = (agent(&t.env), 5 * XLM, claimant.clone()).into_val(&t.env);

    // Signed by someone other than the dispute contract: rejected.
    t.env.mock_auths(&[MockAuth {
        address: &impostor,
        invoke: &MockAuthInvoke {
            contract: &t.id,
            fn_name: "slash",
            args,
            sub_invokes: &[],
        },
    }]);
    assert!(t
        .client
        .try_slash(&agent(&t.env), &(5 * XLM), &claimant)
        .is_err());
    assert_eq!(t.client.get_stake(&agent(&t.env)).amount, 10 * XLM);

    // Authorized as the dispute contract: accepted.
    let args = (agent(&t.env), 5 * XLM, claimant.clone()).into_val(&t.env);
    t.env.mock_auths(&[MockAuth {
        address: &t.dispute,
        invoke: &MockAuthInvoke {
            contract: &t.id,
            fn_name: "slash",
            args,
            sub_invokes: &[],
        },
    }]);
    assert_eq!(
        t.client.slash(&agent(&t.env), &(5 * XLM), &claimant),
        5 * XLM
    );
}

#[test]
fn slash_without_configured_dispute_contract_fails() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let id = env.register(StakingContract, ());
    let client = StakingContractClient::new(&env, &id);
    client.initialize(&admin, &sac.address());
    let recipient = Address::generate(&env);
    assert_eq!(
        client.try_slash(&agent(&env), &XLM, &recipient),
        Err(Ok(Error::DisputeContractNotSet))
    );
}

#[test]
fn unstake_is_blocked_by_open_dispute() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    assert_eq!(t.client.on_dispute_opened(&agent(&t.env)), 1);
    t.client.initiate_unstake(&agent(&t.env));
    advance(&t.env, 8 * DAY);

    assert_eq!(
        t.client.try_unstake(&agent(&t.env)),
        Err(Ok(Error::AgentHasOpenDispute))
    );

    assert_eq!(t.client.on_dispute_closed(&agent(&t.env)), 0);
    assert_eq!(t.client.unstake(&agent(&t.env)), 10 * XLM);
}

#[test]
fn closing_without_open_dispute_fails() {
    let t = setup();
    assert_eq!(
        t.client.try_on_dispute_closed(&agent(&t.env)),
        Err(Ok(Error::NoOpenDispute))
    );
    t.client.on_dispute_opened(&agent(&t.env));
    t.client.on_dispute_opened(&agent(&t.env));
    assert_eq!(t.client.get_open_disputes(&agent(&t.env)), 2);
}

#[test]
fn raising_the_minimum_affects_eligibility() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    t.client.set_min_stake(&(15 * XLM));
    assert_eq!(t.client.get_min_stake(), 15 * XLM);
    assert!(!t.client.is_eligible(&agent(&t.env)));
    assert_eq!(
        t.client.try_set_min_stake(&0),
        Err(Ok(Error::InvalidAmount))
    );
}

// ---- Unstake notice period scenarios (#1159) ----

#[test]
fn notice_unstake_before_initiation_fails() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    assert_eq!(
        t.client.try_unstake(&agent(&t.env)),
        Err(Ok(Error::UnstakeNoticePeriod))
    );
    assert_eq!(t.client.get_stake(&agent(&t.env)).amount, 10 * XLM);
}

#[test]
fn notice_unstake_one_second_early_fails() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    t.client.initiate_unstake(&agent(&t.env));
    advance(&t.env, UNSTAKE_NOTICE_SECS - 1);
    assert_eq!(
        t.client.try_unstake(&agent(&t.env)),
        Err(Ok(Error::UnstakeNoticePeriod))
    );
}

#[test]
fn notice_unstake_at_exactly_seven_days_succeeds() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    t.client.initiate_unstake(&agent(&t.env));
    advance(&t.env, UNSTAKE_NOTICE_SECS);
    assert_eq!(t.client.unstake(&agent(&t.env)), 10 * XLM);
}

#[test]
fn notice_unstake_is_blocked_while_disputed() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    t.client.initiate_unstake(&agent(&t.env));
    t.client.on_dispute_opened(&agent(&t.env));
    advance(&t.env, UNSTAKE_NOTICE_SECS);
    assert_eq!(
        t.client.try_unstake(&agent(&t.env)),
        Err(Ok(Error::AgentHasOpenDispute))
    );
    // Stake is untouched while the dispute is open.
    assert_eq!(t.client.get_stake(&agent(&t.env)).amount, 10 * XLM);
    assert_eq!(t.token.balance(&t.id), 10 * XLM);
}

#[test]
fn notice_completed_unstake_zeroes_stake_and_resets_notice_fields() {
    let t = setup();
    t.client.stake(&agent(&t.env), &t.owner, &(10 * XLM));
    t.client.initiate_unstake(&agent(&t.env));
    advance(&t.env, UNSTAKE_NOTICE_SECS);
    t.client.unstake(&agent(&t.env));

    let rec = t.client.get_stake(&agent(&t.env));
    assert_eq!(rec.amount, 0);
    assert_eq!(rec.unstake_initiated_at, None);
    assert_eq!(rec.status, StakeStatus::Withdrawn);
    assert!(!t.client.is_eligible(&agent(&t.env)));
}
