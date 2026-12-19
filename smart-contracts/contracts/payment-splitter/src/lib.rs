#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyExists = 1,
    NotFound = 2,
    WeightsMustSum10000 = 3,
    PartiallyReleased = 4,
    NotCompleted = 5,
    AlreadyReleased = 6,
    InvalidAmount = 7,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RecipientShare {
    pub agent: Address,
    pub weight_bps: u32,
    pub amount: i128,
    pub paid: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SplitRecord {
    pub task_id: u64,
    pub coordinator: Address,
    pub token: Address,
    pub total_amount: i128,
    pub recipients: Vec<RecipientShare>,
    pub completed: bool,
    pub released: bool,
    pub refunded: bool,
}

#[contracttype]
pub enum DataKey {
    Split(u64),
}

#[contract]
pub struct PaymentSplitter;

#[contractimpl]
impl PaymentSplitter {
    /// Creates a split and locks `total_amount` tokens from `coordinator`.
    /// `recipients` is a list of (agent_address, weight_bps) summing to 10000.
    pub fn create_split(
        env: Env,
        task_id: u64,
        coordinator: Address,
        token: Address,
        recipients: Vec<(Address, u32)>,
        total_amount: i128,
    ) -> Result<(), Error> {
        coordinator.require_auth();
        if total_amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let key = DataKey::Split(task_id);
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyExists);
        }

        let mut sum: u32 = 0;
        let mut shares: Vec<RecipientShare> = Vec::new(&env);
        for (agent, weight_bps) in recipients.iter() {
            sum = sum
                .checked_add(weight_bps)
                .ok_or(Error::WeightsMustSum10000)?;
            let amount = (total_amount * (weight_bps as i128)) / 10_000i128;
            shares.push_back(RecipientShare {
                agent,
                weight_bps,
                amount,
                paid: false,
            });
        }
        if sum != 10_000 {
            return Err(Error::WeightsMustSum10000);
        }

        // Adjust rounding remainder to last recipient to preserve total.
        let mut allocated: i128 = 0;
        for s in shares.iter() {
            allocated += s.amount;
        }
        let remainder = total_amount - allocated;
        if remainder != 0 {
            let len = shares.len();
            if len > 0 {
                let mut last = shares.get(len - 1).unwrap();
                last.amount += remainder;
                shares.set(len - 1, last);
            }
        }

        let token_client = token::Client::new(&env, &token);
        token_client.transfer(&coordinator, &env.current_contract_address(), &total_amount);

        let record = SplitRecord {
            task_id,
            coordinator: coordinator.clone(),
            token,
            total_amount,
            recipients: shares,
            completed: false,
            released: false,
            refunded: false,
        };
        env.storage().persistent().set(&key, &record);

        env.events().publish(
            (symbol_short!("split"), symbol_short!("created")),
            (task_id, coordinator, total_amount),
        );
        Ok(())
    }

    /// Marks a task as completed. Only coordinator may call.
    pub fn mark_completed(env: Env, task_id: u64) -> Result<(), Error> {
        let key = DataKey::Split(task_id);
        let mut record: SplitRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;
        record.coordinator.require_auth();
        record.completed = true;
        env.storage().persistent().set(&key, &record);
        Ok(())
    }

    /// Atomically releases each agent's proportional share.
    /// Callable only after all nodes are marked completed.
    pub fn release_split(env: Env, task_id: u64) -> Result<(), Error> {
        let key = DataKey::Split(task_id);
        let mut record: SplitRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;
        record.coordinator.require_auth();
        if !record.completed {
            return Err(Error::NotCompleted);
        }
        if record.released {
            return Err(Error::AlreadyReleased);
        }
        if record.refunded {
            return Err(Error::PartiallyReleased);
        }

        let token_client = token::Client::new(&env, &record.token);
        let mut updated: Vec<RecipientShare> = Vec::new(&env);
        for mut share in record.recipients.iter() {
            if !share.paid && share.amount > 0 {
                token_client.transfer(&env.current_contract_address(), &share.agent, &share.amount);
                share.paid = true;
            }
            updated.push_back(share);
        }
        record.recipients = updated;
        record.released = true;
        env.storage().persistent().set(&key, &record);

        env.events().publish(
            (symbol_short!("split"), symbol_short!("released")),
            (task_id, record.total_amount),
        );
        Ok(())
    }

    /// Refunds total_amount back to coordinator. Not allowed if any agent already received payment.
    pub fn refund_split(env: Env, task_id: u64, _reason: soroban_sdk::String) -> Result<(), Error> {
        let key = DataKey::Split(task_id);
        let mut record: SplitRecord = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;
        record.coordinator.require_auth();
        if record.released {
            return Err(Error::PartiallyReleased);
        }
        for share in record.recipients.iter() {
            if share.paid {
                return Err(Error::PartiallyReleased);
            }
        }
        if record.refunded {
            return Ok(());
        }

        let token_client = token::Client::new(&env, &record.token);
        token_client.transfer(
            &env.current_contract_address(),
            &record.coordinator,
            &record.total_amount,
        );
        record.refunded = true;
        env.storage().persistent().set(&key, &record);

        env.events().publish(
            (symbol_short!("split"), symbol_short!("refunded")),
            (task_id, record.coordinator.clone(), record.total_amount),
        );
        Ok(())
    }

    /// Returns the split record for a task.
    pub fn get_split(env: Env, task_id: u64) -> Option<SplitRecord> {
        env.storage().persistent().get(&DataKey::Split(task_id))
    }
}

#[cfg(test)]
mod test;
