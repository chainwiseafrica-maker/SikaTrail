#![cfg(test)]

use crate::{PayoutSplitter, PayoutSplitterClient};
use soroban_sdk::{testutils::Address as _, Address, Env};

#[test]
fn logs_duplicate_farmer_deliveries() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let escrow = Address::generate(&env);
    let aggregator = Address::generate(&env);
    let farmer = Address::generate(&env);

    let contract = env.register(PayoutSplitter, ());
    let client = PayoutSplitterClient::new(&env, &contract);
    client.initialize(&admin, &escrow);

    client.log_delivery(&7, &aggregator, &farmer, &40);
    client.log_delivery(&7, &aggregator, &farmer, &60);

    let delivery = client.get_delivery(&7, &farmer).unwrap();
    assert_eq!(delivery.kg, 100);
    assert_eq!(delivery.aggregator, aggregator);
}
