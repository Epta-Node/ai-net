#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{Address as _, MockAuth, MockAuthInvoke};
use soroban_sdk::{Address, Bytes, BytesN, Env, IntoVal};

struct Setup {
    env: Env,
    client: ReputationContractClient<'static>,
    coordinator: Address,
}

fn setup() -> Setup {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(ReputationContract, ());
    let client = ReputationContractClient::new(&env, &id);
    let admin = Address::generate(&env);
    client.initialize(&admin);
    let coordinator = Address::generate(&env);
    client.add_coordinator(&coordinator);
    Setup {
        env,
        client,
        coordinator,
    }
}

fn agent(env: &Env, n: u32) -> Bytes {
    let mut b = Bytes::from_slice(env, b"agent-");
    b.extend_from_array(&n.to_be_bytes());
    b
}

fn task(env: &Env, n: u32) -> BytesN<32> {
    let mut raw = [0u8; 32];
    raw[28..].copy_from_slice(&n.to_be_bytes());
    BytesN::from_array(env, &raw)
}

impl Setup {
    fn record(&self, agent_n: u32, task_n: u32, success: bool, quality: u32) -> ReputationRecord {
        self.client.record_completion(
            &self.coordinator,
            &agent(&self.env, agent_n),
            &task(&self.env, task_n),
            &success,
            &quality,
        )
    }
}

#[test]
fn success_adds_quality_score() {
    let t = setup();
    let rec = t.record(1, 1, true, 80);
    assert_eq!(rec.score, 80);
    assert_eq!(t.client.get_reputation(&agent(&t.env, 1)), rec);
    assert_eq!(rec.total_tasks, 1);
    assert_eq!(rec.success_rate, 100);
}

#[test]
fn failure_subtracts_penalty_and_floors_at_zero() {
    let t = setup();
    let rec = t.record(1, 1, false, 0);
    assert_eq!(rec.score, 0, "a new agent's failure is floored at 0");

    t.record(1, 2, true, 80);
    let rec = t.record(1, 3, false, 0);
    assert_eq!(rec.score, 80 - FAILURE_PENALTY);
}

#[test]
fn failure_ignores_quality_score() {
    let t = setup();
    t.record(1, 1, true, 50);
    assert_eq!(t.record(1, 2, false, 100).score, 25);
}

#[test]
fn score_never_exceeds_max() {
    let t = setup();
    for task_n in 0..15 {
        t.record(1, task_n, true, 100);
    }
    let rec = t.client.get_reputation(&agent(&t.env, 1));
    assert_eq!(rec.score, MAX_SCORE);
    assert_eq!(rec.total_tasks, 15);
}

#[test]
fn success_rate_is_whole_percent() {
    let t = setup();
    t.record(1, 1, true, 10);
    t.record(1, 2, true, 10);
    t.record(1, 3, false, 0);
    assert_eq!(t.client.get_reputation(&agent(&t.env, 1)).success_rate, 66);
    t.record(1, 4, true, 10);
    assert_eq!(t.client.get_reputation(&agent(&t.env, 1)).success_rate, 75);
}

#[test]
fn unknown_agent_has_zero_record() {
    let t = setup();
    assert_eq!(
        t.client.get_reputation(&agent(&t.env, 99)),
        ReputationRecord {
            score: 0,
            total_tasks: 0,
            success_rate: 0
        }
    );
}

#[test]
fn unregistered_coordinator_is_unauthorized() {
    let t = setup();
    let stranger = Address::generate(&t.env);
    let res =
        t.client
            .try_record_completion(&stranger, &agent(&t.env, 1), &task(&t.env, 1), &true, &80);
    assert_eq!(res, Err(Ok(Error::Unauthorized)));
    assert_eq!(t.client.get_reputation(&agent(&t.env, 1)).score, 0);
}

#[test]
fn removed_coordinator_is_unauthorized() {
    let t = setup();
    t.client.remove_coordinator(&t.coordinator);
    assert!(!t.client.is_coordinator(&t.coordinator));
    let res = t.client.try_record_completion(
        &t.coordinator,
        &agent(&t.env, 1),
        &task(&t.env, 1),
        &true,
        &80,
    );
    assert_eq!(res, Err(Ok(Error::Unauthorized)));
}

#[test]
fn record_requires_coordinator_signature() {
    let env = Env::default();
    let id = env.register(ReputationContract, ());
    let client = ReputationContractClient::new(&env, &id);
    let admin = Address::generate(&env);
    let coordinator = Address::generate(&env);
    env.mock_all_auths();
    client.initialize(&admin);
    client.add_coordinator(&coordinator);

    // Only the admin signs: the coordinator's own authorization is missing.
    let agent_id = agent(&env, 1);
    let task_id = task(&env, 1);
    env.mock_auths(&[MockAuth {
        address: &admin,
        invoke: &MockAuthInvoke {
            contract: &id,
            fn_name: "record_completion",
            args: (&coordinator, &agent_id, &task_id, true, 80u32).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(client
        .try_record_completion(&coordinator, &agent_id, &task_id, &true, &80)
        .is_err());
}

#[test]
fn duplicate_task_is_rejected() {
    let t = setup();
    t.record(1, 1, true, 80);
    let res = t.client.try_record_completion(
        &t.coordinator,
        &agent(&t.env, 1),
        &task(&t.env, 1),
        &true,
        &80,
    );
    assert_eq!(res, Err(Ok(Error::AlreadyRecorded)));
    assert_eq!(t.client.get_reputation(&agent(&t.env, 1)).score, 80);
    // The same task id may still be recorded for a different agent.
    assert_eq!(t.record(2, 1, true, 40).score, 40);
}

#[test]
fn invalid_inputs_are_rejected() {
    let t = setup();
    let res = t.client.try_record_completion(
        &t.coordinator,
        &agent(&t.env, 1),
        &task(&t.env, 1),
        &true,
        &101,
    );
    assert_eq!(res, Err(Ok(Error::InvalidQualityScore)));

    let res = t.client.try_record_completion(
        &t.coordinator,
        &Bytes::new(&t.env),
        &task(&t.env, 1),
        &true,
        &10,
    );
    assert_eq!(res, Err(Ok(Error::InvalidAgentId)));

    let too_long = Bytes::from_array(&t.env, &[7u8; (MAX_AGENT_ID_LEN + 1) as usize]);
    let res =
        t.client
            .try_record_completion(&t.coordinator, &too_long, &task(&t.env, 1), &true, &10);
    assert_eq!(res, Err(Ok(Error::InvalidAgentId)));
}

#[test]
fn leaderboard_respects_limit_with_many_agents() {
    let t = setup();
    for n in 0..25 {
        // Distinct scores: agent n scores n + 1.
        t.record(n, n, true, n + 1);
    }
    let top5 = t.client.get_leaderboard(&5);
    assert_eq!(top5.len(), 5);
    for (i, (id, score)) in top5.iter().enumerate() {
        let expected = 24 - i as u32;
        assert_eq!(id, agent(&t.env, expected));
        assert_eq!(score, (expected + 1) as i64);
    }
    assert_eq!(
        t.client.get_leaderboard(&MAX_LEADERBOARD).len(),
        MAX_LEADERBOARD
    );
    assert_eq!(t.client.get_leaderboard(&0).len(), 0);
    assert_eq!(
        t.client.try_get_leaderboard(&(MAX_LEADERBOARD + 1)),
        Err(Ok(Error::InvalidLimit))
    );
}

#[test]
fn leaderboard_moves_agents_and_keeps_ties_in_arrival_order() {
    let t = setup();
    t.record(1, 1, true, 50);
    t.record(2, 2, true, 50);
    t.record(3, 3, true, 30);
    let board = t.client.get_leaderboard(&3);
    assert_eq!(board.get(0).unwrap().0, agent(&t.env, 1));
    assert_eq!(board.get(1).unwrap().0, agent(&t.env, 2));

    // Agent 3 overtakes both; agent 1 drops below agent 2.
    t.record(3, 4, true, 40);
    t.record(1, 5, false, 0);
    let board = t.client.get_leaderboard(&3);
    assert_eq!(board.get(0).unwrap(), (agent(&t.env, 3), 70));
    assert_eq!(board.get(1).unwrap(), (agent(&t.env, 2), 50));
    assert_eq!(board.get(2).unwrap(), (agent(&t.env, 1), 25));
}

#[test]
fn unlisted_agent_replaces_a_dropped_agent_on_its_next_update() {
    let t = setup();
    for n in 0..MAX_LEADERBOARD {
        t.record(n, n, true, 50);
    }
    // Agent 100 scores 40: below every listed agent, so not on the board.
    t.record(100, 100, true, 40);
    assert!(!t
        .client
        .get_leaderboard(&MAX_LEADERBOARD)
        .iter()
        .any(|(id, _)| id == agent(&t.env, 100)));

    // Listed agent 0 falls to 25. It stays listed, now last, even though
    // unlisted agent 100 has 40: the board only learns about agent 100 when
    // agent 100's own score changes.
    t.record(0, 200, false, 0);
    let board = t.client.get_leaderboard(&MAX_LEADERBOARD);
    assert_eq!(board.len(), MAX_LEADERBOARD);
    assert_eq!(board.last().unwrap(), (agent(&t.env, 0), 25));

    // Agent 100's next update puts it on the board and pushes agent 0 off.
    t.record(100, 101, true, 1);
    let board = t.client.get_leaderboard(&MAX_LEADERBOARD);
    assert_eq!(board.len(), MAX_LEADERBOARD);
    assert_eq!(board.last().unwrap(), (agent(&t.env, 100), 41));
    assert!(!board.iter().any(|(id, _)| id == agent(&t.env, 0)));
}

#[test]
fn initialize_twice_fails() {
    let t = setup();
    let other = Address::generate(&t.env);
    assert_eq!(
        t.client.try_initialize(&other),
        Err(Ok(Error::AlreadyInitialized))
    );
}

// ---- Leaderboard pagination (#1160) ----
// 30 agents with fixed, distinct scores 1..=30. The board keeps the top 20
// (scores 30 down to 11).

fn seeded_board() -> Setup {
    let t = setup();
    for n in 1..=30u32 {
        t.record(n, n, true, n);
    }
    t
}

#[test]
fn leaderboard_pages_are_disjoint_and_globally_ordered() {
    let t = seeded_board();
    let first = t.client.get_leaderboard_page(&0, &10);
    let second = t.client.get_leaderboard_page(&10, &10);
    assert_eq!(first.len(), 10);
    assert_eq!(second.len(), 10);

    let mut scores = std::vec::Vec::new();
    for (_, score) in first.iter() {
        scores.push(score);
    }
    for (id, score) in second.iter() {
        assert!(
            !first.iter().any(|(other, _)| other == id),
            "pages overlap"
        );
        scores.push(score);
    }

    let expected: std::vec::Vec<i64> = (11..=30).rev().collect();
    assert_eq!(scores, expected);
}

#[test]
fn leaderboard_page_limit_above_cap_clamps_to_twenty() {
    let t = seeded_board();
    let page = t.client.get_leaderboard_page(&0, &50);
    assert_eq!(page.len(), MAX_LEADERBOARD);
}

#[test]
fn leaderboard_page_past_the_end_is_empty() {
    let t = seeded_board();
    assert_eq!(t.client.get_leaderboard_page(&20, &10).len(), 0);
    assert_eq!(t.client.get_leaderboard_page(&1_000, &10).len(), 0);
}
