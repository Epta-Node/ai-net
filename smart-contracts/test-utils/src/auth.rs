//! Authorization-failure assertions for contract tests (#1168).
//!
//! Unauthorized-path tests should prove two things at once: the call failed
//! with a typed authorization error (or a host auth abort where `require_auth`
//! fires before any typed error can be returned), and the rejected call did
//! not mutate the contract's storage.
//!
//! ```ignore
//! use contract_test_utils::assert_unauthorized;
//!
//! let outcome = assert_unauthorized(&env, &client.address, || client.try_pause());
//! ```
//!
//! The [`AuthAudit`] form supports asserting a result that was already
//! produced:
//!
//! ```ignore
//! let audit = AuthAudit::begin(&env, &client.address);
//! let result = client.try_pause();
//! audit.assert_unauthorized(&env, result);
//! ```

use core::fmt::Debug;
use soroban_sdk::{
    testutils::storage::{Instance as _, Persistent as _, Temporary as _},
    Address, Env, InvokeError, Map, Val,
};

/// Error variant names that represent an authorization failure across the
/// workspace contract error enums.
const AUTH_ERROR_VARIANTS: &[&str] = &[
    "Unauthorized",
    "UnauthorizedCaller",
    "InvalidSigner",
    "NotAdmin",
    "NotPayer",
    "NotArbitrator",
    "OracleNotAuthorized",
    "NotAuthorizedUpdater",
    "NotAssignedAgent",
];

/// Result of a call asserted to have been rejected for lack of authorization.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum UnauthorizedOutcome<E> {
    /// The contract returned a typed authorization error variant.
    Contract(E),
    /// `require_auth` aborted in the host before a typed error could be
    /// returned (the signature was missing/invalid).
    HostAbort,
}

fn is_auth_error<E: Debug>(error: &E) -> bool {
    let name = format!("{error:?}");
    AUTH_ERROR_VARIANTS.iter().any(|variant| *variant == name)
}

/// Exact snapshot of every entry a contract owns across instance, persistent
/// and temporary storage.
#[derive(Clone, Debug, Eq, PartialEq)]
struct StorageSnapshot {
    instance: Map<Val, Val>,
    persistent: Map<Val, Val>,
    temporary: Map<Val, Val>,
}

impl StorageSnapshot {
    fn capture(env: &Env, contract: &Address) -> Self {
        env.as_contract(contract, || Self {
            instance: env.storage().instance().all(),
            persistent: env.storage().persistent().all(),
            temporary: env.storage().temporary().all(),
        })
    }
}

/// Captures the contract storage snapshot before an operation so
/// [`AuthAudit::assert_unauthorized`] can prove a rejected call left storage
/// unchanged.
#[derive(Debug)]
pub struct AuthAudit {
    contract: Address,
    before: StorageSnapshot,
}

impl AuthAudit {
    /// Snapshot `contract`'s storage before invoking the operation under test.
    pub fn begin(env: &Env, contract: &Address) -> Self {
        let before = StorageSnapshot::capture(env, contract);
        Self {
            contract: contract.clone(),
            before,
        }
    }

    /// Assert that `result` is an authorization failure and that the contract
    /// storage footprint is exactly unchanged since [`AuthAudit::begin`].
    pub fn assert_unauthorized<T, C, E>(
        self,
        env: &Env,
        result: Result<Result<T, C>, Result<E, InvokeError>>,
    ) -> UnauthorizedOutcome<E>
    where
        E: Debug,
    {
        let after = StorageSnapshot::capture(env, &self.contract);
        assert_eq!(
            self.before, after,
            "unauthorized call mutated storage for contract {:?}",
            self.contract
        );

        match result {
            Err(Ok(error)) => {
                assert!(
                    is_auth_error(&error),
                    "expected a typed authorization error, got {error:?}"
                );
                UnauthorizedOutcome::Contract(error)
            }
            Err(Err(InvokeError::Abort)) => UnauthorizedOutcome::HostAbort,
            Err(Err(other)) => {
                panic!("expected an authorization failure, got host error {other:?}")
            }
            Ok(_) => panic!("expected an authorization failure, but the call succeeded"),
        }
    }
}

/// Run `op`, assert it failed with an authorization error, and assert that the
/// contract's storage was not mutated.
///
/// Accepts typed contract error variants (e.g. `Error::Unauthorized`,
/// `Error::NotAdmin`, `Error::NotPayer`) and `InvokeError::Abort` produced by
/// a missing `require_auth` signature.
pub fn assert_unauthorized<T, C, E, F>(
    env: &Env,
    contract: &Address,
    op: F,
) -> UnauthorizedOutcome<E>
where
    E: Debug,
    F: FnOnce() -> Result<Result<T, C>, Result<E, InvokeError>>,
{
    let audit = AuthAudit::begin(env, contract);
    let result = op();
    audit.assert_unauthorized(env, result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{contract, contracterror, contractimpl, symbol_short, ConversionError, Env};

    #[contract]
    pub struct AuthAuditTestContract;

    #[contractimpl]
    impl AuthAuditTestContract {
        pub fn noop() {}
    }

    #[contracterror]
    #[derive(Copy, Clone, Debug, Eq, PartialEq)]
    #[repr(u32)]
    pub enum TestError {
        Unauthorized = 1,
        NotAdmin = 2,
        Other = 3,
        InvalidSigner = 4,
    }

    type TryResult = Result<Result<(), ConversionError>, Result<TestError, InvokeError>>;

    fn setup() -> (Env, Address) {
        let env = Env::default();
        let contract = env.register(AuthAuditTestContract, ());
        (env, contract)
    }

    fn typed_unauthorized() -> TryResult {
        Err(Ok(TestError::Unauthorized))
    }

    fn typed_not_admin() -> TryResult {
        Err(Ok(TestError::NotAdmin))
    }

    fn typed_invalid_signer() -> TryResult {
        Err(Ok(TestError::InvalidSigner))
    }

    fn typed_other() -> TryResult {
        Err(Ok(TestError::Other))
    }

    fn host_abort() -> TryResult {
        Err(Err(InvokeError::Abort))
    }

    fn success() -> TryResult {
        Ok(Ok(()))
    }

    #[test]
    fn accepts_typed_authorization_error_without_storage_mutation() {
        let (env, contract) = setup();
        let outcome = assert_unauthorized(&env, &contract, typed_unauthorized);
        assert_eq!(
            outcome,
            UnauthorizedOutcome::Contract(TestError::Unauthorized)
        );

        let outcome = assert_unauthorized(&env, &contract, typed_not_admin);
        assert_eq!(outcome, UnauthorizedOutcome::Contract(TestError::NotAdmin));

        let outcome = assert_unauthorized(&env, &contract, typed_invalid_signer);
        assert_eq!(
            outcome,
            UnauthorizedOutcome::Contract(TestError::InvalidSigner)
        );
    }

    #[test]
    fn accepts_host_auth_abort_without_storage_mutation() {
        let (env, contract) = setup();
        let outcome = assert_unauthorized(&env, &contract, host_abort);
        assert_eq!(outcome, UnauthorizedOutcome::HostAbort);
    }

    #[test]
    fn audit_form_asserts_previously_captured_result() {
        let (env, contract) = setup();
        let audit = AuthAudit::begin(&env, &contract);
        let result = typed_unauthorized();
        let outcome = audit.assert_unauthorized(&env, result);
        assert_eq!(
            outcome,
            UnauthorizedOutcome::Contract(TestError::Unauthorized)
        );
    }

    #[test]
    #[should_panic(expected = "mutated storage")]
    fn rejects_unauthorized_call_that_mutated_storage() {
        let (env, contract) = setup();
        let audit = AuthAudit::begin(&env, &contract);
        let result: TryResult = env.as_contract(&contract, || {
            env.storage().instance().set(&symbol_short!("dirty"), &true);
            Err(Ok(TestError::Unauthorized))
        });
        let _ = audit.assert_unauthorized(&env, result);
    }

    #[test]
    #[should_panic(expected = "mutated storage")]
    fn rejects_unauthorized_call_that_overwrote_storage_with_same_size() {
        let (env, contract) = setup();
        env.as_contract(&contract, || {
            env.storage().instance().set(&symbol_short!("flag"), &1u32);
        });
        let audit = AuthAudit::begin(&env, &contract);
        let result: TryResult = env.as_contract(&contract, || {
            env.storage().instance().set(&symbol_short!("flag"), &2u32);
            Err(Ok(TestError::Unauthorized))
        });
        let _ = audit.assert_unauthorized(&env, result);
    }

    #[test]
    #[should_panic(expected = "expected a typed authorization error")]
    fn rejects_non_authorization_contract_error() {
        let (env, contract) = setup();
        let _ = assert_unauthorized(&env, &contract, typed_other);
    }

    #[test]
    #[should_panic(expected = "but the call succeeded")]
    fn rejects_successful_call() {
        let (env, contract) = setup();
        let _ = assert_unauthorized(&env, &contract, success);
    }
}
