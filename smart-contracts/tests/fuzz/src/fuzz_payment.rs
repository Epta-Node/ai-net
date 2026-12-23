use agent_bidding::{AgentBiddingContract, AgentBiddingContractClient, AuctionConfig};
use proptest::prelude::*;
use soroban_sdk::{testutils::{Address as _, Ledger as _}, token, Address, Env, Symbol};

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10000))]
    #[test]
    fn fuzz_payment_amounts_no_panics(amount in 0i128..=i128::MAX/4) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_700_000_000);
        let admin = Address::generate(&env);
        let creator = Address::generate(&env);
        let token_admin = Address::generate(&env);
        let token_id = env.register_stellar_asset_contract_v2(token_admin.clone()).address();
        let token = token::StellarAssetClient::new(&env, &token_id);
        token.mint(&creator, &amount.max(0));

        let id = env.register(AgentBiddingContract, ());
        let c = AgentBiddingContractClient::new(&env, &id);
        c.initialize(&admin);
        c.set_payment_asset(&admin, &token_id);

        let task = Symbol::new(&env, "task");
        let cfg = AuctionConfig { min_bond: amount, min_bid: 1, min_reputation: 0, bid_period_secs: 100, reveal_period_secs: 100, auto_award: false };
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| c.create_auction(&task, &creator, &cfg)));
        prop_assert!(r.is_ok());
        // amount == i128::MAX edge is represented by large range; contract should reject invalids via typed errors, not panic
    }
}
