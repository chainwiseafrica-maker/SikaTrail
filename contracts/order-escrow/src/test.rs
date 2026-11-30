#![cfg(test)]

use crate::{OrderEscrow, OrderEscrowClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, BytesN, Env, String,
};

#[test]
fn creates_funds_and_rejects_stranger_attestation() {
    let env = Env::default();
    env.mock_all_auths();

    let buyer = Address::generate(&env);
    let exporter = Address::generate(&env);
    let qa = Address::generate(&env);
    let freight = Address::generate(&env);
    let stranger = Address::generate(&env);

    let contract = env.register(OrderEscrow, ());
    let client = OrderEscrowClient::new(&env, &contract);

    let token_admin = Address::generate(&env);
    let token_contract = env
        .register_stellar_asset_contract_v2(token_admin.clone())
        .address();
    let token = soroban_sdk::token::StellarAssetClient::new(&env, &token_contract);
    token.mint(&buyer, &100_000_000i128);
    client.initialize(&buyer, &token_contract);

    env.ledger().set_timestamp(100);
    let id = client.create_and_fund(
        &buyer,
        &exporter,
        &token_contract,
        &100_000_000i128,
        &qa,
        &freight,
        &500,
        &String::from_str(&env, "Cocoa export to Tema"),
    );

    let order = client.get_order(&id);
    assert_eq!(order.amount, 100_000_000);
    assert_eq!(order.id, id);

    let hash = BytesN::from_array(&env, &[7u8; 32]);
    let result = client.try_attest(&id, &stranger, &hash);
    assert!(result.is_err());

    client.attest(&id, &qa, &hash);
    assert!(client.get_order(&id).qa_hash.is_some());

    assert_eq!(client.get_order_ids().len(), 1);
    assert_eq!(client.list_orders().len(), 1);
}

#[test]
fn release_requires_both_attestations_and_refund_after_deadline() {
    let env = Env::default();
    env.mock_all_auths();

    let buyer = Address::generate(&env);
    let exporter = Address::generate(&env);
    let qa = Address::generate(&env);
    let freight = Address::generate(&env);

    let contract = env.register(OrderEscrow, ());
    let client = OrderEscrowClient::new(&env, &contract);

    let token_admin = Address::generate(&env);
    let token_contract = env
        .register_stellar_asset_contract_v2(token_admin.clone())
        .address();
    let token = soroban_sdk::token::StellarAssetClient::new(&env, &token_contract);
    token.mint(&buyer, &100_000_000i128);
    client.initialize(&buyer, &token_contract);

    env.ledger().set_timestamp(100);
    let id = client.create_and_fund(
        &buyer,
        &exporter,
        &token_contract,
        &100_000_000i128,
        &qa,
        &freight,
        &200,
        &String::from_str(&env, "Cashew export to Accra"),
    );

    let hash = BytesN::from_array(&env, &[9u8; 32]);
    client.attest(&id, &qa, &hash);
    assert!(client.try_release(&id, &1i128, &10_000u32, &0i128).is_err());

    env.ledger().set_timestamp(201);
    client.refund(&id);
    assert_eq!(client.get_order(&id).status, 2);
}
