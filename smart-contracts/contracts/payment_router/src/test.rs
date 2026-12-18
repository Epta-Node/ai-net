#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{token, Address, Env, Map};

fn create_token_contract<'a>(e: &Env, admin: &Address) -> token::Client<'a> {
    token::Client::new(e, &e.register_stellar_asset_contract(admin.clone()))
}

#[test]
fn test_create_and_release() {
    let env = Env::default();
    env.mock_all_auths();
    
    let router_id = env.register_contract(None, PaymentRouter);
    let router_client = PaymentRouterClient::new(&env, &router_id);

    let admin = Address::generate(&env);
    let token = create_token_contract(&env, &admin);
    let coordinator = Address::generate(&env);
    let agent1 = Address::generate(&env);
    let agent2 = Address::generate(&env);

    token.mint(&coordinator, &1000);

    let mut amounts = Map::new(&env);
    amounts.set(agent1.clone(), 600);
    amounts.set(agent2.clone(), 400);

    env.ledger().with_mut(|li| {
        li.timestamp = 1000;
    });

    router_client.create_task_escrow(
        &1,
        &coordinator,
        &token.address,
        &1000,
        &amounts,
        &2000,
    );

    assert_eq!(token.balance(&coordinator), 0);
    assert_eq!(token.balance(&router_id), 1000);

    let mut agents = Vec::new(&env);
    agents.push_back(agent1.clone());
    agents.push_back(agent2.clone());

    router_client.release_to_agent(&1, &agents);

    assert_eq!(token.balance(&agent1), 600);
    assert_eq!(token.balance(&agent2), 400);
    assert_eq!(token.balance(&router_id), 0);
}

#[test]
fn test_refund() {
    let env = Env::default();
    env.mock_all_auths();
    
    let router_id = env.register_contract(None, PaymentRouter);
    let router_client = PaymentRouterClient::new(&env, &router_id);

    let admin = Address::generate(&env);
    let token = create_token_contract(&env, &admin);
    let coordinator = Address::generate(&env);
    let agent = Address::generate(&env);

    token.mint(&coordinator, &1000);

    let mut amounts = Map::new(&env);
    amounts.set(agent.clone(), 1000);

    env.ledger().with_mut(|li| {
        li.timestamp = 1000;
    });

    router_client.create_task_escrow(
        &1,
        &coordinator,
        &token.address,
        &1000,
        &amounts,
        &2000,
    );

    env.ledger().with_mut(|li| {
        li.timestamp = 2001;
    });

    router_client.refund_coordinator(&1);

    assert_eq!(token.balance(&coordinator), 1000);
    assert_eq!(token.balance(&router_id), 0);
}

// ---- Refund path (#1157) ----

struct RefundFixture<'a> {
    env: Env,
    router_id: Address,
    router: PaymentRouterClient<'a>,
    token: token::Client<'a>,
    coordinator: Address,
    agent: Address,
}

fn funded_escrow<'a>() -> RefundFixture<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let router_id = env.register_contract(None, PaymentRouter);
    let router = PaymentRouterClient::new(&env, &router_id);
    let admin = Address::generate(&env);
    let token = create_token_contract(&env, &admin);
    let coordinator = Address::generate(&env);
    let agent = Address::generate(&env);
    token.mint(&coordinator, &1000);

    let mut amounts = Map::new(&env);
    amounts.set(agent.clone(), 1000);
    env.ledger().with_mut(|li| li.timestamp = 1000);
    router.create_task_escrow(&1, &coordinator, &token.address, &1000, &amounts, &2000);

    RefundFixture { env, router_id, router, token, coordinator, agent }
}

#[test]
fn refund_by_a_non_coordinator_is_rejected() {
    use soroban_sdk::testutils::{MockAuth, MockAuthInvoke};
    use soroban_sdk::IntoVal;

    let f = funded_escrow();
    f.env.ledger().with_mut(|li| li.timestamp = 2001);
    let stranger = Address::generate(&f.env);

    // Only the stranger authorizes the call; the coordinator's auth is missing.
    f.env.mock_auths(&[MockAuth {
        address: &stranger,
        invoke: &MockAuthInvoke {
            contract: &f.router_id,
            fn_name: "refund_coordinator",
            args: (1u64,).into_val(&f.env),
            sub_invokes: &[],
        },
    }]);

    assert!(f.router.try_refund_coordinator(&1).is_err());
    assert_eq!(f.token.balance(&f.router_id), 1000);
    assert_eq!(f.token.balance(&f.coordinator), 0);
}

#[test]
fn refund_after_release_is_rejected_without_state_damage() {
    let f = funded_escrow();

    let mut agents = Vec::new(&f.env);
    agents.push_back(f.agent.clone());
    f.router.release_to_agent(&1, &agents);
    assert_eq!(f.token.balance(&f.agent), 1000);

    f.env.ledger().with_mut(|li| li.timestamp = 2001);
    assert_eq!(
        f.router.try_refund_coordinator(&1),
        Err(Ok(Error::AlreadyPaid))
    );
    assert_eq!(f.token.balance(&f.agent), 1000);
    assert_eq!(f.token.balance(&f.coordinator), 0);
    assert_eq!(f.token.balance(&f.router_id), 0);
}

#[test]
fn duplicate_refund_is_a_no_op() {
    let f = funded_escrow();
    f.env.ledger().with_mut(|li| li.timestamp = 2001);

    f.router.refund_coordinator(&1);
    assert_eq!(f.token.balance(&f.coordinator), 1000);

    // Replay: succeeds without moving funds a second time.
    f.router.refund_coordinator(&1);
    assert_eq!(f.token.balance(&f.coordinator), 1000);
    assert_eq!(f.token.balance(&f.router_id), 0);
}
