#![cfg(test)]

//! Exhaustive status transition matrix (#1154).
//!
//! Every ordered pair of statuses is checked against the documented legal
//! edges, and the terminal states are exercised through the contract to prove a
//! rejected transition leaves storage untouched.

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, BytesN, Env,
};

const ALL: [TaskStatus; 7] = [
    TaskStatus::Created,
    TaskStatus::Queued,
    TaskStatus::Assigned,
    TaskStatus::Running,
    TaskStatus::Completed,
    TaskStatus::Failed,
    TaskStatus::Cancelled,
];

/// The complete set of legal `(from, to)` edges.
const LEGAL: [(TaskStatus, TaskStatus); 14] = [
    (TaskStatus::Created, TaskStatus::Queued),
    (TaskStatus::Created, TaskStatus::Assigned),
    (TaskStatus::Created, TaskStatus::Cancelled),
    (TaskStatus::Created, TaskStatus::Failed),
    (TaskStatus::Queued, TaskStatus::Assigned),
    (TaskStatus::Queued, TaskStatus::Running),
    (TaskStatus::Queued, TaskStatus::Cancelled),
    (TaskStatus::Queued, TaskStatus::Failed),
    (TaskStatus::Assigned, TaskStatus::Running),
    (TaskStatus::Assigned, TaskStatus::Cancelled),
    (TaskStatus::Assigned, TaskStatus::Failed),
    (TaskStatus::Running, TaskStatus::Completed),
    (TaskStatus::Running, TaskStatus::Failed),
    (TaskStatus::Running, TaskStatus::Cancelled),
];

struct Fixture {
    env: Env,
    client: TaskStoreContractClient<'static>,
    creator: Address,
}

fn fixture() -> Fixture {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|ledger| {
        ledger.timestamp = 1_700_000_000;
        ledger.sequence_number = 100;
    });
    let contract_id = env.register(TaskStoreContract, ());
    let client = TaskStoreContractClient::new(&env, &contract_id);
    client.initialize(&Address::generate(&env));
    let creator = Address::generate(&env);
    Fixture { env, client, creator }
}

fn new_task(f: &Fixture, seed: u8) -> BytesN<32> {
    let id = BytesN::from_array(&f.env, &[seed; 32]);
    f.client
        .create_task(&id, &f.creator, &BytesN::from_array(&f.env, &[9; 32]), &1_000);
    id
}

/// Drive a fresh task to `target` along a legal path.
fn task_in(f: &Fixture, seed: u8, target: TaskStatus) -> BytesN<32> {
    let id = new_task(f, seed);
    let path: &[TaskStatus] = match target {
        TaskStatus::Created => &[],
        TaskStatus::Queued => &[TaskStatus::Queued],
        TaskStatus::Assigned => &[TaskStatus::Queued, TaskStatus::Assigned],
        TaskStatus::Running => &[TaskStatus::Queued, TaskStatus::Assigned, TaskStatus::Running],
        TaskStatus::Completed => &[
            TaskStatus::Queued,
            TaskStatus::Assigned,
            TaskStatus::Running,
            TaskStatus::Completed,
        ],
        TaskStatus::Failed => &[TaskStatus::Failed],
        TaskStatus::Cancelled => &[TaskStatus::Cancelled],
    };
    for step in path {
        f.client.update_status(&id, step, &f.creator);
    }
    id
}

#[test]
fn the_transition_table_matches_the_documented_matrix_for_every_pair() {
    for from in ALL {
        for to in ALL {
            let expected = LEGAL.iter().any(|&(a, b)| a == from && b == to);
            assert_eq!(
                can_transition(from, to),
                expected,
                "unexpected result for {:?} -> {:?}",
                from,
                to
            );
        }
    }
}

#[test]
fn every_legal_edge_succeeds_and_persists() {
    let f = fixture();
    let mut seed = 1u8;
    for (from, to) in LEGAL {
        let id = task_in(&f, seed, from);
        seed += 1;
        f.client.update_status(&id, &to, &f.creator);
        assert_eq!(f.client.get_task_lifecycle_status(&id), to);
    }
}

#[test]
fn every_illegal_edge_is_rejected_and_leaves_the_task_unchanged() {
    let f = fixture();
    let mut seed = 100u8;
    for from in ALL {
        for to in ALL {
            if LEGAL.iter().any(|&(a, b)| a == from && b == to) {
                continue;
            }
            let id = task_in(&f, seed, from);
            seed += 1;
            let history_before = f.client.get_history(&id).len();

            assert_eq!(
                f.client.try_update_status(&id, &to, &f.creator),
                Err(Ok(Error::InvalidStatusTransition)),
                "{:?} -> {:?} must be rejected",
                from,
                to
            );

            assert_eq!(f.client.get_task_lifecycle_status(&id), from);
            assert_eq!(f.client.get_history(&id).len(), history_before);
        }
    }
}

#[test]
fn terminal_states_cannot_be_mutated() {
    let f = fixture();
    let mut seed = 200u8;
    for terminal in [TaskStatus::Completed, TaskStatus::Failed, TaskStatus::Cancelled] {
        let id = task_in(&f, seed, terminal);
        seed += 1;
        let record_before = f.client.get_task(&id);
        for to in ALL {
            assert_eq!(
                f.client.try_update_status(&id, &to, &f.creator),
                Err(Ok(Error::InvalidStatusTransition))
            );
        }
        assert_eq!(f.client.get_task(&id), record_before);
    }
}
