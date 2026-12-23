#![no_std]

mod errors;
mod types;

#[cfg(test)]
mod test;

use errors::Error;
pub use types::{DataKey, Escrow, EscrowStatus};

use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{
    contract, contractimpl, symbol_short, token, Address, Bytes, BytesN, Env, Map, Symbol, Vec,
};

#[contract]
pub struct PaymentRouter;

#[contractimpl]
impl PaymentRouter {
    pub fn create_task_escrow(
        env: Env,
        task_id: u64,
        coordinator: Address,
        token: Address,
        total_amount: i128,
        amounts: Map<Address, i128>,
        deadline: u64,
    ) -> Result<(), Error> {
        coordinator.require_auth();

        let key = DataKey::Escrow(task_id);
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyExists);
        }

        let mut sum = 0;
        for (_, amount) in amounts.iter() {
            sum += amount;
        }

        if sum != total_amount {
            return Err(Error::InsufficientAmount);
        }

        let token_client = token::Client::new(&env, &token);
        token_client.transfer(&coordinator, &env.current_contract_address(), &total_amount);

        let escrow = Escrow {
            coordinator: coordinator.clone(),
            token,
            total_amount,
            amounts,
            deadline,
        };

        for (node, amount) in escrow.amounts.iter() {
            env.storage()
                .persistent()
                .set(&DataKey::Lock(task_id, node), &amount);
        }
        env.storage()
            .persistent()
            .set(&DataKey::Status(task_id), &EscrowStatus::Locked);
        env.storage().persistent().set(&key, &escrow);

        env.events().publish(
            (symbol_short!("Escrow"), symbol_short!("Created")),
            (task_id, coordinator, total_amount),
        );

        Ok(())
    }

    pub fn release_to_agent(
        env: Env,
        task_id: u64,
        agents: Vec<Address>,
    ) -> Result<(), Error> {
        let key = DataKey::Escrow(task_id);
        let mut escrow: Escrow = env.storage().persistent().get(&key).ok_or(Error::NotFound)?;

        escrow.coordinator.require_auth();

        if env.ledger().timestamp() > escrow.deadline {
            return Err(Error::Expired);
        }

        let token_client = token::Client::new(&env, &escrow.token);

        for agent in agents.iter() {
            if let Some(amount) = escrow.amounts.get(agent.clone()) {
                if amount > 0 {
                    token_client.transfer(&env.current_contract_address(), &agent, &amount);
                    escrow.amounts.set(agent.clone(), 0);

                    env.events().publish(
                        (symbol_short!("Payment"), symbol_short!("Released")),
                        (task_id, agent, amount),
                    );
                }
            }
        }

        if escrow.amounts.iter().all(|(_, amount)| amount == 0) {
            env.storage()
                .persistent()
                .set(&DataKey::Status(task_id), &EscrowStatus::Released);
        }

        env.storage().persistent().set(&key, &escrow);
        Ok(())
    }

    pub fn refund_coordinator(env: Env, task_id: u64) -> Result<(), Error> {
        let key = DataKey::Escrow(task_id);
        let mut escrow: Escrow = env.storage().persistent().get(&key).ok_or(Error::NotFound)?;

        // Only the coordinator that funded the escrow may trigger a refund (#1157).
        escrow.coordinator.require_auth();

        // Duplicate refund: documented no-op. The escrow is already settled, so
        // nothing is transferred and no second event is emitted.
        if env.storage().persistent().has(&DataKey::Refunded(task_id)) {
            return Ok(());
        }

        if env.ledger().timestamp() <= escrow.deadline {
            return Err(Error::NotExpired);
        }

        // Everything was already released to agents: there is nothing to refund.
        if escrow.amounts.iter().all(|(_, amount)| amount == 0) {
            return Err(Error::AlreadyPaid);
        }

        let token_client = token::Client::new(&env, &escrow.token);

        let mut refunded_amount = 0;
        for (agent, amount) in escrow.amounts.iter() {
            if amount > 0 {
                refunded_amount += amount;
                escrow.amounts.set(agent, 0);
            }
        }

        if refunded_amount > 0 {
            token_client.transfer(&env.current_contract_address(), &escrow.coordinator, &refunded_amount);
        }

        env.storage().persistent().set(&key, &escrow);
        env.storage()
            .persistent()
            .set(&DataKey::Status(task_id), &EscrowStatus::Refunded);

        env.events().publish(
            (symbol_short!("Escrow"), symbol_short!("Refunded")),
            (task_id, escrow.coordinator, refunded_amount),
        );

        Ok(())
    }

    /// Look up the escrow balance for a `(task_id, node_id)` pair (#1156).
    ///
    /// Returns `(balance_id, locked_amount, status)`, or `None` for an unknown
    /// pair. `balance_id` is `sha256(task_id_be || node_xdr)`, so it is stable
    /// and stays the same after release or refund; `locked_amount` is what was
    /// originally locked for the node.
    pub fn get_balance_id(
        env: Env,
        task_id: u64,
        node_id: Address,
    ) -> Option<(BytesN<32>, i128, EscrowStatus)> {
        let amount: i128 = env
            .storage()
            .persistent()
            .get(&DataKey::Lock(task_id, node_id.clone()))?;
        let status: EscrowStatus = env
            .storage()
            .persistent()
            .get(&DataKey::Status(task_id))
            .unwrap_or(EscrowStatus::Locked);

        let mut preimage = Bytes::new(&env);
        preimage.extend_from_array(&task_id.to_be_bytes());
        preimage.append(&node_id.to_xdr(&env));
        let id: BytesN<32> = env.crypto().sha256(&preimage).into();

        Some((id, amount, status))
    }
}
