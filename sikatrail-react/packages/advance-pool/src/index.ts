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
    contractId: "CBYXK2BYWWPM6SACHSBY45JCQZS4LY6IQHPUEELQT5TVOBJ7DG2DHS63",
  }
} as const


export interface FarmerLoan {
  balance: i128;
  farmer: string;
  fee_percent: u32;
  order_id: u64;
  principal: i128;
}

export interface Client {
  /**
   * Construct and simulate a repay transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  repay: ({order_id, payer, token}: {order_id: u64, payer: string, token: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a advance transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  advance: ({order_id, exporter, order_amount, amount}: {order_id: u64, exporter: string, order_amount: i128, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a deposit transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  deposit: ({lp, amount}: {lp: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a withdraw transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  withdraw: ({lp, amount}: {lp: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a initialize transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  initialize: ({admin, escrow, token}: {admin: string, escrow: string, token: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a lp_balance transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  lp_balance: ({lp}: {lp: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a get_advance transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_advance: ({order_id}: {order_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a pool_balance transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  pool_balance: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a get_farmer_loan transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_farmer_loan: ({order_id, farmer}: {order_id: u64, farmer: string}, options?: MethodOptions) => Promise<AssembledTransaction<Option<FarmerLoan>>>

  /**
   * Construct and simulate a list_farmer_loans transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  list_farmer_loans: ({order_id}: {order_id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Array<FarmerLoan>>>

  /**
   * Construct and simulate a repay_farmer_loan transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  repay_farmer_loan: ({order_id, farmer, amount}: {order_id: u64, farmer: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a request_farmer_loan transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  request_farmer_loan: ({order_id, farmer, amount}: {order_id: u64, farmer: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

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
      new ContractSpec([ "AAAAAQAAAAAAAAAAAAAACkZhcm1lckxvYW4AAAAAAAUAAAAAAAAAB2JhbGFuY2UAAAAACwAAAAAAAAAGZmFybWVyAAAAAAATAAAAAAAAAAtmZWVfcGVyY2VudAAAAAAEAAAAAAAAAAhvcmRlcl9pZAAAAAYAAAAAAAAACXByaW5jaXBhbAAAAAAAAAs=",
        "AAAAAAAAAAAAAAAFcmVwYXkAAAAAAAADAAAAAAAAAAhvcmRlcl9pZAAAAAYAAAAAAAAABXBheWVyAAAAAAAAEwAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAQAAAAs=",
        "AAAAAAAAAAAAAAAHYWR2YW5jZQAAAAAEAAAAAAAAAAhvcmRlcl9pZAAAAAYAAAAAAAAACGV4cG9ydGVyAAAAEwAAAAAAAAAMb3JkZXJfYW1vdW50AAAACwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAQAAAAs=",
        "AAAAAAAAAAAAAAAHZGVwb3NpdAAAAAACAAAAAAAAAAJscAAAAAAAEwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAA==",
        "AAAAAAAAAAAAAAAId2l0aGRyYXcAAAACAAAAAAAAAAJscAAAAAAAEwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAA==",
        "AAAAAAAAAAAAAAAKaW5pdGlhbGl6ZQAAAAAAAwAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAAAAAAZlc2Nyb3cAAAAAABMAAAAAAAAABXRva2VuAAAAAAAAEwAAAAA=",
        "AAAAAAAAAAAAAAAKbHBfYmFsYW5jZQAAAAAAAQAAAAAAAAACbHAAAAAAABMAAAABAAAACw==",
        "AAAAAAAAAAAAAAALZ2V0X2FkdmFuY2UAAAAAAQAAAAAAAAAIb3JkZXJfaWQAAAAGAAAAAQAAAAs=",
        "AAAAAAAAAAAAAAAMcG9vbF9iYWxhbmNlAAAAAAAAAAEAAAAL",
        "AAAAAAAAAAAAAAAPZ2V0X2Zhcm1lcl9sb2FuAAAAAAIAAAAAAAAACG9yZGVyX2lkAAAABgAAAAAAAAAGZmFybWVyAAAAAAATAAAAAQAAA+gAAAfQAAAACkZhcm1lckxvYW4AAA==",
        "AAAAAAAAAAAAAAARbGlzdF9mYXJtZXJfbG9hbnMAAAAAAAABAAAAAAAAAAhvcmRlcl9pZAAAAAYAAAABAAAD6gAAB9AAAAAKRmFybWVyTG9hbgAA",
        "AAAAAAAAAAAAAAARcmVwYXlfZmFybWVyX2xvYW4AAAAAAAADAAAAAAAAAAhvcmRlcl9pZAAAAAYAAAAAAAAABmZhcm1lcgAAAAAAEwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAQAAAAs=",
        "AAAAAAAAAAAAAAATcmVxdWVzdF9mYXJtZXJfbG9hbgAAAAADAAAAAAAAAAhvcmRlcl9pZAAAAAYAAAAAAAAABmZhcm1lcgAAAAAAEwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAQAAAAs=" ]),
      options
    )
  }
  public readonly fromJSON = {
    repay: this.txFromJSON<i128>,
        advance: this.txFromJSON<i128>,
        deposit: this.txFromJSON<null>,
        withdraw: this.txFromJSON<null>,
        initialize: this.txFromJSON<null>,
        lp_balance: this.txFromJSON<i128>,
        get_advance: this.txFromJSON<i128>,
        pool_balance: this.txFromJSON<i128>,
        get_farmer_loan: this.txFromJSON<Option<FarmerLoan>>,
        list_farmer_loans: this.txFromJSON<Array<FarmerLoan>>,
        repay_farmer_loan: this.txFromJSON<i128>,
        request_farmer_loan: this.txFromJSON<i128>
  }
}