#![no_std]

use soroban_sdk::{
    contract, contractimpl, contracttype, token, Address, BytesN, Env, IntoVal, String, Symbol, Vec,
};

const FUNDED: u32 = 0;
const RELEASED: u32 = 1;
const REFUNDED: u32 = 2;

// About 5 seconds per ledger: keep data alive for ~30 days, refreshed once under ~6 days remain.
const BUMP_THRESHOLD: u32 = 100_000;
const BUMP_TO: u32 = 500_000;

#[contracttype]
#[derive(Clone)]
pub struct Order {
    pub id: u64,
    pub buyer: Address,
    pub exporter: Address,
    pub token: Address,
    pub amount: i128,
    pub qa: Address,
    pub freight: Address,
    pub qa_hash: Option<BytesN<32>>,
    pub bol_hash: Option<BytesN<32>>,
    pub deadline: u64,
    pub status: u32,
    pub description: String,
}

#[contracttype]
#[derive(Clone)]
pub enum OrderKey {
    Order(u64),
}

#[contracttype]
#[derive(Clone)]
pub enum ConfigKey {
    NextId,
    Admin,
    Splitter,
    LocalToken,
    OrderIds,
}

#[contract]
pub struct OrderEscrow;

#[contractimpl]
impl OrderEscrow {
    pub fn initialize(env: Env, admin: Address, local_token: Address) {
        if env.storage().instance().has(&ConfigKey::Admin) {
            panic!("already initialized");
        }
        admin.require_auth();
        env.storage().instance().set(&ConfigKey::Admin, &admin);
        env.storage().instance().set(&ConfigKey::NextId, &0u64);
        env.storage().instance().set(&ConfigKey::LocalToken, &local_token);
    }

    pub fn set_splitter(env: Env, admin: Address, splitter: Address) {
        let stored: Address = env.storage().instance().get(&ConfigKey::Admin).unwrap();
        admin.require_auth();
        assert!(admin == stored, "admin only");
        env.storage().instance().set(&ConfigKey::Splitter, &splitter);
    }

    pub fn get_splitter(env: Env) -> Option<Address> {
        env.storage().instance().get(&ConfigKey::Splitter)
    }

    pub fn create_and_fund(
        env: Env,
        buyer: Address,
        exporter: Address,
        token: Address,
        amount: i128,
        qa: Address,
        freight: Address,
        deadline: u64,
        description: String,
    ) -> u64 {
        assert!(amount > 0, "amount must be positive");
        assert!(deadline > env.ledger().timestamp(), "invalid deadline");
        assert!(qa != freight, "qa and freight must be different addresses");
        let local_token: Address = env
            .storage()
            .instance()
            .get(&ConfigKey::LocalToken)
            .expect("local token not configured");
        assert!(token == local_token, "payments must use local token");
        assert!(description.len() > 0, "description must not be empty");
        buyer.require_auth();

        token::Client::new(&env, &token).transfer(
            &buyer,
            &env.current_contract_address(),
            &amount,
        );

        let id: u64 = env.storage().instance().get(&ConfigKey::NextId).unwrap_or(0);
        env.storage().instance().set(&ConfigKey::NextId, &(id + 1));

        let order = Order {
            id,
            buyer,
            exporter,
            token,
            amount,
            qa,
            freight,
            qa_hash: None,
            bol_hash: None,
            deadline,
            status: FUNDED,
            description,
        };
        env.storage().persistent().set(&OrderKey::Order(id), &order);
        env.storage()
            .persistent()
            .extend_ttl(&OrderKey::Order(id), BUMP_THRESHOLD, BUMP_TO);

        let mut ids: Vec<u64> = env
            .storage()
            .instance()
            .get(&ConfigKey::OrderIds)
            .unwrap_or(Vec::new(&env));
        ids.push_back(id);
        env.storage().instance().set(&ConfigKey::OrderIds, &ids);
        env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP_TO);

        id
    }

    pub fn attest(env: Env, id: u64, signer: Address, doc_hash: BytesN<32>) {
        signer.require_auth();
        let mut order: Order = env.storage().persistent().get(&OrderKey::Order(id)).unwrap();
        assert!(order.status == FUNDED, "order not funded");

        if signer == order.qa {
            assert!(order.qa_hash.is_none(), "QA already attested");
            order.qa_hash = Some(doc_hash);
        } else if signer == order.freight {
            assert!(order.bol_hash.is_none(), "freight already attested");
            order.bol_hash = Some(doc_hash);
        } else {
            panic!("not an attestor");
        }

        env.storage().persistent().set(&OrderKey::Order(id), &order);
        env.storage()
            .persistent()
            .extend_ttl(&OrderKey::Order(id), BUMP_THRESHOLD, BUMP_TO);
    }

    pub fn refund(env: Env, id: u64) {
        let mut order: Order = env.storage().persistent().get(&OrderKey::Order(id)).unwrap();
        assert!(order.status == FUNDED, "order not funded");
        assert!(env.ledger().timestamp() > order.deadline, "deadline not reached");

        token::Client::new(&env, &order.token).transfer(
            &env.current_contract_address(),
            &order.buyer,
            &order.amount,
        );
        order.status = REFUNDED;
        env.storage().persistent().set(&OrderKey::Order(id), &order);
        env.storage()
            .persistent()
            .extend_ttl(&OrderKey::Order(id), BUMP_THRESHOLD, BUMP_TO);
    }

    pub fn release(
        env: Env,
        id: u64,
        price_per_kg: i128,
        farmer_pct: u32,
        aggregator_fee: i128,
    ) {
        let mut order: Order = env.storage().persistent().get(&OrderKey::Order(id)).unwrap();
        // Only the buyer decides when the escrow is paid out.
        order.buyer.require_auth();

        assert!(order.status == FUNDED, "order not funded");
        assert!(order.qa_hash.is_some(), "QA attestation missing");
        assert!(order.bol_hash.is_some(), "freight attestation missing");
        assert!(farmer_pct <= 10_000, "farmer percentage exceeds 100%");
        assert!(aggregator_fee >= 0, "invalid aggregator fee");

        let splitter: Address = env
            .storage()
            .instance()
            .get(&ConfigKey::Splitter)
            .expect("splitter not configured");

        token::Client::new(&env, &order.token).transfer(
            &env.current_contract_address(),
            &splitter,
            &order.amount,
        );

        let args = soroban_sdk::vec![
            &env,
            id.into_val(&env),
            order.token.into_val(&env),
            order.exporter.into_val(&env),
            order.amount.into_val(&env),
            price_per_kg.into_val(&env),
            farmer_pct.into_val(&env),
            aggregator_fee.into_val(&env),
        ];
        let _: () = env.invoke_contract(&splitter, &Symbol::new(&env, "release"), args);

        order.status = RELEASED;
        env.storage().persistent().set(&OrderKey::Order(id), &order);
        env.storage()
            .persistent()
            .extend_ttl(&OrderKey::Order(id), BUMP_THRESHOLD, BUMP_TO);
    }

    pub fn get_order(env: Env, id: u64) -> Order {
        env.storage().persistent().get(&OrderKey::Order(id)).unwrap()
    }

    pub fn get_order_ids(env: Env) -> Vec<u64> {
        env.storage()
            .instance()
            .get(&ConfigKey::OrderIds)
            .unwrap_or(Vec::new(&env))
    }

    pub fn list_orders(env: Env) -> Vec<Order> {
        let ids: Vec<u64> = env
            .storage()
            .instance()
            .get(&ConfigKey::OrderIds)
            .unwrap_or(Vec::new(&env));
        let mut orders = Vec::new(&env);
        for id in ids.iter() {
            if let Some(order) = env.storage().persistent().get::<OrderKey, Order>(&OrderKey::Order(id)) {
                orders.push_back(order);
            }
        }
        orders
    }
}

mod test;