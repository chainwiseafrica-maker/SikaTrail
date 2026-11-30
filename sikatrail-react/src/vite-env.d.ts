/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_RPC_URL: string
  readonly VITE_NETWORK_PASSPHRASE: string
  readonly VITE_ORDER_ESCROW_ID: string
  readonly VITE_PAYOUT_SPLITTER_ID: string
  readonly VITE_ADVANCE_POOL_ID: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
