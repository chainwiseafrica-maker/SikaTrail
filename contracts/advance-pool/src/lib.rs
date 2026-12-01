#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, token, Address, Env, Vec};

// About 5 seconds per ledger: keep data alive for ~30 days, refreshed once under ~6 days remain.
const BUMP_THRESHOLD: u32 = 100_000;
const BUMP_TO: u32 = 500_000;

#[contracttype]
#[derive(Clone)]
pub enum AdvanceKey {
    Admin,
    Escrow,
    Liquidity,
    Pool,
    Advance(u64),
    FarmerLoan(u64, Address),
    FarmerLoanIds(u64),
    LpBalance(Address),
}

#[contracttype]
#[derive(Clone)]
pub struct FarmerLoan {
    pub order_id: u64,
    pub farmer: Address,
    pub principal: i128,
    pub balance: i128,
    pub fee_percent: u32,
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
        env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP_TO);

        let lp_key = AdvanceKey::LpBalance(lp.clone());
        let lp_balance: i128 = env.storage().persistent().get(&lp_key).unwrap_or(0);
        env.storage().persistent().set(&lp_key, &lp_balance.checked_add(amount).unwrap());
        env.storage().persistent().extend_ttl(&lp_key, BUMP_THRESHOLD, BUMP_TO);
    }

    pub fn withdraw(env: Env, lp: Address, amount: i128) {
        lp.require_auth();
        assert!(amount > 0, "amount must be positive");

        // An LP can only take back what they deposited.
        let lp_key = AdvanceKey::LpBalance(lp.clone());
        let lp_balance: i128 = env.storage().persistent().get(&lp_key).unwrap_or(0);
        assert!(amount <= lp_balance, "amount exceeds your deposit");

        let balance: i128 = env.storage().instance().get(&AdvanceKey::Pool).unwrap_or(0);
        assert!(amount <= balance, "insufficient pool liquidity");

        let token: Address = env.storage().instance().get(&AdvanceKey::Liquidity).unwrap();
        token::Client::new(&env, &token).transfer(
            &env.current_contract_address(),
            &lp,
            &amount,
        );
        env.storage().instance().set(&AdvanceKey::Pool, &balance.checked_sub(amount).unwrap());
        env.storage().persistent().set(&lp_key, &lp_balance.checked_sub(amount).unwrap());
        env.storage().persistent().extend_ttl(&lp_key, BUMP_THRESHOLD, BUMP_TO);
    }

    pub fn pool_balance(env: Env) -> i128 {
        env.storage().instance().get(&AdvanceKey::Pool).unwrap_or(0)
    }

    pub fn lp_balance(env: Env, lp: Address) -> i128 {
        env.storage().persistent().get(&AdvanceKey::LpBalance(lp)).unwrap_or(0)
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
        env.storage()
            .persistent()
            .extend_ttl(&AdvanceKey::Advance(order_id), BUMP_THRESHOLD, BUMP_TO);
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

    pub fn request_farmer_loan(
        env: Env,
        order_id: u64,
        farmer: Address,
        amount: i128,
    ) -> i128 {
        farmer.require_auth();
        assert!(amount > 0, "amount must be positive");

        let pool: i128 = env.storage().instance().get(&AdvanceKey::Pool).unwrap_or(0);
        assert!(amount <= pool, "insufficient pool liquidity");

        let key = AdvanceKey::FarmerLoan(order_id, farmer.clone());
        if let Some(existing) = env
            .storage()
            .persistent()
            .get::<AdvanceKey, FarmerLoan>(&key)
        {
            assert!(existing.balance == 0, "existing loan must be repaid first");
        }

        let fee = amount * 5 / 100;
        let balance = amount.checked_add(fee).expect("loan balance overflow");
        let token: Address = env.storage().instance().get(&AdvanceKey::Liquidity).unwrap();

        token::Client::new(&env, &token).transfer(
            &env.current_contract_address(),
            &farmer,
            &amount,
        );

        env.storage().instance().set(&AdvanceKey::Pool, &pool.checked_sub(amount).unwrap());
        env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP_TO);

        let loan = FarmerLoan {
            order_id,
            farmer: farmer.clone(),
            principal: amount,
            balance,
            fee_percent: 5,
        };
        env.storage().persistent().set(&key, &loan);
        env.storage().persistent().extend_ttl(&key, BUMP_THRESHOLD, BUMP_TO);

        let mut order_farmers: Vec<Address> = env
            .storage()
            .persistent()
            .get(&AdvanceKey::FarmerLoanIds(order_id))
            .unwrap_or(Vec::new(&env));
        if !order_farmers.contains(&farmer) {
            order_farmers.push_back(farmer);
            env.storage()
                .persistent()
                .set(&AdvanceKey::FarmerLoanIds(order_id), &order_farmers);
        }
        env.storage()
            .persistent()
            .extend_ttl(&AdvanceKey::FarmerLoanIds(order_id), BUMP_THRESHOLD, BUMP_TO);

        balance
    }

    pub fn repay_farmer_loan(
        env: Env,
        order_id: u64,
        farmer: Address,
        amount: i128,
    ) -> i128 {
        farmer.require_auth();
        assert!(amount > 0, "amount must be positive");

        let key = AdvanceKey::FarmerLoan(order_id, farmer.clone());
        let mut loan: FarmerLoan = env
            .storage()
            .persistent()
            .get(&key)
            .expect("farmer loan not found for this order");
        assert!(loan.balance > 0, "farmer loan already repaid");
        assert!(amount == loan.balance, "repayment must equal full loan balance");

        let token: Address = env.storage().instance().get(&AdvanceKey::Liquidity).unwrap();
        token::Client::new(&env, &token).transfer(
            &farmer,
            &env.current_contract_address(),
            &loan.balance,
        );

        let pool: i128 = env.storage().instance().get(&AdvanceKey::Pool).unwrap_or(0);
        env.storage().instance().set(
            &AdvanceKey::Pool,
            &pool.checked_add(loan.balance).unwrap(),
        );

        loan.balance = 0;
        env.storage().persistent().set(&key, &loan);
        env.storage().persistent().extend_ttl(&key, BUMP_THRESHOLD, BUMP_TO);
        0
    }

    pub fn get_farmer_loan(
        env: Env,
        order_id: u64,
        farmer: Address,
    ) -> Option<FarmerLoan> {
        env.storage()
            .persistent()
            .get(&AdvanceKey::FarmerLoan(order_id, farmer))
    }

    pub fn list_farmer_loans(env: Env, order_id: u64) -> Vec<FarmerLoan> {
        let farmer_ids: Vec<Address> = env
            .storage()
            .persistent()
            .get(&AdvanceKey::FarmerLoanIds(order_id))
            .unwrap_or(Vec::new(&env));
        let mut loans = Vec::new(&env);
        for farmer in farmer_ids.iter() {
            if let Some(loan) = env
                .storage()
                .persistent()
                .get::<AdvanceKey, FarmerLoan>(&AdvanceKey::FarmerLoan(order_id, farmer))
            {
                loans.push_back(loan);
            }
        }
        loans
    }
}

mod test;