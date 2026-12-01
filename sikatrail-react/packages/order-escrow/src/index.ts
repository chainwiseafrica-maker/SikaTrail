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
    contractId: "CCJK2PIETPJRWYV5JYGO4PDXJU2LCP366ZYNECXTJD2J7U7B42F4HBZ6",
  }
} as const


export interface Order {
  amount: i128;
  bol_hash: Option<Buffer>;
  buyer: string;
  deadline: u64;
  description: string;
  exporter: string;
  freight: string;
  id: u64;
  qa: string;
  qa_hash: Option<Buffer>;
  status: u32;
  token: string;
}

export interface Client {
  /**
   * Construct and simulate a attest transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  attest: ({id, signer, doc_hash}: {id: u64, signer: string, doc_hash: Buffer}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a refund transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  refund: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a release transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  release: ({id, price_per_kg, farmer_pct, aggregator_fee}: {id: u64, price_per_kg: i128, farmer_pct: u32, aggregator_fee: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a get_order transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_order: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Order>>

  /**
   * Construct and simulate a initialize transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  initialize: ({admin, local_token}: {admin: string, local_token: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a list_orders transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  list_orders: (options?: MethodOptions) => Promise<AssembledTransaction<Array<Order>>>

  /**
   * Construct and simulate a get_splitter transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_splitter: (options?: MethodOptions) => Promise<AssembledTransaction<Option<string>>>

  /**
   * Construct and simulate a set_splitter transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_splitter: ({admin, splitter}: {admin: string, splitter: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a get_order_ids transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_order_ids: (options?: MethodOptions) => Promise<AssembledTransaction<Array<u64>>>

  /**
   * Construct and simulate a create_and_fund transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  create_and_fund: ({buyer, exporter, token, amount, qa, freight, deadline, description}: {buyer: string, exporter: string, token: string, amount: i128, qa: string, freight: string, deadline: u64, description: string}, options?: MethodOptions) => Promise<AssembledTransaction<u64>>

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
      new ContractSpec([ "AAAAAQAAAAAAAAAAAAAABU9yZGVyAAAAAAAADAAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAhib2xfaGFzaAAAA+gAAAPuAAAAIAAAAAAAAAAFYnV5ZXIAAAAAAAATAAAAAAAAAAhkZWFkbGluZQAAAAYAAAAAAAAAC2Rlc2NyaXB0aW9uAAAAABAAAAAAAAAACGV4cG9ydGVyAAAAEwAAAAAAAAAHZnJlaWdodAAAAAATAAAAAAAAAAJpZAAAAAAABgAAAAAAAAACcWEAAAAAABMAAAAAAAAAB3FhX2hhc2gAAAAD6AAAA+4AAAAgAAAAAAAAAAZzdGF0dXMAAAAAAAQAAAAAAAAABXRva2VuAAAAAAAAEw==",
        "AAAAAAAAAAAAAAAGYXR0ZXN0AAAAAAADAAAAAAAAAAJpZAAAAAAABgAAAAAAAAAGc2lnbmVyAAAAAAATAAAAAAAAAAhkb2NfaGFzaAAAA+4AAAAgAAAAAA==",
        "AAAAAAAAAAAAAAAGcmVmdW5kAAAAAAABAAAAAAAAAAJpZAAAAAAABgAAAAA=",
        "AAAAAAAAAAAAAAAHcmVsZWFzZQAAAAAEAAAAAAAAAAJpZAAAAAAABgAAAAAAAAAMcHJpY2VfcGVyX2tnAAAACwAAAAAAAAAKZmFybWVyX3BjdAAAAAAABAAAAAAAAAAOYWdncmVnYXRvcl9mZWUAAAAAAAsAAAAA",
        "AAAAAAAAAAAAAAAJZ2V0X29yZGVyAAAAAAAAAQAAAAAAAAACaWQAAAAAAAYAAAABAAAH0AAAAAVPcmRlcgAAAA==",
        "AAAAAAAAAAAAAAAKaW5pdGlhbGl6ZQAAAAAAAgAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAAAAAAtsb2NhbF90b2tlbgAAAAATAAAAAA==",
        "AAAAAAAAAAAAAAALbGlzdF9vcmRlcnMAAAAAAAAAAAEAAAPqAAAH0AAAAAVPcmRlcgAAAA==",
        "AAAAAAAAAAAAAAAMZ2V0X3NwbGl0dGVyAAAAAAAAAAEAAAPoAAAAEw==",
        "AAAAAAAAAAAAAAAMc2V0X3NwbGl0dGVyAAAAAgAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAAAAAAhzcGxpdHRlcgAAABMAAAAA",
        "AAAAAAAAAAAAAAANZ2V0X29yZGVyX2lkcwAAAAAAAAAAAAABAAAD6gAAAAY=",
        "AAAAAAAAAAAAAAAPY3JlYXRlX2FuZF9mdW5kAAAAAAgAAAAAAAAABWJ1eWVyAAAAAAAAEwAAAAAAAAAIZXhwb3J0ZXIAAAATAAAAAAAAAAV0b2tlbgAAAAAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAACcWEAAAAAABMAAAAAAAAAB2ZyZWlnaHQAAAAAEwAAAAAAAAAIZGVhZGxpbmUAAAAGAAAAAAAAAAtkZXNjcmlwdGlvbgAAAAAQAAAAAQAAAAY=" ]),
      options
    )
  }
  public readonly fromJSON = {
    attest: this.txFromJSON<null>,
        refund: this.txFromJSON<null>,
        release: this.txFromJSON<null>,
        get_order: this.txFromJSON<Order>,
        initialize: this.txFromJSON<null>,
        list_orders: this.txFromJSON<Array<Order>>,
        get_splitter: this.txFromJSON<Option<string>>,
        set_splitter: this.txFromJSON<null>,
        get_order_ids: this.txFromJSON<Array<u64>>,
        create_and_fund: this.txFromJSON<u64>
  }
}