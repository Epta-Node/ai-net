//! Heartbeat / liveness tests (#1153).

extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke};
use soroban_sdk::{Address, Env, IntoVal, Map, String, Symbol};

const START_LEDGER: u32 = 1_000;
const MAX_AGE: u32 = 50;

struct Fixture {
    env: Env,
    contract_id: Address,
    client: AgentRegistryContractClient<'static>,
    owner: Address,
    agent: Symbol,
}

fn fixture() -> Fixture {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.sequence_number = START_LEDGER);
    let contract_id = env.register(AgentRegistryContract, ());
    let client = AgentRegistryContractClient::new(&env, &contract_id);
    client.initialize(&Address::generate(&env));

    let owner = Address::generate(&env);
    let agent = Symbol::new(&env, "hb_agent");
    client.register_agent(&AgentRecord {
        id: agent.clone(),
        capability: Symbol::new(&env, "research"),
        price_stroops: 1_000,
        endpoint: String::from_str(&env, "https://agent.example.com"),
        owner: owner.clone(),
        metadata: Map::new(&env),
        bond_amount: DEFAULT_MIN_BOND_STROOPS,
    });
    Fixture {
        env,
        contract_id,
        client,
        owner,
        agent,
    }
}

fn set_ledger(env: &Env, sequence: u32) {
    env.ledger().with_mut(|l| l.sequence_number = sequence);
}

#[test]
fn an_agent_without_a_heartbeat_is_not_live() {
    let f = fixture();
    assert!(!f.client.is_live(&f.agent, &MAX_AGE));
}

#[test]
fn a_fresh_heartbeat_makes_the_agent_live() {
    let f = fixture();
    f.client.record_heartbeat(&f.agent);
    assert!(f.client.is_live(&f.agent, &MAX_AGE));
}

#[test]
fn is_live_flips_exactly_at_the_age_boundary() {
    let f = fixture();
    f.client.record_heartbeat(&f.agent);

    // Age == max_age is still live.
    set_ledger(&f.env, START_LEDGER + MAX_AGE);
    assert!(f.client.is_live(&f.agent, &MAX_AGE));

    // One ledger older is stale.
    set_ledger(&f.env, START_LEDGER + MAX_AGE + 1);
    assert!(!f.client.is_live(&f.agent, &MAX_AGE));
}

#[test]
fn a_new_heartbeat_refreshes_a_stale_agent() {
    let f = fixture();
    f.client.record_heartbeat(&f.agent);
    set_ledger(&f.env, START_LEDGER + MAX_AGE + 10);
    assert!(!f.client.is_live(&f.agent, &MAX_AGE));

    f.client.record_heartbeat(&f.agent);
    assert!(f.client.is_live(&f.agent, &MAX_AGE));
}

#[test]
fn heartbeat_requires_the_owners_authorization() {
    let f = fixture();
    let stranger = Address::generate(&f.env);

    // Only a stranger authorizes the call; the owner's auth is missing.
    f.env.mock_auths(&[MockAuth {
        address: &stranger,
        invoke: &MockAuthInvoke {
            contract: &f.contract_id,
            fn_name: "record_heartbeat",
            args: (f.agent.clone(),).into_val(&f.env),
            sub_invokes: &[],
        },
    }]);

    assert!(f.client.try_record_heartbeat(&f.agent).is_err());
    assert!(!f.client.is_live(&f.agent, &MAX_AGE));
    let _ = &f.owner;
}

#[test]
fn heartbeat_for_an_unknown_agent_fails() {
    let f = fixture();
    let unknown = Symbol::new(&f.env, "ghost");
    assert_eq!(
        f.client.try_record_heartbeat(&unknown),
        Err(Ok(Error::NotFound))
    );
}
