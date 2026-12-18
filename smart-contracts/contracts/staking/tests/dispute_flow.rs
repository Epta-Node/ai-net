//! Integration tests (#1027) with the real dispute and agent registry
//! contracts wired to the staking contract.

use agent_registry::{AgentRecord, AgentRegistryContract, AgentRegistryContractClient};
use dispute::{DisputeContract, DisputeContractClient, DisputeVerdict};
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{token, vec, Address, BytesN, Env, Map, String, Symbol};
use staking::{Error, StakeStatus, StakingContract, StakingContractClient};

const XLM: i128 = 10_000_000;
const HOUR: u64 = 60 * 60;
const DAY: u64 = 24 * HOUR;

struct World {
    env: Env,
    xlm: token::Client<'static>,
    token: Address,
    staking: StakingContractClient<'static>,
    dispute: DisputeContractClient<'static>,
    registry: AgentRegistryContractClient<'static>,
    arbitrators: [Address; 3],
    agent_owner: Address,
    submitter: Address,
}

/// Staking, dispute and registry contracts, linked so that an upheld dispute
/// slashes `slash_amount` of the agent's bond to the claimant.
fn world(slash_amount: i128) -> World {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_700_000_000);

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let minter = token::StellarAssetClient::new(&env, &sac.address());
    let agent_owner = Address::generate(&env);
    let submitter = Address::generate(&env);
    minter.mint(&agent_owner, &(100 * XLM));
    minter.mint(&submitter, &(100 * XLM));

    let staking_id = env.register(StakingContract, ());
    let staking = StakingContractClient::new(&env, &staking_id);
    staking.initialize(&admin, &sac.address());

    let dispute_id = env.register(DisputeContract, ());
    let dispute = DisputeContractClient::new(&env, &dispute_id);
    let arbitrators = [
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    ];
    dispute.initialize(
        &admin,
        &vec![
            &env,
            arbitrators[0].clone(),
            arbitrators[1].clone(),
            arbitrators[2].clone(),
        ],
    );
    staking.set_dispute_contract(&dispute_id);
    dispute.set_staking(&staking_id, &slash_amount);

    let registry_id = env.register(AgentRegistryContract, ());
    let registry = AgentRegistryContractClient::new(&env, &registry_id);
    registry.initialize(&admin);

    World {
        xlm: token::Client::new(&env, &sac.address()),
        token: sac.address(),
        env,
        staking,
        dispute,
        registry,
        arbitrators,
        agent_owner,
        submitter,
    }
}

impl World {
    fn register(&self, agent_id: &Symbol) {
        self.registry.register_agent(&AgentRecord {
            id: agent_id.clone(),
            capability: Symbol::new(&self.env, "coding"),
            price_stroops: 1_000,
            endpoint: String::from_str(&self.env, "https://agents.example/coding"),
            owner: self.agent_owner.clone(),
            metadata: Map::new(&self.env),
            bond_amount: agent_registry::DEFAULT_MIN_BOND_STROOPS,
        });
    }

    /// Escrow a payment for a task and dispute it; returns the task id.
    fn pay_and_dispute(&self, agent_id: &Symbol, n: u8, amount: i128) -> BytesN<32> {
        let task_id = BytesN::from_array(&self.env, &[n; 32]);
        self.dispute.create_escrow(
            &task_id,
            &self.submitter,
            &self.agent_owner,
            agent_id,
            &self.token,
            &amount,
        );
        self.dispute.open_dispute(
            &task_id,
            &self.submitter,
            &BytesN::from_array(&self.env, &[0xee; 32]),
        );
        task_id
    }

    fn decide(&self, task_id: &BytesN<32>, verdict: DisputeVerdict) {
        self.dispute.vote(task_id, &self.arbitrators[0], &verdict);
        self.dispute.vote(task_id, &self.arbitrators[1], &verdict);
        self.dispute.resolve(task_id);
    }

    fn advance(&self, secs: u64) {
        self.env.ledger().with_mut(|l| l.timestamp += secs);
    }
}

/// stake → register agent → dispute → slash → verify suspension.
#[test]
fn upheld_dispute_slashes_bond_and_suspends_agent() {
    let w = world(5 * XLM);
    let agent_id = Symbol::new(&w.env, "coding_1");

    w.staking.stake(&agent_id, &w.agent_owner, &(12 * XLM));
    assert!(w.staking.is_eligible(&agent_id));

    w.register(&agent_id);
    assert_eq!(w.registry.get_total_agents(), 1);

    let task_id = w.pay_and_dispute(&agent_id, 1, 20 * XLM);
    assert_eq!(w.staking.get_open_disputes(&agent_id), 1);
    w.decide(&task_id, DisputeVerdict::Uphold);

    // The claimant gets the 20 XLM payment back plus the 5 XLM slash.
    assert_eq!(w.xlm.balance(&w.submitter), 105 * XLM);
    assert_eq!(w.staking.get_open_disputes(&agent_id), 0);

    // 12 - 5 = 7 XLM: below the 10 XLM minimum, so the agent is suspended.
    let stake = w.staking.get_stake(&agent_id);
    assert_eq!(stake.amount, 7 * XLM);
    assert_eq!(stake.status, StakeStatus::Suspended);
    assert!(!w.staking.is_eligible(&agent_id));
}

/// An agent that announced its exit cannot take its bond while disputed.
#[test]
fn bond_stays_locked_until_the_dispute_resolves() {
    let w = world(5 * XLM);
    let agent_id = Symbol::new(&w.env, "coding_1");
    w.staking.stake(&agent_id, &w.agent_owner, &(10 * XLM));
    w.register(&agent_id);

    // Day 0: the agent starts its 7-day exit.
    w.staking.initiate_unstake(&agent_id);

    // Day 6: a submitter disputes the agent's last task.
    w.advance(6 * DAY);
    let task_id = w.pay_and_dispute(&agent_id, 2, 4 * XLM);

    // Day 7.5: the notice period is over, but the dispute is still open.
    w.advance(36 * HOUR);
    assert_eq!(
        w.staking.try_unstake(&agent_id),
        Err(Ok(Error::AgentHasOpenDispute))
    );

    // The arbitrators reject the claim: no slash, and the bond is free.
    w.decide(&task_id, DisputeVerdict::Reject);
    assert_eq!(w.xlm.balance(&w.agent_owner), 90 * XLM + 4 * XLM);
    assert_eq!(w.staking.unstake(&agent_id), 10 * XLM);
    assert_eq!(w.xlm.balance(&w.agent_owner), 104 * XLM);
}
