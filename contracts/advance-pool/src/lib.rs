#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, token, Address, Env};

#[contracttype]
#[derive(Clone)]
pub enum AdvanceKey {
    Admin,
    Escrow,
    Liquidity,
    Pool,
    Advance(u64),
}

#[contract]
pub struct AdvancePool;

#[contractimpl]
impl AdvancePool {
    pub fn initialize(env: Env, admin: Address, escrow: Address, token: Address) {
        if env.storage().instance().has(&AdvanceKey::Admin) {
            panic!("already initialized");
        }
        admin.require_auth();
        env.storage().instance().set(&AdvanceKey::Admin, &admin);
        env.storage().instance().set(&AdvanceKey::Escrow, &escrow);
        env.storage().instance().set(&AdvanceKey::Liquidity, &token);
    }

    pub fn deposit(env: Env, lp: Address, amount: i128) {
        lp.require_auth();
        assert!(amount > 0, "amount must be positive");

        let token: Address = env.storage().instance().get(&AdvanceKey::Liquidity).unwrap();
        token::Client::new(&env, &token).transfer(
            &lp,
            &env.current_contract_address(),
            &amount,
        );

        let balance: i128 = env.storage().instance().get(&AdvanceKey::Pool).unwrap_or(0);
        env.storage().instance().set(&AdvanceKey::Pool, &balance.checked_add(amount).unwrap());
    }

    pub fn withdraw(env: Env, lp: Address, amount: i128) {
        lp.require_auth();
        assert!(amount > 0, "amount must be positive");

        let balance: i128 = env.storage().instance().get(&AdvanceKey::Pool).unwrap_or(0);
        assert!(amount <= balance, "insufficient pool liquidity");

        let token: Address = env.storage().instance().get(&AdvanceKey::Liquidity).unwrap();
        token::Client::new(&env, &token).transfer(
            &env.current_contract_address(),
            &lp,
            &amount,
        );
        env.storage().instance().set(&AdvanceKey::Pool, &balance.checked_sub(amount).unwrap());
    }

    pub fn advance(
        env: Env,
        order_id: u64,
        exporter: Address,
        order_amount: i128,
        amount: i128,
    ) -> i128 {
        let escrow: Address = env.storage().instance().get(&AdvanceKey::Escrow).unwrap();
        escrow.require_auth();
        assert!(amount > 0, "amount must be positive");
        assert!(amount <= order_amount / 2, "advance exceeds 50% of order");
        assert!(!env.storage().persistent().has(&AdvanceKey::Advance(order_id)), "advance already given");

        let pool: i128 = env.storage().instance().get(&AdvanceKey::Pool).unwrap_or(0);
        assert!(amount <= pool, "insufficient pool liquidity");

        let token: Address = env.storage().instance().get(&AdvanceKey::Liquidity).unwrap();
        token::Client::new(&env, &token).transfer(
            &env.current_contract_address(),
            &exporter,
            &amount,
        );

        env.storage().instance().set(&AdvanceKey::Pool, &pool.checked_sub(amount).unwrap());
        env.storage().persistent().set(&AdvanceKey::Advance(order_id), &amount);
        env.storage().persistent().extend_ttl(&AdvanceKey::Advance(order_id), 500, 5000);
        amount
    }

    pub fn repay(
        env: Env,
        order_id: u64,
        payer: Address,
        token: Address,
    ) -> i128 {
        payer.require_auth();

        let principal: i128 = env
            .storage()
            .persistent()
            .get(&AdvanceKey::Advance(order_id))
            .unwrap_or(0);
        if principal == 0 {
            return 0;
        }

        // Fixed 5% fee, rounded down.
        let fee = principal * 5 / 100;
        let repayment = principal.checked_add(fee).unwrap();

        // The caller (PayoutSplitter) must transfer this amount to this contract
        // before invoking repay. This check makes the pool balance auditable.
        let balance: i128 = env
            .storage()
            .instance()
            .get(&AdvanceKey::Pool)
            .unwrap_or(0);
        let actual = token::Client::new(&env, &token).balance(
            &env.current_contract_address(),
        );

        let already_available = actual - balance;
        assert!(already_available >= repayment, "advance repayment not received");

        env.storage().instance().set(
            &AdvanceKey::Pool,
            &balance.checked_add(repayment).unwrap(),
        );
        env.storage().persistent().remove(&AdvanceKey::Advance(order_id));
        repayment
    }

    pub fn get_advance(env: Env, order_id: u64) -> i128 {
        env.storage().persistent().get(&AdvanceKey::Advance(order_id)).unwrap_or(0)
    }
}

mod test;
