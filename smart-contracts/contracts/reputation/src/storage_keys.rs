//! Central storage key namespace (#1161).
//!
//! Every persistent and instance entry this contract writes is addressed by a
//! variant of [`DataKey`]. Keeping all key builders in this one enum means a
//! prefix collision is impossible by construction (each variant has its own
//! XDR discriminant), and the tests below pin that down: keys are unique across
//! the whole field set, same-shaped keys differ by variant alone, and key size
//! stays constant for fixed-size inputs so it cannot grow unbounded.

pub use crate::types::DataKey;

#[cfg(test)]
mod tests {
    extern crate std;

    use super::DataKey;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::xdr::ToXdr;
    use soroban_sdk::{Address, Bytes, BytesN, Env};
    use std::vec::Vec;

    fn all_keys(env: &Env) -> Vec<DataKey> {
        let addr = Address::generate(env);
        let agent = Bytes::from_slice(env, b"agent-0001");
        let task = BytesN::from_array(env, &[7; 32]);
        std::vec![
            DataKey::Admin,
            DataKey::Coordinator(addr),
            DataKey::Agent(agent.clone()),
            DataKey::Recorded(agent, task),
            DataKey::Leaderboard,
        ]
    }

    fn assert_all_distinct(env: &Env, keys: &[DataKey]) {
        let encoded: Vec<Bytes> = keys.iter().map(|k| k.clone().to_xdr(env)).collect();
        for i in 0..encoded.len() {
            for j in (i + 1)..encoded.len() {
                assert_ne!(encoded[i], encoded[j], "keys {} and {} collide", i, j);
            }
        }
    }

    #[test]
    fn keys_are_unique_across_the_full_field_set() {
        let env = Env::default();
        assert_all_distinct(&env, &all_keys(&env));
    }

    #[test]
    fn same_payload_under_different_variants_does_not_collide() {
        let env = Env::default();
        let agent = Bytes::from_slice(&env, b"agent-0001");
        let task = BytesN::from_array(&env, &[7; 32]);
        assert_all_distinct(
            &env,
            &[
                DataKey::Agent(agent.clone()),
                DataKey::Recorded(agent, task),
            ],
        );
    }

    #[test]
    fn key_length_is_constant_for_fixed_size_inputs() {
        let env = Env::default();
        let a = DataKey::Recorded(
            Bytes::from_slice(&env, b"agent-0001"),
            BytesN::from_array(&env, &[1; 32]),
        );
        let b = DataKey::Recorded(
            Bytes::from_slice(&env, b"agent-0002"),
            BytesN::from_array(&env, &[9; 32]),
        );
        assert_eq!(a.to_xdr(&env).len(), b.to_xdr(&env).len());
        // Unit variants stay tiny: a bare discriminant, never payload-sized.
        assert!(DataKey::Leaderboard.to_xdr(&env).len() <= 32);
    }
}
