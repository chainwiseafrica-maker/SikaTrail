/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly RPC_URL: string
  readonly NETWORK_PASSPHRASE: string
  readonly ORDER_ESCROW_ID: string
  readonly PAYOUT_SPLITTER_ID: string
  readonly ADVANCE_POOL_ID: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
