//! Integration test (#1025): agents registered in the agent registry build up
//! on-chain reputation through a Coordinator, and the leaderboard ranks them.

use agent_registry::{AgentRecord, AgentRegistryContract, AgentRegistryContractClient};
use reputation::{ReputationContract, ReputationContractClient};
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{Address, Bytes, BytesN, Env, Map, String, Symbol};

const AGENTS: [&str; 3] = ["research_1", "coding_1", "risk_1"];

fn task(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

#[test]
fn registered_agents_are_ranked_by_recorded_outcomes() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);

    let registry_id = env.register(AgentRegistryContract, ());
    let registry = AgentRegistryContractClient::new(&env, &registry_id);
    registry.initialize(&admin);

    let reputation_id = env.register(ReputationContract, ());
    let reputation = ReputationContractClient::new(&env, &reputation_id);
    reputation.initialize(&admin);
    let coordinator = Address::generate(&env);
    reputation.add_coordinator(&coordinator);

    // 1. Register three agents.
    for name in AGENTS {
        registry.register_agent(&AgentRecord {
            id: Symbol::new(&env, name),
            capability: Symbol::new(&env, "coding"),
            price_stroops: 1_000,
            endpoint: String::from_str(&env, "https://agents.example/endpoint"),
            owner: Address::generate(&env),
            metadata: Map::new(&env),
            bond_amount: agent_registry::DEFAULT_MIN_BOND_STROOPS,
        });
    }
    assert_eq!(registry.get_total_agents(), 3);

    // 2. Ten completions: (agent index, success, quality).
    let outcomes: [(usize, bool, u32); 10] = [
        (0, true, 90),  // research: 90
        (1, true, 70),  // coding:   70
        (2, true, 60),  // risk:     60
        (0, false, 0),  // research: 65
        (1, true, 80),  // coding:  150
        (2, true, 100), // risk:    160
        (0, true, 50),  // research:115
        (1, false, 0),  // coding:  125
        (2, false, 0),  // risk:    135
        (0, true, 10),  // research:125
    ];
    for (i, (agent, success, quality)) in outcomes.iter().enumerate() {
        reputation.record_completion(
            &coordinator,
            &Bytes::from_slice(&env, AGENTS[*agent].as_bytes()),
            &task(&env, i as u8),
            success,
            quality,
        );
    }

    // 3. risk (135) leads; research and coding tie at 125, and coding reached
    //    125 first, so it ranks ahead.
    let board = reputation.get_leaderboard(&3);
    let ranked: std::vec::Vec<(Bytes, i64)> = board.iter().collect();
    assert_eq!(
        ranked,
        std::vec![
            (Bytes::from_slice(&env, b"risk_1"), 135),
            (Bytes::from_slice(&env, b"coding_1"), 125),
            (Bytes::from_slice(&env, b"research_1"), 125),
        ]
    );

    let research = reputation.get_reputation(&Bytes::from_slice(&env, b"research_1"));
    assert_eq!(research.total_tasks, 4);
    assert_eq!(research.success_rate, 75);
}
