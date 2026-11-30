import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

if (typeof window !== "undefined") {
  //@ts-ignore Buffer exists
  window.Buffer = window.Buffer || Buffer;
}


export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CC5RR7NOASCO4EGAKC6GZYA3Y2QBZOBBZSOGRTRLBZZ6WVYCMQON5PML",
  }
} as const


export interface Delivery {
  aggregator: string;
  farmer: string;
  kg: u32;
}

export interface Client {
  /**
   * Construct and simulate a release transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  release: ({order_id, token, exporter, total, price_per_kg, farmer_pct, aggregator_fee}: {order_id: u64, token: string, exporter: string, total: i128, price_per_kg: i128, farmer_pct: u32, aggregator_fee: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a initialize transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  initialize: ({admin, escrow}: {admin: string, escrow: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a get_delivery transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_delivery: ({order_id, farmer}: {order_id: u64, farmer: string}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Delivery>>>

  /**
   * Construct and simulate a log_delivery transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  log_delivery: ({order_id, aggregator, farmer, kg}: {order_id: u64, aggregator: string, farmer: string, kg: u32}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a set_advance_pool transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_advance_pool: ({admin, pool}: {admin: string, pool: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAQAAAAAAAAAAAAAACERlbGl2ZXJ5AAAAAwAAAAAAAAAKYWdncmVnYXRvcgAAAAAAEwAAAAAAAAAGZmFybWVyAAAAAAATAAAAAAAAAAJrZwAAAAAABA==",
        "AAAAAAAAAAAAAAAHcmVsZWFzZQAAAAAHAAAAAAAAAAhvcmRlcl9pZAAAAAYAAAAAAAAABXRva2VuAAAAAAAAEwAAAAAAAAAIZXhwb3J0ZXIAAAATAAAAAAAAAAV0b3RhbAAAAAAAAAsAAAAAAAAADHByaWNlX3Blcl9rZwAAAAsAAAAAAAAACmZhcm1lcl9wY3QAAAAAAAQAAAAAAAAADmFnZ3JlZ2F0b3JfZmVlAAAAAAALAAAAAA==",
        "AAAAAAAAAAAAAAAKaW5pdGlhbGl6ZQAAAAAAAgAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAAAAAAZlc2Nyb3cAAAAAABMAAAAA",
        "AAAAAAAAAAAAAAAMZ2V0X2RlbGl2ZXJ5AAAAAgAAAAAAAAAIb3JkZXJfaWQAAAAGAAAAAAAAAAZmYXJtZXIAAAAAABMAAAABAAAD6AAAB9AAAAAIRGVsaXZlcnk=",
        "AAAAAAAAAAAAAAAMbG9nX2RlbGl2ZXJ5AAAABAAAAAAAAAAIb3JkZXJfaWQAAAAGAAAAAAAAAAphZ2dyZWdhdG9yAAAAAAATAAAAAAAAAAZmYXJtZXIAAAAAABMAAAAAAAAAAmtnAAAAAAAEAAAAAA==",
        "AAAAAAAAAAAAAAAQc2V0X2FkdmFuY2VfcG9vbAAAAAIAAAAAAAAABWFkbWluAAAAAAAAEwAAAAAAAAAEcG9vbAAAABMAAAAA" ]),
      options
    )
  }
  public readonly fromJSON = {
    release: this.txFromJSON<null>,
        initialize: this.txFromJSON<null>,
        get_delivery: this.txFromJSON<Option<Delivery>>,
        log_delivery: this.txFromJSON<null>,
        set_advance_pool: this.txFromJSON<null>
  }
}