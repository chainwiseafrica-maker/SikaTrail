#![cfg(test)]

use crate::{AdvancePool, AdvancePoolClient};
use soroban_sdk::{testutils::Address as _, Address, Env};

#[test]
fn rejects_advance_above_half_of_order() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let escrow = Address::generate(&env);
    let exporter = Address::generate(&env);

    let token_admin = Address::generate(&env);
    let token = env
        .register_stellar_asset_contract_v2(token_admin.clone())
        .address();

    let contract = env.register(AdvancePool, ());
    let client = AdvancePoolClient::new(&env, &contract);
    client.initialize(&admin, &escrow, &token);

    let result = client.try_advance(&1, &exporter, &100, &51);
    assert!(result.is_err());
}

#[test]
fn supports_pool_deposit_and_withdrawal() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let escrow = Address::generate(&env);
    let lp = Address::generate(&env);

    let token_admin = Address::generate(&env);
    let token_contract = env
        .register_stellar_asset_contract_v2(token_admin.clone())
        .address();
    let asset = soroban_sdk::token::StellarAssetClient::new(&env, &token_contract);
    asset.mint(&lp, &1_000);

    let contract = env.register(AdvancePool, ());
    let client = AdvancePoolClient::new(&env, &contract);
    client.initialize(&admin, &escrow, &token_contract);

    client.deposit(&lp, &400);
    client.withdraw(&lp, &100);
}

#[test]
fn farmer_loan_repayment_sets_balance_to_zero() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let escrow = Address::generate(&env);
    let lp = Address::generate(&env);
    let farmer = Address::generate(&env);

    let token_admin = Address::generate(&env);
    let token_contract = env
        .register_stellar_asset_contract_v2(token_admin.clone())
        .address();
    let asset = soroban_sdk::token::StellarAssetClient::new(&env, &token_contract);
    asset.mint(&lp, &1_000);

    let contract = env.register(AdvancePool, ());
    let client = AdvancePoolClient::new(&env, &contract);
    client.initialize(&admin, &escrow, &token_contract);

    client.deposit(&lp, &400);
    let repayment = client.request_farmer_loan(&7u64, &farmer, &100);
    assert_eq!(repayment, 105);

    asset.mint(&farmer, &105);
    client.repay_farmer_loan(&7u64, &farmer, &105);

    let loan = client.get_farmer_loan(&7u64, &farmer).unwrap();
    assert_eq!(loan.balance, 0);
    assert_eq!(client.list_farmer_loans(&7u64).len(), 1);
}
