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

// ---- get_balance_id (#1156) ----

struct EscrowFixture<'a> {
    env: Env,
    router: PaymentRouterClient<'a>,
    agent: Address,
    other: Address,
}

fn locked_escrow<'a>() -> EscrowFixture<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let router_id = env.register_contract(None, PaymentRouter);
    let router = PaymentRouterClient::new(&env, &router_id);
    let admin = Address::generate(&env);
    let token = create_token_contract(&env, &admin);
    let coordinator = Address::generate(&env);
    let agent = Address::generate(&env);
    let other = Address::generate(&env);
    token.mint(&coordinator, &1000);

    let mut amounts = Map::new(&env);
    amounts.set(agent.clone(), 1000);
    env.ledger().with_mut(|li| li.timestamp = 1000);
    router.create_task_escrow(&1, &coordinator, &token.address, &1000, &amounts, &2000);

    EscrowFixture { env, router, agent, other }
}

#[test]
fn balance_id_locked_state_returns_id_and_amount() {
    let f = locked_escrow();
    let (id, amount, status) = f.router.get_balance_id(&1, &f.agent).unwrap();
    assert_eq!(amount, 1000);
    assert_eq!(status, EscrowStatus::Locked);
    assert_eq!(id.len(), 32);
}

#[test]
fn balance_id_released_state_keeps_id_and_reports_released() {
    let f = locked_escrow();
    let (id_before, _, _) = f.router.get_balance_id(&1, &f.agent).unwrap();

    let mut agents = Vec::new(&f.env);
    agents.push_back(f.agent.clone());
    f.router.release_to_agent(&1, &agents);

    let (id_after, amount, status) = f.router.get_balance_id(&1, &f.agent).unwrap();
    assert_eq!(id_after, id_before);
    assert_eq!(amount, 1000);
    assert_eq!(status, EscrowStatus::Released);
}

#[test]
fn balance_id_refunded_state_keeps_id_and_reports_refunded() {
    let f = locked_escrow();
    let (id_before, _, _) = f.router.get_balance_id(&1, &f.agent).unwrap();

    f.env.ledger().with_mut(|li| li.timestamp = 2001);
    f.router.refund_coordinator(&1);

    let (id_after, _, status) = f.router.get_balance_id(&1, &f.agent).unwrap();
    assert_eq!(id_after, id_before);
    assert_eq!(status, EscrowStatus::Refunded);
}

#[test]
fn balance_id_unknown_pair_is_none() {
    let f = locked_escrow();
    assert_eq!(f.router.get_balance_id(&1, &f.other), None);
    assert_eq!(f.router.get_balance_id(&99, &f.agent), None);
}
