#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{token, Address, Env, String, Vec};

fn create_token_contract<'a>(e: &Env, admin: &Address) -> token::Client<'a> {
    token::Client::new(e, &e.register_stellar_asset_contract(admin.clone()))
}

fn recipients_5(
    env: &Env,
    a: &Address,
    b: &Address,
    c: &Address,
    d: &Address,
    e: &Address,
) -> Vec<(Address, u32)> {
    let mut v: Vec<(Address, u32)> = Vec::new(env);
    v.push_back((a.clone(), 2000));
    v.push_back((b.clone(), 2000));
    v.push_back((c.clone(), 2000));
    v.push_back((d.clone(), 2000));
    v.push_back((e.clone(), 2000));
    v
}

#[test]
fn create_split_rejects_bad_weights() {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register_contract(None, PaymentSplitter);
    let client = PaymentSplitterClient::new(&env, &id);
    let admin = Address::generate(&env);
    let token = create_token_contract(&env, &admin);
    let coord = Address::generate(&env);
    let a1 = Address::generate(&env);
    token.mint(&coord, &1000);

    let mut recips: Vec<(Address, u32)> = Vec::new(&env);
    recips.push_back((a1, 9999));

    let res = client.try_create_split(&1, &coord, &token.address, &recips, &1000);
    assert_eq!(res, Err(Ok(Error::WeightsMustSum10000)));
}

#[test]
fn release_split_distributes_to_five_agents() {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register_contract(None, PaymentSplitter);
    let client = PaymentSplitterClient::new(&env, &id);
    let admin = Address::generate(&env);
    let token = create_token_contract(&env, &admin);
    let coord = Address::generate(&env);
    let (a1, a2, a3, a4, a5) = (
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    );
    token.mint(&coord, &1000);

    let recips = recipients_5(&env, &a1, &a2, &a3, &a4, &a5);
    client.create_split(&42, &coord, &token.address, &recips, &1000);
    client.mark_completed(&42);
    client.release_split(&42);

    assert_eq!(token.balance(&a1), 200);
    assert_eq!(token.balance(&a2), 200);
    assert_eq!(token.balance(&a3), 200);
    assert_eq!(token.balance(&a4), 200);
    assert_eq!(token.balance(&a5), 200);
    assert_eq!(token.balance(&id), 0);
}

#[test]
fn refund_after_release_fails() {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register_contract(None, PaymentSplitter);
    let client = PaymentSplitterClient::new(&env, &id);
    let admin = Address::generate(&env);
    let token = create_token_contract(&env, &admin);
    let coord = Address::generate(&env);
    let a1 = Address::generate(&env);
    token.mint(&coord, &1000);

    let mut recips: Vec<(Address, u32)> = Vec::new(&env);
    recips.push_back((a1.clone(), 10000));
    client.create_split(&7, &coord, &token.address, &recips, &1000);
    client.mark_completed(&7);
    client.release_split(&7);

    let res = client.try_refund_split(&7, &String::from_str(&env, "nope"));
    assert_eq!(res, Err(Ok(Error::PartiallyReleased)));
}

#[test]
fn refund_before_release_succeeds() {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register_contract(None, PaymentSplitter);
    let client = PaymentSplitterClient::new(&env, &id);
    let admin = Address::generate(&env);
    let token = create_token_contract(&env, &admin);
    let coord = Address::generate(&env);
    let a1 = Address::generate(&env);
    token.mint(&coord, &500);

    let mut recips: Vec<(Address, u32)> = Vec::new(&env);
    recips.push_back((a1, 10000));
    client.create_split(&9, &coord, &token.address, &recips, &500);
    client.refund_split(&9, &String::from_str(&env, "cancel"));

    assert_eq!(token.balance(&coord), 500);
    assert_eq!(token.balance(&id), 0);
}

#[test]
#[should_panic]
fn non_coordinator_cannot_create_split() {
    let env = Env::default();
    // do not mock all auths; we want auth failure
    let id = env.register_contract(None, PaymentSplitter);
    let client = PaymentSplitterClient::new(&env, &id);
    let admin = Address::generate(&env);
    let token = create_token_contract(&env, &admin);
    let coord = Address::generate(&env);
    let a1 = Address::generate(&env);
    // mint but don't auth as coord
    let mut recips: Vec<(Address, u32)> = Vec::new(&env);
    recips.push_back((a1, 10000));
    // This should panic due to missing coordinator auth
    client.create_split(&1, &coord, &token.address, &recips, &100);
}
