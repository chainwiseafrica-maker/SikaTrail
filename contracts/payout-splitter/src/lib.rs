#![no_std]

use soroban_sdk::{
    contract, contractimpl, contracttype, token, Address, Env, IntoVal, Symbol, Vec,
};

// About 5 seconds per ledger: keep data alive for ~30 days, refreshed once under ~6 days remain.
const BUMP_THRESHOLD: u32 = 100_000;
const BUMP_TO: u32 = 500_000;

#[contracttype]
#[derive(Clone)]
pub struct Delivery {
    pub aggregator: Address,
    pub farmer: Address,
    pub kg: u32,
}

#[contracttype]
#[derive(Clone)]
pub enum PayoutKey {
    Delivery(u64, Address),
    Farmers(u64),
    Escrow,
    AdvancePool,
    Admin,
}

#[contract]
pub struct PayoutSplitter;

#[contractimpl]
impl PayoutSplitter {
    pub fn initialize(env: Env, admin: Address, escrow: Address) {
        if env.storage().instance().has(&PayoutKey::Admin) {
            panic!("already initialized");
        }
        admin.require_auth();
        env.storage().instance().set(&PayoutKey::Admin, &admin);
        env.storage().instance().set(&PayoutKey::Escrow, &escrow);
    }

    // Lets the admin correct the escrow address without redeploying.
    pub fn set_escrow(env: Env, admin: Address, escrow: Address) {
        let stored: Address = env.storage().instance().get(&PayoutKey::Admin).unwrap();
        admin.require_auth();
        assert!(admin == stored, "admin only");
        env.storage().instance().set(&PayoutKey::Escrow, &escrow);
    }

    pub fn get_escrow(env: Env) -> Address {
        env.storage().instance().get(&PayoutKey::Escrow).unwrap()
    }

    pub fn set_advance_pool(env: Env, admin: Address, pool: Address) {
        let stored: Address = env.storage().instance().get(&PayoutKey::Admin).unwrap();
        admin.require_auth();
        assert!(admin == stored, "admin only");
        env.storage().instance().set(&PayoutKey::AdvancePool, &pool);
    }

    pub fn log_delivery(
        env: Env,
        order_id: u64,
        aggregator: Address,
        farmer: Address,
        kg: u32,
    ) {
        aggregator.require_auth();
        assert!(kg > 0, "kg must be positive");

        let delivery_key = PayoutKey::Delivery(order_id, farmer.clone());

        let mut current: u32 = env
            .storage()
            .persistent()
            .get(&delivery_key)
            .unwrap_or(Delivery { aggregator: aggregator.clone(), farmer: farmer.clone(), kg: 0 })
            .kg;
        current = current.checked_add(kg).expect("delivery overflow");

        let delivery = Delivery { aggregator, farmer: farmer.clone(), kg: current };
        env.storage().persistent().set(&delivery_key, &delivery);
        env.storage().persistent().extend_ttl(&delivery_key, BUMP_THRESHOLD, BUMP_TO);

        let mut farmers: Vec<Address> = env
            .storage()
            .persistent()
            .get(&PayoutKey::Farmers(order_id))
            .unwrap_or(Vec::new(&env));
        if !farmers.contains(&farmer) {
            farmers.push_back(farmer);
            env.storage().persistent().set(&PayoutKey::Farmers(order_id), &farmers);
        }
        env.storage()
            .persistent()
            .extend_ttl(&PayoutKey::Farmers(order_id), BUMP_THRESHOLD, BUMP_TO);
    }

    pub fn release(
        env: Env,
        order_id: u64,
        token: Address,
        exporter: Address,
        total: i128,
        price_per_kg: i128,
        farmer_pct: u32,
        aggregator_fee: i128,
    ) {
        let escrow: Address = env.storage().instance().get(&PayoutKey::Escrow).unwrap();
        escrow.require_auth();

        assert!(env.current_contract_address() != escrow, "invalid caller");

        assert!(total > 0, "invalid total");
        assert!(price_per_kg > 0, "invalid price");
        assert!(farmer_pct <= 10_000, "invalid farmer percentage");

        let token_client = token::Client::new(&env, &token);
        let splitter = env.current_contract_address();
        let mut remaining = total;

        if let Some(pool) = env.storage().instance().get::<PayoutKey, Address>(&PayoutKey::AdvancePool) {
            let advance_args = soroban_sdk::vec![
                &env,
                order_id.into_val(&env),
            ];
            let principal: i128 = env.invoke_contract(
                &pool,
                &Symbol::new(&env, "get_advance"),
                advance_args,
            );

            if principal > 0 {
                let fee = principal * 5 / 100;
                let repayment = principal.checked_add(fee).expect("repayment overflow");
                assert!(repayment <= remaining, "repayment exceeds escrow");

                token_client.transfer(&splitter, &pool, &repayment);

                let repay_args = soroban_sdk::vec![
                    &env,
                    order_id.into_val(&env),
                    splitter.clone().into_val(&env),
                    token.clone().into_val(&env),
                ];
                let repaid: i128 = env.invoke_contract(
                    &pool,
                    &Symbol::new(&env, "repay"),
                    repay_args,
                );
                assert!(repaid == repayment, "unexpected advance repayment");
                remaining = remaining.checked_sub(repaid).expect("repayment exceeds escrow");
            }
        }

        let farmers: Vec<Address> = env
            .storage()
            .persistent()
            .get(&PayoutKey::Farmers(order_id))
            .unwrap_or(Vec::new(&env));

        let mut farmer_total: i128 = 0;
        for farmer in farmers.iter() {
            let delivery: Delivery = env
                .storage()
                .persistent()
                .get(&PayoutKey::Delivery(order_id, farmer.clone()))
                .unwrap();

            let kg = i128::from(delivery.kg);
            let gross = kg
                .checked_mul(price_per_kg)
                .expect("farmer gross overflow")
                .checked_mul(i128::from(farmer_pct))
                .expect("farmer payout overflow")
                / i128::from(10_000);

            if gross > 0 {
                token_client.transfer(&splitter, &farmer, &gross);
                farmer_total = farmer_total.checked_add(gross).expect("farmer total overflow");
            }
        }

        remaining = remaining.checked_sub(farmer_total).expect("farmer payouts exceed escrow");

        let fee = if aggregator_fee > remaining { remaining } else { aggregator_fee };
        if fee > 0 {
            let deliveries_key = PayoutKey::Farmers(order_id);
            let farmers: Vec<Address> = env
                .storage()
                .persistent()
                .get(&deliveries_key)
                .unwrap_or(Vec::new(&env));
            if let Some(first) = farmers.first() {
                let delivery: Delivery = env
                    .storage()
                    .persistent()
                    .get(&PayoutKey::Delivery(order_id, first))
                    .unwrap();
                token_client.transfer(&splitter, &delivery.aggregator, &fee);
                remaining = remaining.checked_sub(fee).expect("aggregator fee exceeds remaining balance");
            }
        }

        if remaining > 0 {
            token_client.transfer(&splitter, &exporter, &remaining);
        }
    }

    pub fn get_delivery(env: Env, order_id: u64, farmer: Address) -> Option<Delivery> {
        env.storage().persistent().get(&PayoutKey::Delivery(order_id, farmer))
    }
}

mod test;