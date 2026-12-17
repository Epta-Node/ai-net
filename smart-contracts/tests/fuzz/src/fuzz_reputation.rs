use agent_registry::reputation;
use proptest::prelude::*;

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10000))]
    #[test]
    fn fuzz_reputation_score_bounded(
        success in 0u32..=u32::MAX,
        quality in 0u32..=u32::MAX,
        uptime in 0u32..=u32::MAX,
        price in 0u32..=u32::MAX,
    ) {
        let s = success.min(100);
        let q = quality.min(100);
        let u = uptime.min(100);
        let p = price.min(100);
        let score = reputation::compute_score(s,q,u,p);
        prop_assert!(score <= 1000);
    }
}
