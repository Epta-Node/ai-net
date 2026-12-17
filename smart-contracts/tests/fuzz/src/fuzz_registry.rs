use agent_registry::{AgentRegistryContract, AgentRegistryContractClient};
use proptest::prelude::*;
use soroban_sdk::{testutils::Address as _, Address, Env, Map, String, Symbol};

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10000))]
    #[test]
    fn fuzz_register_agent_never_panics(
        id_len in 1usize..=64usize,
        price in 0i128..=i128::MAX/2,
        cap_count in 0usize..=10usize,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(AgentRegistryContract, ());
        let client = AgentRegistryContractClient::new(&env, &contract_id);
        let admin = Address::generate(&env);
        client.initialize(&admin);

        let owner = Address::generate(&env);
        let id_str = "a".repeat(id_len);
        let id = Symbol::new(&env, &id_str.chars().take(32).collect::<std::string::String>());
        let mut meta: Map<Symbol, soroban_sdk::Val> = Map::new(&env);
        for i in 0..cap_count {
            let k = Symbol::new(&env, &format!("k{}", i).chars().take(9).collect::<std::string::String>());
            meta.set(k, soroban_sdk::Val::from_void().into());
        }
        let record = agent_registry::AgentRecord {
            id: id.clone(),
            capability: Symbol::new(&env, "cap"),
            price_stroops: price,
            endpoint: String::from_str(&env, "https://x.test"),
            owner: owner.clone(),
            metadata: meta,
            bond_amount: 100_000_000,
        };
        let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| client.register_agent(&record)));
        prop_assert!(res.is_ok());
        if let Ok(inner) = res {
            // either success or typed contract error; no panic
            let _ = inner;
        }
    }
}
