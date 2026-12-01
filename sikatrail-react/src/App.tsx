import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { StellarWalletsKit } from '@creit.tech/stellar-wallets-kit/sdk'
import { defaultModules } from '@creit.tech/stellar-wallets-kit/modules/utils'
import { Client as EscrowClient } from 'order-escrow'
import { Client as AdvancePoolClient } from 'advance-pool'
import {
  Account,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk'
import './App.css'

const RPC_URL = import.meta.env.SIKA_RPC_URL
const NETWORK_PASSPHRASE = import.meta.env.SIKA_NETWORK_PASSPHRASE
const ESCROW_ID = import.meta.env.SIKA_ORDER_ESCROW_ID
const ADVANCE_POOL_ID = import.meta.env.SIKA_ADVANCE_POOL_ID
const LOCAL_TOKEN_ID = Asset.native().contractId(NETWORK_PASSPHRASE)
const STROOPS = 10_000_000

// One farmer fulfils the whole order, so the exporter address (the farmer) receives the full payout.
// The splitter still requires a price above 0, but with farmer_pct = 0 it never affects the amounts.
const RELEASE_PRICE_PER_KG = 10_000_000n
const RELEASE_FARMER_PCT = 0
const RELEASE_AGGREGATOR_FEE = 0n

// Set to false to silence the info logs. Errors are always printed.
const DEBUG = true

type OrderEntry = { id: string; data: any }

const TABS = [
  { id: 'fund', label: 'Fund' },
  { id: 'attest', label: 'Attest' },
  { id: 'trace', label: 'Trace' },
  { id: 'orders', label: 'Orders' },
  { id: 'loans', label: 'Loans' },
  { id: 'payout', label: 'Payout' },
] as const

type TabId = (typeof TABS)[number]['id']

// Start the wallet kit once. The try/catch protects against hot-reload re-initialising it.
try {
  StellarWalletsKit.init({
    modules: defaultModules(),
    network: NETWORK_PASSPHRASE === Networks.PUBLIC ? Networks.PUBLIC : Networks.TESTNET,
  } as any)
} catch (error) {
  console.warn('[SikaTrail:init] StellarWalletsKit.init failed or was already called', error)
}

/* ----------------------------- logging helpers ---------------------------- */

function log(scope: string, message: string, data?: unknown) {
  if (!DEBUG) return
  if (data === undefined) console.log(`[SikaTrail:${scope}] ${message}`)
  else console.log(`[SikaTrail:${scope}] ${message}`, data)
}

function logError(scope: string, error: unknown) {
  console.group(`[SikaTrail:${scope}] ERROR`)
  if (error instanceof Error) {
    console.error('name:', error.name)
    console.error('message:', error.message)
    console.error('stack:', error.stack)
    if ((error as any).cause) console.error('cause:', (error as any).cause)
  } else {
    console.error('non-Error value thrown:', error)
  }

  const extra = error as any
  for (const key of [
    'sendTransactionResponse',
    'getTransactionResponse',
    'simulation',
    'result',
    'response',
    'code',
    'data',
  ]) {
    if (extra?.[key] !== undefined) console.error(`${key}:`, extra[key])
  }

  console.error('raw error object:', error)
  console.groupEnd()
}

function background(scope: string, promise: Promise<unknown>) {
  promise.catch((error) => logError(scope, error))
}

function safeNative(value: any) {
  try {
    return scValToNative(value)
  } catch {
    try {
      return value.toXDR('base64')
    } catch {
      return String(value)
    }
  }
}

function describeResultXdr(resultXdr: any) {
  try {
    const result = resultXdr?.result?.()
    const top = result?.switch?.()?.name
    let inner = ''
    try {
      inner = result?.results?.()?.[0]?.tr?.()?.invokeHostFunctionResult?.()?.switch?.()?.name ?? ''
    } catch {
      // not an invoke-host-function result
    }
    return [top, inner].filter(Boolean).join(' / ')
  } catch {
    return ''
  }
}

function decodeDiagnosticEvents(events: any[] | undefined) {
  return (events ?? []).map((event) => {
    try {
      const body = event.event().body().v0()
      return {
        topics: body.topics().map((topic: any) => safeNative(topic)),
        data: safeNative(body.data()),
      }
    } catch {
      try {
        return event.toXDR('base64')
      } catch {
        return String(event)
      }
    }
  })
}

/* ------------------------------ other helpers ----------------------------- */

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message
  const message = (error as any)?.message
  return typeof message === 'string' ? message : String(error)
}

// Plain-English hint for the most common simulation failures.
function simulationHint(message: string) {
  if (message.includes('Error(Auth, InvalidAction)')) {
    return 'A contract asked for an authorization it could not get. Check that the connected wallet is the right account for this action.'
  }
  if (message.includes('Error(WasmVm, InvalidAction)')) {
    return 'The contract rejected the call because one of its checks failed.'
  }
  return ''
}

function statusLabel(status: any) {
  const value = Array.isArray(status)
    ? status[0]
    : typeof status === 'object' && status !== null
      ? status.tag
      : status
  if (value === 0 || value === 'Funded') return 'Funded'
  if (value === 1 || value === 'Released') return 'Released'
  if (value === 2 || value === 'Refunded') return 'Refunded'
  return String(value ?? 'Unknown')
}

function statusClass(status: any) {
  const label = statusLabel(status)
  return ['Funded', 'Released', 'Refunded'].includes(label) ? label.toLowerCase() : 'unknown'
}

function shortAddress(value: unknown) {
  const text = String(value ?? '')
  return text.length > 14 ? `${text.slice(0, 6)}...${text.slice(-6)}` : text
}

function xlm(stroops: bigint) {
  return (Number(stroops) / STROOPS).toFixed(7)
}

function hexToBytes(hex: string) {
  const bytes = new Uint8Array(hex.match(/.{2}/g)!.map((byte) => parseInt(byte, 16)))
  const NodeBuffer = (globalThis as any).Buffer
  return NodeBuffer ? NodeBuffer.from(bytes) : bytes
}

function toStroops(value: string, label: string) {
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(`Enter a valid ${label}`)
  return BigInt(Math.round(amount * STROOPS))
}

function toOrderId(value: string) {
  if (value === '' || !/^\d+$/.test(value.trim())) throw new Error('Enter a valid order ID')
  return BigInt(value.trim())
}

function toOrderEntries(raw: any): OrderEntry[] {
  const entries: OrderEntry[] = []

  if (Array.isArray(raw)) {
    raw.forEach((item, index) => {
      if (item == null) return
      entries.push({ id: String(item.id ?? item.order_id ?? index), data: item })
    })
  } else if (raw instanceof Map) {
    raw.forEach((item, key) => {
      if (item == null) return
      entries.push({ id: String(item.id ?? item.order_id ?? key), data: item })
    })
  }

  return entries
}

function u64(value: bigint | number | string) {
  return nativeToScVal(BigInt(value), { type: 'u64' })
}

function addressArg(value: string) {
  return nativeToScVal(value, { type: 'address' })
}

// Read-only contract call straight through the RPC. No bindings, no wallet needed.
async function readContract(contractId: string, method: string, args: any[] = []) {
  const server = new rpc.Server(RPC_URL, { allowHttp: String(RPC_URL).startsWith('http://') })
  const source = new Account(Keypair.random().publicKey(), '0')
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(30)
    .build()

  const sim = await server.simulateTransaction(tx)
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${method} failed: ${sim.error}`)

  const retval = (sim as any).result?.retval
  return retval ? scValToNative(retval) : undefined
}

// XLM held by an address (the local token is native XLM).
async function tokenBalance(holder: string) {
  const value = await readContract(LOCAL_TOKEN_ID, 'balance', [addressArg(holder)])
  return BigInt(value ?? 0)
}

// Confirms the escrow and the splitter point at each other, so release cannot fail on authorization.
async function checkSplitterWiring() {
  let splitterId: unknown
  try {
    splitterId = await readContract(ESCROW_ID, 'get_splitter')
  } catch (error) {
    console.warn('[SikaTrail:release] could not read get_splitter, skipping wiring check', error)
    return
  }

  if (splitterId == null) {
    throw new Error('The escrow has no splitter configured. The admin must call set_splitter on the escrow contract.')
  }

  let storedEscrow: unknown
  try {
    storedEscrow = await readContract(String(splitterId), 'get_escrow')
  } catch (error) {
    console.warn('[SikaTrail:release] could not read get_escrow, skipping wiring check', error)
    return
  }

  if (storedEscrow != null && String(storedEscrow) !== ESCROW_ID) {
    throw new Error(
      `The splitter (${shortAddress(splitterId)}) was initialized with a different escrow (${shortAddress(storedEscrow)}) than this app uses (${shortAddress(ESCROW_ID)}). The admin must call set_escrow on the splitter.`,
    )
  }
}

function App() {
  const [tab, setTab] = useState<TabId>('fund')
  const [walletAddress, setWalletAddress] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [traceId, setTraceId] = useState('0')
  const [order, setOrder] = useState<any>(null)
  const [hash, setHash] = useState('')
  const [fileKey, setFileKey] = useState(0)
  const [orders, setOrders] = useState<OrderEntry[]>([])
  const [farmerLoans, setFarmerLoans] = useState<any[]>([])
  const [poolBalance, setPoolBalance] = useState<bigint | null>(null)
  const [fundForm, setFundForm] = useState({
    exporter: '',
    amount: '',
    qa: '',
    freight: '',
    deadline: '',
    description: '',
  })
  const [attestForm, setAttestForm] = useState({ orderId: '', role: 'qa' })
  const [loanForm, setLoanForm] = useState({ orderId: '', amount: '' })
  const [repayForm, setRepayForm] = useState({ orderId: '', amount: '' })
  const [depositForm, setDepositForm] = useState({ amount: '' })
  const [releaseForm, setReleaseForm] = useState({ orderId: '' })
  const [refundForm, setRefundForm] = useState({ orderId: '' })

  useEffect(() => {
    const config = { RPC_URL, NETWORK_PASSPHRASE, ESCROW_ID, ADVANCE_POOL_ID, LOCAL_TOKEN_ID }
    log('init', 'environment', config)

    const missing = Object.entries(config)
      .filter(([, value]) => !value)
      .map(([key]) => key)
    if (missing.length) {
      console.error(`[SikaTrail:init] Missing env values: ${missing.join(', ')}. Check your .env file.`)
    }

    const onWindowError = (event: ErrorEvent) => logError('window.error', event.error ?? event.message)
    const onRejection = (event: PromiseRejectionEvent) => logError('unhandledrejection', event.reason)
    window.addEventListener('error', onWindowError)
    window.addEventListener('unhandledrejection', onRejection)

    // Restore a previously connected wallet, if the kit remembers one.
    StellarWalletsKit.getAddress()
      .then((result: any) => {
        log('init', 'restored wallet', result)
        if (result?.address) setWalletAddress(result.address)
      })
      .catch(() => log('init', 'no wallet connected yet'))

    // Public data: no wallet needed.
    background('readAllOrders', readAllOrders(true))
    background('readFarmerLoans', readFarmerLoans())
    background('readPool', readPool())

    return () => {
      window.removeEventListener('error', onWindowError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function escrowClient(address = walletAddress) {
    return new EscrowClient({
      contractId: ESCROW_ID,
      networkPassphrase: NETWORK_PASSPHRASE,
      rpcUrl: RPC_URL,
      publicKey: address,
    })
  }

  function advanceClient(address = walletAddress) {
    return new AdvancePoolClient({
      contractId: ADVANCE_POOL_ID,
      networkPassphrase: NETWORK_PASSPHRASE,
      rpcUrl: RPC_URL,
      publicKey: address,
    })
  }

  async function runAction(scope: string, action: () => Promise<void>, lock = true) {
    if (lock && busyRef.current) {
      log(scope, 'click ignored: another action is still running')
      return
    }

    const started = performance.now()
    log(scope, 'clicked', { wallet: walletAddress || '(not connected)' })

    if (lock) {
      busyRef.current = true
      setBusy(true)
    }

    try {
      await action()
      log(scope, `finished in ${Math.round(performance.now() - started)}ms`)
    } catch (error) {
      logError(scope, error)
      setStatus(errorMessage(error))
    } finally {
      if (lock) {
        busyRef.current = false
        setBusy(false)
      }
    }
  }

  // Opens the kit's wallet picker. Clicking again while connected disconnects.
  async function connectWallet() {
    if (walletAddress) {
      try {
        await StellarWalletsKit.disconnect()
      } catch (error) {
        console.warn('[SikaTrail:connectWallet] disconnect failed', error)
      }
      setWalletAddress('')
      setStatus('Wallet disconnected')
      return
    }

    const { address } = await StellarWalletsKit.authModal()
    log('connectWallet', 'authModal result', { address })
    if (!address) throw new Error('Wallet access was not granted')

    // Best-effort network check. Not every wallet reports its network.
    try {
      const network: any = await StellarWalletsKit.getNetwork()
      log('connectWallet', 'wallet network', { network, expected: NETWORK_PASSPHRASE })
      if (network?.networkPassphrase && network.networkPassphrase !== NETWORK_PASSPHRASE) {
        throw new Error('Your wallet is on a different network. Switch it to Stellar Testnet.')
      }
    } catch (error) {
      if (errorMessage(error).includes('different network')) throw error
      console.warn('[SikaTrail:connectWallet] could not read wallet network', error)
    }

    setWalletAddress(address)
    setStatus(`Connected ${address.slice(0, 5)}...${address.slice(-5)}`)
  }

  // Signs with the connected wallet, submits through the RPC server and polls for the result.
  async function signAndSubmit(transaction: any): Promise<{ result: unknown; txHash: string }> {
    const scope = 'signAndSubmit'
    if (!walletAddress) throw new Error('Connect a wallet first')

    const simulation = transaction.simulation
    log(scope, 'simulation result', simulation)
    if (simulation && rpc.Api.isSimulationError(simulation)) {
      console.error(
        `[SikaTrail:${scope}] simulation diagnostic events`,
        decodeDiagnosticEvents((simulation as any).events),
      )
      const hint = simulationHint(simulation.error)
      throw new Error(`Simulation failed: ${simulation.error}${hint ? `. ${hint}` : ''}`)
    }

    const built = transaction.built
    if (!built) throw new Error('Transaction was not built. Simulation may have failed.')
    log(scope, 'built transaction XDR', built.toXDR())

    log(scope, 'asking wallet to sign')
    const { signedTxXdr } = await StellarWalletsKit.signTransaction(built.toXDR(), {
      networkPassphrase: NETWORK_PASSPHRASE,
      address: walletAddress,
    })
    log(scope, 'wallet returned signed XDR', signedTxXdr)

    if (typeof signedTxXdr !== 'string' || signedTxXdr.length === 0) {
      throw new Error('The wallet did not return a valid signed transaction XDR')
    }

    const server = new rpc.Server(RPC_URL, { allowHttp: String(RPC_URL).startsWith('http://') })
    const signedTx = TransactionBuilder.fromXDR(signedTxXdr, NETWORK_PASSPHRASE)

    log(scope, 'submitting to RPC', RPC_URL)
    const sent = await server.sendTransaction(signedTx)
    log(scope, 'sendTransaction response', sent)

    if (sent.status === 'ERROR') {
      const code = describeResultXdr(sent.errorResult)
      console.error(`[SikaTrail:${scope}] submission rejected`, {
        hash: sent.hash,
        code,
        errorResultXdr: (() => {
          try {
            return sent.errorResult?.toXDR('base64')
          } catch {
            return undefined
          }
        })(),
        diagnosticEvents: decodeDiagnosticEvents((sent as any).diagnosticEvents),
      })
      throw new Error(`Submission rejected${code ? ` (${code})` : ''}. Hash: ${sent.hash}`)
    }
    if (sent.status === 'TRY_AGAIN_LATER') {
      throw new Error('Network is busy. Try again in a few seconds.')
    }

    const txHash = sent.hash
    log(scope, `submitted, polling for result. Hash: ${txHash}`)

    for (let attempt = 0; attempt < 30; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000))
      const got: any = await server.getTransaction(txHash)
      log(scope, `poll ${attempt + 1}/30: ${got.status}`)

      if (got.status === 'SUCCESS') {
        log(scope, 'transaction succeeded', got)
        const value = got.returnValue
        const result = value ? scValToNative(value) : undefined
        log(scope, 'decoded return value', result)
        return { result, txHash }
      }

      if (got.status === 'FAILED') {
        const code = describeResultXdr(got.resultXdr)
        console.error(`[SikaTrail:${scope}] transaction FAILED on-chain`, {
          hash: txHash,
          code,
          diagnosticEvents: decodeDiagnosticEvents(got.diagnosticEventsXdr),
          fullResponse: got,
        })
        throw new Error(
          `Transaction failed on-chain${code ? ` (${code})` : ''}. Check the console for diagnostic events. Hash: ${txHash}`,
        )
      }
    }

    throw new Error(`Timed out waiting for confirmation. Check hash ${txHash} on Stellar Expert.`)
  }

  async function sendCall(scope: string, build: () => Promise<any>) {
    setStatus('Simulating transaction...')
    log(scope, 'building and simulating transaction')
    const transaction = await build()
    log(scope, 'simulation finished')
    setStatus('Waiting for wallet signature...')
    return signAndSubmit(transaction)
  }

  async function fundEscrow() {
    if (!walletAddress) throw new Error('Connect a wallet first')
    log('fundEscrow', 'form values', fundForm)

    const amount = Number(fundForm.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Enter a valid XLM amount')
    }

    if (
      !fundForm.exporter ||
      !fundForm.qa ||
      !fundForm.freight ||
      !fundForm.deadline ||
      !fundForm.description
    ) {
      throw new Error('Complete every escrow field')
    }

    if (fundForm.qa === fundForm.freight) {
      throw new Error('QA and freight attestors must be different addresses')
    }

    const deadline = Math.floor(new Date(fundForm.deadline).getTime() / 1000)
    if (!deadline || deadline <= Math.floor(Date.now() / 1000)) {
      throw new Error('Deadline must be in the future')
    }

    const args = {
      buyer: walletAddress,
      exporter: fundForm.exporter,
      token: LOCAL_TOKEN_ID,
      amount: BigInt(Math.round(amount * STROOPS)),
      qa: fundForm.qa,
      freight: fundForm.freight,
      deadline: BigInt(deadline),
      description: fundForm.description,
    }
    log('fundEscrow', 'contract arguments', args)

    const sent = await sendCall('fundEscrow', () => escrowClient().create_and_fund(args))

    const orderId = sent.result !== undefined ? String(sent.result) : 'unknown'
    setStatus(`Escrow funded. Order ID: ${orderId}. Transaction: ${sent.txHash}`)
    if (sent.result !== undefined) setTraceId(orderId)
    setFundForm({ exporter: '', amount: '', qa: '', freight: '', deadline: '', description: '' })
    background('readAllOrders', readAllOrders(true))
  }

  // Reads one order directly from the RPC (no wallet, no bindings).
  async function fetchOrder(id: string | bigint) {
    return readContract(ESCROW_ID, 'get_order', [u64(id)])
  }

  async function readOrder() {
    try {
      log('viewTrace', 'reading order', traceId)
      const data = await fetchOrder(traceId)
      log('viewTrace', 'get_order result', data)
      setOrder(data)
      setStatus(`Loaded order ${traceId}`)
    } catch (error) {
      setOrder(null)
      throw error
    }
  }

  async function readAllOrders(quiet = false) {
    if (!quiet) setStatus('Loading orders...')

    let list: OrderEntry[] = []

    try {
      const value = await readContract(ESCROW_ID, 'list_orders')
      log('readAllOrders', 'list_orders value', value)
      list = toOrderEntries(value)
    } catch (error) {
      console.warn('[SikaTrail:readAllOrders] list_orders failed, trying get_order_ids', error)
    }

    if (list.length === 0) {
      try {
        const ids: any[] = (await readContract(ESCROW_ID, 'get_order_ids')) ?? []
        log('readAllOrders', 'order ids', ids)
        for (const id of ids) {
          try {
            const data = await fetchOrder(id)
            if (data) list.push({ id: String(id), data })
          } catch (error) {
            console.warn(`[SikaTrail:readAllOrders] get_order ${String(id)} failed`, error)
          }
        }
      } catch (error) {
        logError('readAllOrders', error)
      }
    }

    log('readAllOrders', `showing ${list.length} order(s)`, list)
    setOrders(list)
    if (!quiet || list.length) {
      setStatus(list.length ? `Loaded ${list.length} order(s)` : 'No orders found')
    }
  }

  async function hashDocument(file: File | undefined) {
    if (!file) {
      log('hashDocument', 'no file selected')
      return
    }

    try {
      log('hashDocument', 'file selected', { name: file.name, type: file.type, size: file.size })
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
      const hex = Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('')
      log('hashDocument', 'SHA-256', hex)
      setHash(hex)
    } catch (error) {
      logError('hashDocument', error)
      setStatus(errorMessage(error))
    }
  }

  async function attest() {
    if (!walletAddress) throw new Error('Connect a wallet first')
    if (!hash || hash.length !== 64) throw new Error('Select a document to generate a 32-byte SHA-256 hash')

    const id = toOrderId(attestForm.orderId)
    const role = attestForm.role

    setStatus('Checking order...')
    const current = await fetchOrder(id)
    log('attest', 'order fetched', current)
    if (!current) throw new Error('Order not found')

    if (current.qa === current.freight) {
      throw new Error(
        'This order uses the same address for QA and freight, so freight can never be attested. Create a new order with different addresses.',
      )
    }

    const configuredSigner = role === 'qa' ? current.qa : current.freight
    const alreadyAttested = role === 'qa' ? Boolean(current.qa_hash) : Boolean(current.bol_hash)
    log('attest', 'pre-checks', {
      orderStatus: statusLabel(current.status),
      role,
      configuredSigner,
      connectedWallet: walletAddress,
      alreadyAttested,
      hash,
    })

    if (statusLabel(current.status) !== 'Funded') {
      throw new Error(`This order is ${statusLabel(current.status).toLowerCase()} and cannot be attested`)
    }

    if (alreadyAttested) {
      throw new Error(`The ${role === 'qa' ? 'QA' : 'freight'} document is already attested`)
    }

    if (configuredSigner !== walletAddress) {
      throw new Error('Connected wallet is not the configured attestor')
    }

    const sent = await sendCall('attest', () =>
      escrowClient().attest({
        id,
        signer: walletAddress,
        doc_hash: hexToBytes(hash),
      }),
    )

    setStatus(`Attestation submitted. Transaction: ${sent.txHash}`)
    setAttestForm({ orderId: '', role: 'qa' })
    setHash('')
    setFileKey((value) => value + 1)
    background('readAllOrders', readAllOrders(true))
    if (String(id) === traceId) background('viewTrace', readOrder())
  }

  // Releases the full escrow to the exporter (the farmer) once both documents are attested.
  // Only the buyer can sign this.
  async function releaseOrder() {
    if (!walletAddress) throw new Error('Connect a wallet first')
    log('release', 'form values', releaseForm)

    const id = toOrderId(releaseForm.orderId)

    setStatus('Checking order...')
    const current = await fetchOrder(id)
    log('release', 'order fetched', current)
    if (!current) throw new Error('Order not found')

    if (statusLabel(current.status) !== 'Funded') {
      throw new Error(`This order is ${statusLabel(current.status).toLowerCase()} and cannot be released`)
    }
    if (!current.qa_hash) throw new Error('QA attestation is still missing')
    if (!current.bol_hash) throw new Error('Freight attestation is still missing')

    if (String(current.buyer) !== walletAddress) {
      throw new Error(
        `Only the buyer (${shortAddress(current.buyer)}) can release this order. Switch your wallet to the buyer account.`,
      )
    }

    setStatus('Checking contract configuration...')
    await checkSplitterWiring()

    const args = {
      id,
      price_per_kg: RELEASE_PRICE_PER_KG,
      farmer_pct: RELEASE_FARMER_PCT,
      aggregator_fee: RELEASE_AGGREGATOR_FEE,
    }
    log('release', 'contract arguments', args)

    const sent = await sendCall('release', () => (escrowClient() as any).release(args))

    const paid = (Number(current.amount) / STROOPS).toFixed(7)
    setStatus(`Released ${paid} XLM to ${String(current.exporter)}. Transaction: ${sent.txHash}`)
    setReleaseForm({ orderId: '' })
    background('readAllOrders', readAllOrders(true))
    background('readFarmerLoans', readFarmerLoans())
    if (String(id) === traceId) background('viewTrace', readOrder())
  }

  // Returns the funds to the buyer after the deadline has passed.
  async function refundOrder() {
    if (!walletAddress) throw new Error('Connect a wallet first')
    log('refund', 'form values', refundForm)

    const id = toOrderId(refundForm.orderId)

    setStatus('Checking order...')
    const current = await fetchOrder(id)
    log('refund', 'order fetched', current)
    if (!current) throw new Error('Order not found')

    if (statusLabel(current.status) !== 'Funded') {
      throw new Error(`This order is ${statusLabel(current.status).toLowerCase()} and cannot be refunded`)
    }

    const deadlineMs = Number(current.deadline) * 1000
    if (Date.now() <= deadlineMs) {
      throw new Error(`Deadline not reached yet. Refund opens after ${new Date(deadlineMs).toLocaleString()}`)
    }

    const sent = await sendCall('refund', () => (escrowClient() as any).refund({ id }))

    setStatus(`Order ${String(id)} refunded to the buyer. Transaction: ${sent.txHash}`)
    setRefundForm({ orderId: '' })
    background('readAllOrders', readAllOrders(true))
    if (String(id) === traceId) background('viewTrace', readOrder())
  }

  async function readPool() {
    try {
      const value = await readContract(ADVANCE_POOL_ID, 'pool_balance')
      setPoolBalance(BigInt(value ?? 0))
    } catch (error) {
      console.warn('[SikaTrail:readPool] could not read pool balance', error)
      setPoolBalance(null)
    }
  }

  // Loans are stored per order, so this walks every order ID (plus the one just used).
  async function readFarmerLoans(extraOrderId?: bigint) {
    const ids = new Set<string>()
    if (extraOrderId !== undefined) ids.add(String(extraOrderId))

    try {
      const orderIds: any[] = (await readContract(ESCROW_ID, 'get_order_ids')) ?? []
      orderIds.forEach((id) => ids.add(String(id)))
    } catch (error) {
      console.warn('[SikaTrail:readFarmerLoans] could not read order ids', error)
    }
    if (ids.size === 0) ids.add('0')

    const all: any[] = []
    for (const id of ids) {
      try {
        const value = await readContract(ADVANCE_POOL_ID, 'list_farmer_loans', [u64(id)])
        if (Array.isArray(value)) all.push(...value)
      } catch (error) {
        console.warn(`[SikaTrail:readFarmerLoans] order ${id} failed`, error)
      }
    }

    log('readFarmerLoans', `found ${all.length} loan(s)`, all)
    setFarmerLoans(all)
  }

  async function depositToPool() {
    if (!walletAddress) throw new Error('Connect a wallet first')
    log('deposit', 'form values', depositForm)

    const amount = toStroops(depositForm.amount, 'deposit amount')

    const walletBalance = await tokenBalance(walletAddress)
    if (walletBalance < amount) {
      throw new Error(`Your wallet holds ${xlm(walletBalance)} XLM, which is less than the deposit.`)
    }

    const sent = await sendCall('deposit', () =>
      (advanceClient() as any).deposit({ lp: walletAddress, amount }),
    )

    setStatus(`Deposited ${xlm(amount)} XLM into the pool. Transaction: ${sent.txHash}`)
    setDepositForm({ amount: '' })
    background('readPool', readPool())
  }

  async function requestFarmerLoan() {
    if (!walletAddress) throw new Error('Connect a wallet first')
    log('requestLoan', 'form values', loanForm)

    const orderId = toOrderId(loanForm.orderId)
    const amount = toStroops(loanForm.amount, 'loan amount')

    setStatus('Checking the pool and your existing loans...')
    const available = BigInt((await readContract(ADVANCE_POOL_ID, 'pool_balance')) ?? 0)
    log('requestLoan', 'pool liquidity (stroops)', available)
    if (available < amount) {
      throw new Error(
        `The pool holds ${xlm(available)} XLM, which is less than the ${xlm(amount)} XLM you asked for. Add liquidity in the "Fund the pool" panel first.`,
      )
    }

    const existing = await readContract(ADVANCE_POOL_ID, 'get_farmer_loan', [
      u64(orderId),
      addressArg(walletAddress),
    ])
    if (existing && BigInt(existing.balance) > 0n) {
      throw new Error(
        `This wallet already owes ${xlm(BigInt(existing.balance))} XLM on order ${String(orderId)}. Repay it first.`,
      )
    }

    const sent = await sendCall('requestLoan', () =>
      (advanceClient() as any).request_farmer_loan({
        order_id: orderId,
        farmer: walletAddress,
        amount,
      }),
    )

    const owed =
      typeof sent.result === 'bigint' ? ` You owe ${xlm(sent.result)} XLM (includes the 5% fee).` : ''
    setStatus(`Farmer loan received.${owed} Transaction: ${sent.txHash}`)
    setLoanForm({ orderId: '', amount: '' })
    background('readFarmerLoans', readFarmerLoans(orderId))
    background('readPool', readPool())
  }

  async function repayFarmerLoan() {
    if (!walletAddress) throw new Error('Connect a wallet first')
    log('repayLoan', 'form values', repayForm)

    const orderId = toOrderId(repayForm.orderId)
    const typed = repayForm.amount.trim() === '' ? null : toStroops(repayForm.amount, 'repayment amount')

    setStatus('Checking loan balance...')
    const loan = await readContract(ADVANCE_POOL_ID, 'get_farmer_loan', [
      u64(orderId),
      addressArg(walletAddress),
    ])
    log('repayLoan', 'loan fetched', loan)

    if (!loan) throw new Error('No farmer loan found for this wallet on that order')

    const outstanding = BigInt(loan.balance)
    if (outstanding <= 0n) throw new Error('This farmer loan is already repaid')

    if (typed !== null && typed !== outstanding) {
      throw new Error(
        `The full balance is ${xlm(outstanding)} XLM (principal plus the 5% fee). Leave the amount empty to repay it.`,
      )
    }

    const walletBalance = await tokenBalance(walletAddress)
    if (walletBalance < outstanding) {
      throw new Error(
        `Your wallet holds ${xlm(walletBalance)} XLM but the repayment is ${xlm(outstanding)} XLM.`,
      )
    }

    const sent = await sendCall('repayLoan', () =>
      (advanceClient() as any).repay_farmer_loan({
        order_id: orderId,
        farmer: walletAddress,
        amount: outstanding,
      }),
    )

    setStatus(`Loan repaid (${xlm(outstanding)} XLM). Transaction: ${sent.txHash}`)
    setRepayForm({ orderId: '', amount: '' })
    background('readFarmerLoans', readFarmerLoans(orderId))
    background('readPool', readPool())
  }

  function submit(event: FormEvent<HTMLFormElement>, scope: string, action: () => Promise<void>, lock = true) {
    event.preventDefault()
    void runAction(scope, action, lock)
  }

  function goTo(next: TabId) {
    setTab(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">STELLAR TESTNET</p>
          <h1>SikaTrail</h1>
        </div>
        <div className="header-actions">
          <span className="status">Contracts configured</span>
          <button
            id="wallet-button"
            type="button"
            title={walletAddress ? 'Click to disconnect' : 'Connect a Stellar wallet'}
            onClick={() => void runAction('connectWallet', connectWallet, false)}
          >
            {walletAddress
              ? `${walletAddress.slice(0, 5)}...${walletAddress.slice(-5)}`
              : 'Connect Wallet'}
          </button>
        </div>
      </header>

      <section className="hero">
        <div>
          <p className="eyebrow">EXPORT ESCROW</p>
          <h2>Move Ghanaian harvests with a verifiable payout trail.</h2>
          <p>Fund an order, attest documents, and release the local XLM asset only after verification.</p>
        </div>
        <div className="metrics">
          <article><strong>50%</strong><span>maximum advance</span></article>
          <article><strong>XLM</strong><span>local settlement asset</span></article>
          <article><strong>7</strong><span>token decimals</span></article>
        </div>
      </section>

      <nav className="tabs" role="tablist" aria-label="Sections">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`tab${tab === item.id ? ' active' : ''}`}
            onClick={() => goTo(item.id)}
          >
            {item.label}
            {item.id === 'orders' && orders.length > 0 && <span className="count">{orders.length}</span>}
          </button>
        ))}
      </nav>

      {tab === 'fund' && (
        <section className="panel">
          <div className="panel-heading">
            <div><p className="step">01</p><h3>Fund an order</h3></div>
            <span>Buyer wallet</span>
          </div>
          <form className="fund-order" onSubmit={(event) => submit(event, 'fundEscrow', fundEscrow)}>
            <label>
              Exporter address
              <input
                value={fundForm.exporter}
                onChange={(event) => setFundForm((value) => ({ ...value, exporter: event.target.value }))}
                placeholder="G... or C..."
              />
            </label>
            <label>
              XLM amount
              <input
                value={fundForm.amount}
                onChange={(event) => setFundForm((value) => ({ ...value, amount: event.target.value }))}
                type="number"
                inputMode="decimal"
                min="0.0000001"
                step="0.0000001"
              />
            </label>
            <label>
              QA attestor
              <input
                value={fundForm.qa}
                onChange={(event) => setFundForm((value) => ({ ...value, qa: event.target.value }))}
                placeholder="G..."
              />
            </label>
            <label>
              Freight attestor
              <input
                value={fundForm.freight}
                onChange={(event) => setFundForm((value) => ({ ...value, freight: event.target.value }))}
                placeholder="G..."
              />
            </label>
            <label>
              Deadline
              <input
                value={fundForm.deadline}
                onChange={(event) => setFundForm((value) => ({ ...value, deadline: event.target.value }))}
                type="datetime-local"
              />
            </label>
            <label>
              Description
              <input
                value={fundForm.description}
                onChange={(event) => setFundForm((value) => ({ ...value, description: event.target.value }))}
                placeholder="Describe the harvest export"
              />
            </label>
            <button type="submit" disabled={busy}>{busy ? 'Working...' : 'Fund Escrow'}</button>
          </form>
        </section>
      )}

      {tab === 'attest' && (
        <section className="panel">
          <div className="panel-heading">
            <div><p className="step">02</p><h3>Attest a document</h3></div>
            <span>QA / Freight</span>
          </div>
          <form id="attest-form" onSubmit={(event) => submit(event, 'attest', attest)}>
            <label>
              Order ID
              <input
                value={attestForm.orderId}
                onChange={(event) => setAttestForm((value) => ({ ...value, orderId: event.target.value }))}
                required
                type="number"
                inputMode="numeric"
                min="0"
              />
            </label>
            <label>
              Role
              <select
                value={attestForm.role}
                onChange={(event) => setAttestForm((value) => ({ ...value, role: event.target.value }))}
              >
                <option value="qa">QA certificate</option>
                <option value="freight">Freight bill of lading</option>
              </select>
            </label>
            <label>
              Document
              <input
                key={fileKey}
                type="file"
                accept="application/pdf,image/*"
                onChange={(event) => void hashDocument(event.target.files?.[0])}
              />
            </label>
            <div className="hash">
              {hash ? `SHA-256: ${hash}` : 'Select a PDF or image to calculate its SHA-256 hash.'}
            </div>
            <button type="submit" disabled={busy}>{busy ? 'Working...' : 'Sign Attestation'}</button>
          </form>
        </section>
      )}

      {tab === 'trace' && (
        <section className="panel">
          <div className="panel-heading">
            <div><p className="step">03</p><h3>Public lot trace</h3></div>
            <span>Read only</span>
          </div>
          <form onSubmit={(event) => submit(event, 'viewTrace', readOrder, false)}>
            <label>
              Lot / order ID
              <input
                value={traceId}
                onChange={(event) => setTraceId(event.target.value)}
                type="number"
                inputMode="numeric"
                min="0"
              />
            </label>
            <button type="submit">View trace</button>
          </form>
          {order ? (
            <div className="timeline" style={{ marginTop: 16 }}>
              <p><strong>Status:</strong> {statusLabel(order.status)}</p>
              <p><strong>Buyer:</strong> {order.buyer}</p>
              <p><strong>Exporter:</strong> {order.exporter}</p>
              <p><strong>QA:</strong> {order.qa_hash ? 'Attested' : 'Waiting'}</p>
              <p><strong>Freight:</strong> {order.bol_hash ? 'Attested' : 'Waiting'}</p>
              <p><strong>Lot / Order ID:</strong> {String(order.id ?? traceId)}</p>
            </div>
          ) : (
            <div className="empty" style={{ marginTop: 16 }}>Enter an order ID and press View trace.</div>
          )}
        </section>
      )}

      {tab === 'orders' && (
        <section className="panel">
          <div className="panel-heading">
            <div><p className="step">04</p><h3>All orders</h3></div>
            <span>Public list</span>
          </div>
          <div className="toolbar">
            <button
              type="button"
              className="secondary"
              onClick={() => void runAction('refreshOrders', () => readAllOrders(), false)}
            >
              Refresh orders
            </button>
          </div>
          {orders.length === 0 ? (
            <div className="empty">No orders found yet. Press Refresh orders to try again.</div>
          ) : (
            <div className="cards">
              {orders.map(({ id, data }) => (
                <article className="card" key={id}>
                  <div className="card-head">
                    <strong>Order #{id}</strong>
                    <span className={`badge ${statusClass(data?.status)}`}>{statusLabel(data?.status)}</span>
                  </div>
                  <p><b>{String(data?.description ?? 'No description')}</b></p>
                  <p>
                    Amount:{' '}
                    <b>{data?.amount != null ? (Number(data.amount) / STROOPS).toFixed(7) : '0.0000000'} XLM</b>
                  </p>
                  <p>
                    Deadline:{' '}
                    <b>{data?.deadline ? new Date(Number(data.deadline) * 1000).toLocaleString() : 'Unknown'}</b>
                  </p>
                  <p>Exporter: <b>{shortAddress(data?.exporter)}</b></p>
                  <p>
                    <span className={`pill${data?.qa_hash ? '' : ' waiting'}`}>
                      QA {data?.qa_hash ? 'attested' : 'waiting'}
                    </span>{' '}
                    <span className={`pill${data?.bol_hash ? '' : ' waiting'}`}>
                      Freight {data?.bol_hash ? 'attested' : 'waiting'}
                    </span>
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'loans' && (
        <>
          <section className="panel">
            <div className="panel-heading">
              <div><p className="step">05</p><h3>Fund the pool</h3></div>
              <span>Liquidity</span>
            </div>
            <div className="hash" style={{ marginBottom: 14 }}>
              Pool liquidity available for loans:{' '}
              <strong>{poolBalance === null ? 'unavailable' : `${xlm(poolBalance)} XLM`}</strong>
            </div>
            <form onSubmit={(event) => submit(event, 'deposit', depositToPool)}>
              <label>
                Deposit amount (XLM)
                <input
                  value={depositForm.amount}
                  onChange={(event) => setDepositForm({ amount: event.target.value })}
                  required
                  type="number"
                  inputMode="decimal"
                  min="0.0000001"
                  step="0.0000001"
                />
              </label>
              <button type="submit" disabled={busy}>{busy ? 'Working...' : 'Deposit'}</button>
            </form>
          </section>

          <div className="panel-grid" style={{ marginTop: 18 }}>
            <section className="panel">
              <div className="panel-heading">
                <div><p className="step">05</p><h3>Request a loan</h3></div>
                <span>Advance pool</span>
              </div>
              <form onSubmit={(event) => submit(event, 'requestLoan', requestFarmerLoan)}>
                <label>
                  Loan amount
                  <input
                    value={loanForm.amount}
                    onChange={(event) => setLoanForm((value) => ({ ...value, amount: event.target.value }))}
                    required
                    type="number"
                    inputMode="decimal"
                    min="0.0000001"
                    step="0.0000001"
                  />
                </label>
                <label>
                  Order ID
                  <input
                    value={loanForm.orderId}
                    onChange={(event) => setLoanForm((value) => ({ ...value, orderId: event.target.value }))}
                    required
                    type="number"
                    inputMode="numeric"
                    min="0"
                  />
                </label>
                <button type="submit" disabled={busy}>{busy ? 'Working...' : 'Request Loan'}</button>
              </form>
            </section>

            <section className="panel">
              <div className="panel-heading">
                <div><p className="step">05</p><h3>Repay a loan</h3></div>
                <span>Full balance</span>
              </div>
              <form onSubmit={(event) => submit(event, 'repayLoan', repayFarmerLoan)}>
                <label>
                  Repayment amount (optional)
                  <input
                    value={repayForm.amount}
                    onChange={(event) => setRepayForm((value) => ({ ...value, amount: event.target.value }))}
                    type="number"
                    inputMode="decimal"
                    min="0.0000001"
                    step="0.0000001"
                    placeholder="Leave empty to repay the full balance"
                  />
                </label>
                <label>
                  Order ID
                  <input
                    value={repayForm.orderId}
                    onChange={(event) => setRepayForm((value) => ({ ...value, orderId: event.target.value }))}
                    required
                    type="number"
                    inputMode="numeric"
                    min="0"
                  />
                </label>
                <button type="submit" disabled={busy}>{busy ? 'Working...' : 'Repay Loan'}</button>
              </form>
            </section>
          </div>

          <section className="panel" style={{ marginTop: 18 }}>
            <div className="panel-heading">
              <div><h3>Farmer loans</h3></div>
              <span>{farmerLoans.length} loan(s)</span>
            </div>
            <div className="toolbar">
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  void runAction(
                    'refreshFarmerLoans',
                    async () => {
                      await readFarmerLoans()
                      await readPool()
                    },
                    false,
                  )
                }
              >
                Refresh loans and pool
              </button>
            </div>
            {farmerLoans.length === 0 ? (
              <div className="empty">No farmer loans yet.</div>
            ) : (
              <div className="cards">
                {farmerLoans.map((loan, index) => (
                  <article className="card" key={index}>
                    <div className="card-head">
                      <strong>Order #{String(loan.order_id)}</strong>
                      <span className={`badge ${Number(loan.balance) > 0 ? 'funded' : 'released'}`}>
                        {Number(loan.balance) > 0 ? 'Outstanding' : 'Repaid'}
                      </span>
                    </div>
                    <p>Farmer: <b>{shortAddress(loan.farmer)}</b></p>
                    <p>Principal: <b>{(Number(loan.principal) / STROOPS).toFixed(7)} XLM</b></p>
                    <p>Balance: <b>{(Number(loan.balance) / STROOPS).toFixed(7)} XLM</b></p>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {tab === 'payout' && (
        <div className="panel-grid">
          <section className="panel">
            <div className="panel-heading">
              <div><p className="step">06</p><h3>Release funds</h3></div>
              <span>Buyer only</span>
            </div>
            <form onSubmit={(event) => submit(event, 'release', releaseOrder)}>
              <label>
                Order ID
                <input
                  value={releaseForm.orderId}
                  onChange={(event) => setReleaseForm({ orderId: event.target.value })}
                  required
                  type="number"
                  inputMode="numeric"
                  min="0"
                />
              </label>
              <div className="hash">
                Sends the full escrow to the exporter address on this order (the farmer). Needs both attestations,
                and must be signed by the buyer wallet.
              </div>
              <button type="submit" disabled={busy}>{busy ? 'Working...' : 'Release Funds'}</button>
            </form>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div><p className="step">07</p><h3>Refund an order</h3></div>
              <span>After the deadline</span>
            </div>
            <form onSubmit={(event) => submit(event, 'refund', refundOrder)}>
              <label>
                Order ID
                <input
                  value={refundForm.orderId}
                  onChange={(event) => setRefundForm({ orderId: event.target.value })}
                  required
                  type="number"
                  inputMode="numeric"
                  min="0"
                />
              </label>
              <div className="hash">
                Returns the full escrow to the buyer. Only works for funded orders whose deadline has passed.
              </div>
              <button type="submit" disabled={busy}>{busy ? 'Working...' : 'Refund Buyer'}</button>
            </form>
          </section>
        </div>
      )}

      {status && (
        <p className="note" role="status" title="Tap to dismiss" onClick={() => setStatus('')}>
          {status}
        </p>
      )}

      <footer>
        <span>OrderEscrow: {ESCROW_ID}</span>
        <span>Local asset: {LOCAL_TOKEN_ID}</span>
      </footer>
    </main>
  )
}

export default App