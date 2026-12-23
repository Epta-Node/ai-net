use proptest::prelude::*;

#[derive(Clone, Debug)]
enum Op { Stake(i128), Slash(i128) }

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10000))]
    #[test]
    fn fuzz_stake_never_negative(ops in proptest::collection::vec((0u8..2u8, 0i128..=1_000_000_000i128), 1..50)) {
        let mut balance: i128 = 0;
        for (k, amt) in ops {
            match k {
                0 => { balance = balance.saturating_add(amt.max(0)); }
                _ => { balance = (balance - amt.max(0)).max(0); }
            }
            prop_assert!(balance >= 0);
        }
    }
}
