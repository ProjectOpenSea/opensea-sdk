/**
 * Builds viem clients on top of an ethers v6 Signer or JsonRpcProvider, so the ethers entry point
 * can hand seaport-js (which takes viem clients) what the caller passed in, with no change for the
 * caller.
 *
 * The clients share one EIP-1193 transport:
 *
 * - Reads go to the ethers provider's `send` when it has one (JsonRpcProvider, BrowserProvider).
 *   A provider without `send` answers the read methods seaport-js uses through the ethers Provider
 *   API, and anything else throws.
 * - With a Signer, `eth_sendTransaction` goes to `signer.sendTransaction`, `eth_signTypedData_v4`
 *   to `signer.signTypedData`, and `eth_accounts` / `eth_requestAccounts` answer with the
 *   signer's address. A request for another account is refused: `from` stays on the
 *   transaction so ethers rejects a mismatch, and `eth_signTypedData_v4` for another address
 *   answers 4100. Signing and wallet methods not listed here answer -32601.
 * - With a JsonRpcProvider and no Signer, every method goes to `send`, so the node signs, as
 *   `provider.getSigner(address)` did in seaport-js 5.
 *
 * This module imports no ethers runtime code. It is reached only from the ethers entry point.
 */
import {
  type Address,
  createPublicClient,
  createWalletClient,
  custom,
  type EIP1193RequestFn,
  getAddress,
  type Hex,
  isAddress,
  isHex,
  numberToHex,
  type PublicClient,
  pad,
  type WalletClient,
} from "viem"
import type { EthersSignerOrProvider } from "./ethers-types"

type RpcRequest = { method: string; params?: unknown }
type RequestFn = (args: RpcRequest) => Promise<unknown>

/** The JSON-RPC surface the shared transport needs from an ethers provider with `send`. */
interface SendCapable {
  send(method: string, params: unknown[]): Promise<unknown>
}

/** What a provider without `send` must offer for the read methods seaport-js uses. */
interface ReadProvider {
  getNetwork(): Promise<{ readonly chainId: bigint }>
  call(tx: Record<string, unknown>): Promise<string>
  estimateGas(tx: Record<string, unknown>): Promise<bigint>
  getBalance(address: string, blockTag?: string | number): Promise<bigint>
  getBlockNumber(): Promise<number>
  getBlock?(blockTag: string | number): Promise<EthersBlock | null>
  getTransactionReceipt?(hash: string): Promise<EthersReceipt | null>
  getTransaction?(hash: string): Promise<EthersTransaction | null>
}

interface SignerLike {
  readonly provider: unknown
  readonly address?: string
  getAddress(): Promise<string>
  sendTransaction(
    tx: Record<string, unknown>,
  ): Promise<{ readonly hash: string }>
  signTypedData(
    domain: Record<string, unknown>,
    types: Record<string, Array<{ name: string; type: string }>>,
    value: Record<string, unknown>,
  ): Promise<string>
}

interface EthersBlock {
  hash: string | null
  parentHash: string
  number: number
  timestamp: number
  nonce: string
  difficulty: bigint
  gasLimit: bigint
  gasUsed: bigint
  miner: string
  extraData: string
  baseFeePerGas: bigint | null
  transactions: readonly string[]
}

interface EthersLog {
  address: string
  topics: readonly string[]
  data: string
  blockNumber: number
  blockHash: string
  transactionHash: string
  transactionIndex: number
  index: number
  removed: boolean
}

interface EthersReceipt {
  to: string | null
  from: string
  contractAddress: string | null
  hash: string
  index: number
  blockHash: string
  blockNumber: number
  logsBloom: string
  logs: readonly EthersLog[]
  gasUsed: bigint
  cumulativeGasUsed: bigint
  gasPrice: bigint
  type: number
  status: number | null
}

interface EthersTransaction {
  hash: string
  blockNumber: number | null
  blockHash: string | null
  index: number
  type: number
  to: string | null
  from: string
  nonce: number
  gasLimit: bigint
  gasPrice: bigint
  maxPriorityFeePerGas: bigint | null
  maxFeePerGas: bigint | null
  data: string
  value: bigint
  chainId: bigint
  signature?: { r: string; s: string; v: number; yParity: number }
}

/** The viem clients seaport-js takes, built over an ethers Signer or JsonRpcProvider. */
export interface EthersViemClients {
  publicClient: PublicClient
  walletClient: WalletClient
}

/**
 * Methods a provider without `send` can answer. Kept to what seaport-js and viem's receipt
 * polling ask for; anything else throws instead of guessing.
 */
export const READ_METHODS_WITHOUT_SEND = [
  "eth_chainId",
  "eth_call",
  "eth_getBalance",
  "eth_estimateGas",
  "eth_blockNumber",
  "eth_getBlockByNumber",
  "eth_getTransactionReceipt",
  "eth_getTransactionByHash",
] as const

const isSigner = (value: unknown): value is SignerLike =>
  typeof value === "object" &&
  value !== null &&
  "signTransaction" in value &&
  typeof (value as unknown as SignerLike).sendTransaction === "function"

const hasSend = (value: unknown): value is SendCapable =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as SendCapable).send === "function"

const asParams = (params: unknown): unknown[] =>
  Array.isArray(params) ? params : params === undefined ? [] : [params]

const hex = (value: bigint | number | null | undefined) =>
  value === null || value === undefined ? null : numberToHex(value)

const toBigInt = (value: unknown): bigint | undefined =>
  value === undefined || value === null ? undefined : BigInt(value as string)

/**
 * Rethrows an ethers error in the EIP-1193 shape viem reads: a numeric `code` and the revert
 * `data`, so viem decodes Seaport's custom errors and recognises a rejected request.
 */
const toRpcError = (error: unknown): Error => {
  if (typeof error !== "object" || error === null) {
    return new Error(String(error))
  }
  const ethersError = error as {
    code?: unknown
    message?: string
    shortMessage?: string
    data?: unknown
    info?: { error?: { code?: unknown; message?: string; data?: unknown } }
  }
  const rpc = ethersError.info?.error
  let code: number | undefined
  if (typeof rpc?.code === "number") {
    code = rpc.code
  } else if (typeof ethersError.code === "number") {
    code = ethersError.code
  } else if (ethersError.code === "ACTION_REJECTED") {
    code = 4001
  } else if (ethersError.code === "CALL_EXCEPTION") {
    code = 3
  }
  // ethers puts the revert data it decoded on the error itself; prefer it when it is hex, and
  // fall back to the node's own error data.
  const data =
    typeof ethersError.data === "string" && isHex(ethersError.data)
      ? ethersError.data
      : (rpc?.data ?? ethersError.data)
  const message =
    rpc?.message ??
    ethersError.shortMessage ??
    ethersError.message ??
    String(error)
  return Object.assign(new Error(message, { cause: error }), {
    ...(code !== undefined ? { code } : {}),
    ...(data !== undefined ? { data } : {}),
  })
}

/** An RPC transaction object as viem sends it, read into an ethers TransactionRequest. */
const toEthersTransaction = (rpcTx: Record<string, unknown>) => {
  const tx: Record<string, unknown> = {}
  if (rpcTx.to !== undefined) tx.to = rpcTx.to
  if (rpcTx.from !== undefined) tx.from = rpcTx.from
  if (rpcTx.data !== undefined) tx.data = rpcTx.data
  else if (rpcTx.input !== undefined) tx.data = rpcTx.input
  const bigints: Array<[string, string]> = [
    ["value", "value"],
    ["gas", "gasLimit"],
    ["gasPrice", "gasPrice"],
    ["maxFeePerGas", "maxFeePerGas"],
    ["maxPriorityFeePerGas", "maxPriorityFeePerGas"],
  ]
  for (const [from, to] of bigints) {
    const value = toBigInt(rpcTx[from])
    if (value !== undefined) tx[to] = value
  }
  if (rpcTx.nonce !== undefined) tx.nonce = Number(rpcTx.nonce)
  if (rpcTx.accessList !== undefined) tx.accessList = rpcTx.accessList
  if (Array.isArray(rpcTx.authorizationList)) {
    tx.authorizationList = rpcTx.authorizationList.map(toEthersAuthorization)
  }
  return tx
}

/**
 * An EIP-7702 authorization as viem's RPC format carries it (hex chainId and nonce, flat r, s and
 * yParity or v) in the shape ethers v6 takes: bigints and a nested signature.
 */
const toEthersAuthorization = (rpc: Record<string, unknown>) => {
  const yParity =
    rpc.yParity !== undefined && rpc.yParity !== null
      ? Number(rpc.yParity)
      : Number(rpc.v) >= 27
        ? Number(rpc.v) - 27
        : Number(rpc.v)
  return {
    address: rpc.address,
    chainId: BigInt(rpc.chainId as string),
    nonce: BigInt(rpc.nonce as string),
    signature: {
      r: pad(rpc.r as Hex, { size: 32 }),
      s: pad(rpc.s as Hex, { size: 32 }),
      yParity,
    },
  }
}

const formatBlock = (block: EthersBlock | null) =>
  block && {
    hash: block.hash,
    parentHash: block.parentHash,
    number: hex(block.number),
    timestamp: hex(block.timestamp),
    nonce: block.nonce,
    difficulty: hex(block.difficulty),
    gasLimit: hex(block.gasLimit),
    gasUsed: hex(block.gasUsed),
    miner: block.miner,
    extraData: block.extraData,
    baseFeePerGas: hex(block.baseFeePerGas),
    transactions: [...block.transactions],
    uncles: [],
  }

const formatReceipt = (receipt: EthersReceipt | null) =>
  receipt && {
    transactionHash: receipt.hash,
    transactionIndex: hex(receipt.index),
    blockHash: receipt.blockHash,
    blockNumber: hex(receipt.blockNumber),
    from: receipt.from,
    to: receipt.to,
    contractAddress: receipt.contractAddress,
    cumulativeGasUsed: hex(receipt.cumulativeGasUsed),
    gasUsed: hex(receipt.gasUsed),
    effectiveGasPrice: hex(receipt.gasPrice),
    logsBloom: receipt.logsBloom,
    type: hex(receipt.type),
    status: hex(receipt.status),
    logs: receipt.logs.map(log => ({
      address: log.address,
      topics: [...log.topics],
      data: log.data,
      blockNumber: hex(log.blockNumber),
      blockHash: log.blockHash,
      transactionHash: log.transactionHash,
      transactionIndex: hex(log.transactionIndex),
      logIndex: hex(log.index),
      removed: log.removed,
    })),
  }

const formatTransaction = (tx: EthersTransaction | null) =>
  tx && {
    hash: tx.hash,
    blockHash: tx.blockHash,
    blockNumber: hex(tx.blockNumber),
    transactionIndex: tx.blockNumber === null ? null : hex(tx.index),
    type: hex(tx.type),
    from: tx.from,
    to: tx.to,
    nonce: hex(tx.nonce),
    gas: hex(tx.gasLimit),
    gasPrice: hex(tx.gasPrice),
    maxFeePerGas: hex(tx.maxFeePerGas),
    maxPriorityFeePerGas: hex(tx.maxPriorityFeePerGas),
    input: tx.data,
    value: hex(tx.value),
    chainId: hex(tx.chainId),
    ...(tx.signature
      ? {
          r: tx.signature.r,
          s: tx.signature.s,
          v: hex(tx.signature.v),
          yParity: hex(tx.signature.yParity),
        }
      : {}),
  }

/** A block tag as viem sends it, read into what the ethers Provider API takes. */
const toBlockTag = (tag: unknown): string | number | undefined => {
  if (typeof tag !== "string") return undefined
  return tag.startsWith("0x") ? Number(tag) : tag
}

/** Answers the read methods seaport-js uses through the ethers Provider API. */
const createReadRequest = (provider: ReadProvider): RequestFn => {
  return async ({ method, params }) => {
    const args = asParams(params)
    switch (method) {
      case "eth_chainId":
        return hex((await provider.getNetwork()).chainId)
      case "eth_blockNumber":
        return hex(await provider.getBlockNumber())
      case "eth_call": {
        const tx = toEthersTransaction(args[0] as Record<string, unknown>)
        const blockTag = toBlockTag(args[1])
        return provider.call(blockTag === undefined ? tx : { ...tx, blockTag })
      }
      case "eth_estimateGas":
        return hex(
          await provider.estimateGas(
            toEthersTransaction(args[0] as Record<string, unknown>),
          ),
        )
      case "eth_getBalance":
        // A number for a 0x block number, a tag ("latest") as is: ethers
        // rejects a decimal string such as "16".
        return hex(
          await provider.getBalance(args[0] as string, toBlockTag(args[1])),
        )
      case "eth_getBlockByNumber":
        if (!provider.getBlock) break
        return formatBlock(
          await provider.getBlock(toBlockTag(args[0]) ?? "latest"),
        )
      case "eth_getTransactionReceipt":
        if (!provider.getTransactionReceipt) break
        return formatReceipt(
          await provider.getTransactionReceipt(args[0] as string),
        )
      case "eth_getTransactionByHash":
        if (!provider.getTransaction) break
        return formatTransaction(
          await provider.getTransaction(args[0] as string),
        )
    }
    throw new Error(
      `The ethers provider has no \`send\` method, so the OpenSea SDK cannot forward ${method} to it. ` +
        "Connect the signer to a JsonRpcProvider or BrowserProvider.",
    )
  }
}

type TypedDataTypes = Record<string, Array<{ name: string; type: string }>>

/**
 * viem lowercases every address when it serializes typed data. Checksum them again so the signer
 * (and any wallet prompt behind it) sees the values ethers would have passed. The signature is the
 * same either way, since EIP-712 encodes an address as its 20 bytes.
 */
const checksumTypedValue = (
  types: TypedDataTypes,
  type: string,
  value: unknown,
): unknown => {
  const array = /^(.*)\[\d*\]$/.exec(type)
  if (array && Array.isArray(value)) {
    return value.map(item => checksumTypedValue(types, array[1], item))
  }
  if (type === "address" && typeof value === "string" && isAddress(value)) {
    return getAddress(value)
  }
  const fields = types[type]
  if (fields && typeof value === "object" && value !== null) {
    const struct = value as Record<string, unknown>
    return Object.fromEntries(
      Object.entries(struct).map(([key, field]) => {
        const fieldType = fields.find(({ name }) => name === key)?.type
        return [
          key,
          fieldType ? checksumTypedValue(types, fieldType, field) : field,
        ]
      }),
    )
  }
  return value
}

/** Sends a typed-data signing request to an ethers signer, which takes the types without the domain's. */
const signTypedDataWithSigner = async (
  signer: SignerLike,
  payload: unknown,
): Promise<string> => {
  const typedData = (
    typeof payload === "string" ? JSON.parse(payload) : payload
  ) as {
    domain: Record<string, unknown>
    types: TypedDataTypes
    primaryType: string
    message: Record<string, unknown>
  }
  const { EIP712Domain: _domainType, ...types } = typedData.types
  const domain = { ...typedData.domain }
  if (
    typeof domain.verifyingContract === "string" &&
    isAddress(domain.verifyingContract)
  ) {
    domain.verifyingContract = getAddress(domain.verifyingContract)
  }
  const message = checksumTypedValue(
    types,
    typedData.primaryType,
    typedData.message,
  ) as Record<string, unknown>
  return signer.signTypedData(domain, types, message)
}

const SIGNING_METHODS = new Set([
  "eth_sign",
  "personal_sign",
  "eth_signTransaction",
  "eth_signTypedData",
  "eth_signTypedData_v1",
  "eth_signTypedData_v3",
])

/**
 * Signing and wallet methods the signer mode does not implement. eth_sendRawTransaction is not
 * among them: it broadcasts an already signed transaction and signs nothing.
 */
const isUnhandledSigningMethod = (method: string) =>
  method.startsWith("wallet_") || SIGNING_METHODS.has(method)

const rpcError = (code: number, message: string) =>
  Object.assign(new Error(message), { code })

/** Refuses a signature for any account other than the signer's (EIP-1193 code 4100). */
const requireSignerAccount = async (signer: SignerLike, address: unknown) => {
  const signerAddress = await signer.getAddress()
  if (
    typeof address !== "string" ||
    address.toLowerCase() !== signerAddress.toLowerCase()
  ) {
    throw rpcError(
      4100,
      `The ethers signer is ${signerAddress} and cannot sign for ${String(address)}.`,
    )
  }
}

/** The EIP-1193 request function behind both viem clients. */
export const createEthersRequest = (
  signerOrProvider: EthersSignerOrProvider,
): RequestFn => {
  const signer = isSigner(signerOrProvider) ? signerOrProvider : undefined
  const provider = signer ? signer.provider : signerOrProvider

  if (!provider) {
    throw new Error(
      "Signer must be connected to a provider. " +
        "Use `signer.connect(provider)` or pass a JsonRpcProvider directly.",
    )
  }

  const read: RequestFn = hasSend(provider)
    ? ({ method, params }) => provider.send(method, asParams(params))
    : createReadRequest(provider as ReadProvider)

  const request: RequestFn = async args => {
    if (signer) {
      switch (args.method) {
        case "eth_accounts":
        case "eth_requestAccounts":
          return [await signer.getAddress()]
        case "eth_sendTransaction": {
          const [rpcTx] = asParams(args.params) as [Record<string, unknown>]
          // `from` stays on the request, so ethers rejects a transaction
          // meant for an account other than the signer's.
          return (await signer.sendTransaction(toEthersTransaction(rpcTx))).hash
        }
        case "eth_signTypedData_v4": {
          const [address, payload] = asParams(args.params)
          await requireSignerAccount(signer, address)
          return signTypedDataWithSigner(signer, payload)
        }
      }
      // Only the signer signs. Any other signing or wallet method is refused
      // rather than forwarded, so the node never signs or sends in its place.
      // viem retries a failed eth_sendTransaction as wallet_sendTransaction,
      // and a -32601 answer makes it rethrow the original error.
      if (isUnhandledSigningMethod(args.method)) {
        throw rpcError(
          -32601,
          `The OpenSea SDK signs only through the ethers signer, which does not handle ${args.method}.`,
        )
      }
    }
    return read(args)
  }

  return async args => {
    try {
      return await request(args)
    } catch (error) {
      throw toRpcError(error)
    }
  }
}

/**
 * Creates the viem public and wallet clients seaport-js needs from an ethers Signer or
 * JsonRpcProvider.
 *
 * The wallet client carries the signer's address as a JSON-RPC account when the signer exposes it
 * synchronously (`Wallet`, `JsonRpcSigner`); otherwise it has no account and every call names one,
 * which the SDK always does.
 */
export function createViemClientsFromEthers(
  signerOrProvider: EthersSignerOrProvider,
): EthersViemClients {
  const transport = custom(
    { request: createEthersRequest(signerOrProvider) as EIP1193RequestFn },
    // ethers does not retry, and a retried eth_sendTransaction could send twice.
    { retryCount: 0 },
  )
  const signerAddress = isSigner(signerOrProvider)
    ? signerOrProvider.address
    : undefined

  const publicClient = createPublicClient({ transport }) as PublicClient
  const walletClient = createWalletClient({
    transport,
    ...(signerAddress ? { account: signerAddress as Address } : {}),
  }) as WalletClient

  return { publicClient, walletClient }
}
