/**
 * Viem adapter: wraps a viem WalletClient/PublicClient in the SDK's abstract interfaces.
 *
 * viem is a required peer dependency of the package (seaport-js 6 runs on it). This module is
 * reached by code importing from "@opensea/sdk/viem".
 */
import {
  type Account,
  type Address,
  type Transport,
  type PublicClient as ViemPublicClient,
  type WalletClient as ViemWalletClient,
  encodeFunctionData as viemEncodeFunctionData,
} from "viem"
import { toSeaportOverrides } from "../orders/seaport"
import { inferPrimaryType } from "../utils/eip712"
import type {
  ContractCaller,
  OpenSeaProvider,
  OpenSeaSigner,
  OpenSeaWallet,
  TransactionResponse,
} from "./types"

/**
 * Unlike ethers' `TransactionResponse.wait()`, viem's
 * `waitForTransactionReceipt` resolves with status "reverted" instead of
 * throwing when the transaction was mined but reverted.
 */
async function waitForSuccessfulReceipt(
  publicClient: PublicClient,
  hash: `0x${string}`,
): Promise<void> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  if (receipt.status === "reverted") {
    throw new Error(`Transaction ${hash} reverted onchain`)
  }
}

/**
 * The client types the SDK accepts. The chain and account are left open (`any`), as seaport-js 6
 * does: viem's client types are invariant in both, so a client for a chain with its own formatters
 * (Base, Optimism, zkSync), or a wallet client extended with `publicActions`, would not fit the
 * defaults.
 */
type PublicClient = ViemPublicClient<Transport, any, any>
type WalletClient = ViemWalletClient<Transport, any, any>

/**
 * The account a send or signature acts as, so that nothing is ever sent or signed from an account
 * other than the one the call names.
 *
 * A wallet client created with an `account` uses it, and refuses a call that names a different
 * address. One created without (`createWalletClient({ transport: custom(window.ethereum) })`) acts
 * for the address the call names, as a JSON-RPC account the wallet signs for. A call that names no
 * address uses the wallet's only exposed address, and is refused when the wallet exposes several.
 */
async function resolveAccount(
  walletClient: WalletClient,
  address?: string,
): Promise<Account | Address> {
  const hoisted = walletClient.account
  if (hoisted) {
    if (address && address.toLowerCase() !== hoisted.address.toLowerCase()) {
      throw new Error(
        `The WalletClient's account is ${hoisted.address}, so it cannot act for ${address}.`,
      )
    }
    return hoisted
  }
  if (address) {
    return address as Address
  }
  const addresses = await walletClient.getAddresses()
  if (addresses.length === 0) {
    throw new Error(
      "The WalletClient exposes no account. Connect the wallet, or create the client with an `account`.",
    )
  }
  if (addresses.length > 1) {
    throw new Error(
      `The WalletClient exposes ${addresses.length} accounts and the call names none. Pass the account to act for (for offchainCancelOrder, its accountAddress argument), or create the client with an \`account\`.`,
    )
  }
  return addresses[0]
}

export interface ViemAdapterParams {
  publicClient: PublicClient
  walletClient?: WalletClient
}

/** What the entry point tells the adapter about the SDK it serves. */
export interface ViemAdapterOptions {
  /**
   * The chain id the SDK is configured for. When set, every send and signature first checks that
   * the wallet client and the public client are on it.
   */
  chainId?: number
  /** Receives a note when caller overrides carry keys the adapter cannot send. */
  logger?: (message: string) => void
}

/**
 * Refuses to send or sign when the wallet client, the public client and the SDK disagree on the
 * chain. Without this, a wallet on Ethereum and an SDK configured for Base would send Base's
 * calldata (to Base's WETH address, say) on Ethereum.
 */
async function requireChain(
  walletClient: WalletClient,
  publicClient: PublicClient,
  chainId: number | undefined,
): Promise<void> {
  if (chainId === undefined) return
  const [walletChainId, publicChainId] = await Promise.all([
    walletClient.getChainId(),
    publicClient.getChainId(),
  ])
  if (walletChainId !== chainId || publicChainId !== chainId) {
    throw new Error(
      `Chain mismatch: the SDK is configured for chain ${chainId}, but the wallet client is on chain ${walletChainId} and the public client on chain ${publicChainId}. Switch the wallet to chain ${chainId}, or create the SDK for the wallet's chain.`,
    )
  }
}

/**
 * Caller overrides as viem transaction fields: gas (or gasLimit), fee, nonce, value and
 * authorizationList only, as bigints. `from` names the account and is read separately; anything
 * else (`to`, `account`, `data`, ...) is dropped and logged rather than allowed to replace the
 * call's own fields.
 */
function toViemOverrides(
  overrides: Record<string, unknown> | undefined,
  logger?: (message: string) => void,
) {
  if (!overrides) return {}
  const { from: _from, ...rest } = overrides
  return toSeaportOverrides(rest, logger) ?? {}
}

/**
 * Creates an OpenSeaWallet from viem clients.
 */
export function createViemWallet(
  params: ViemAdapterParams,
  options: ViemAdapterOptions = {},
): OpenSeaWallet {
  const provider = createViemProvider(params.publicClient)

  if (params.walletClient) {
    return {
      signer: createViemSigner(
        params.walletClient,
        params.publicClient,
        options,
      ),
      provider,
    }
  }

  return { provider }
}

function createViemSigner(
  walletClient: WalletClient,
  publicClient: PublicClient,
  { chainId, logger }: ViemAdapterOptions,
): OpenSeaSigner {
  return {
    async getAddress() {
      const account = await resolveAccount(walletClient)
      return typeof account === "string" ? account : account.address
    },

    async sendTransaction(tx) {
      const account = await resolveAccount(walletClient, tx.from)
      await requireChain(walletClient, publicClient, chainId)
      const hash = await walletClient.sendTransaction({
        ...toViemOverrides(tx.overrides, logger),
        to: tx.to as `0x${string}`,
        data: tx.data as `0x${string}` | undefined,
        ...(tx.value !== undefined ? { value: tx.value } : {}),
        account,
        chain: walletClient.chain ?? null,
      } as Parameters<WalletClient["sendTransaction"]>[0])
      return {
        hash,
        async wait() {
          await waitForSuccessfulReceipt(publicClient, hash)
        },
      }
    },

    async signTypedData(domain, types, value, from) {
      const account = await resolveAccount(walletClient, from)
      await requireChain(walletClient, publicClient, chainId)
      return walletClient.signTypedData({
        domain: {
          chainId: domain.chainId != null ? Number(domain.chainId) : undefined,
          name: domain.name,
          version: domain.version,
          verifyingContract: domain.verifyingContract as `0x${string}`,
        },
        types,
        primaryType: inferPrimaryType(types),
        message: value,
        account,
      })
    },
  }
}

function createViemProvider(publicClient: PublicClient): OpenSeaProvider {
  return {
    async waitForTransaction(hash: string) {
      await waitForSuccessfulReceipt(publicClient, hash as `0x${string}`)
    },
  }
}

/**
 * Creates a ContractCaller using viem clients.
 */
export function createViemContractCaller(
  params: ViemAdapterParams,
  { chainId, logger }: ViemAdapterOptions = {},
): ContractCaller {
  const { publicClient, walletClient } = params

  return {
    async readContract({ address, abi, functionName, args }) {
      return publicClient.readContract({
        address: address as `0x${string}`,
        abi: abi as any,
        functionName,
        args: args as any,
      })
    },

    async writeContract({
      address,
      abi,
      functionName,
      args,
      value,
      from,
      overrides,
    }): Promise<TransactionResponse> {
      if (!walletClient) {
        throw new Error("A WalletClient is required for write operations")
      }
      // transfer and bulkTransfer name the sender in their overrides.
      const account = await resolveAccount(
        walletClient,
        from ?? (overrides?.from as string | undefined),
      )
      await requireChain(walletClient, publicClient, chainId)
      const hash = await walletClient.writeContract({
        ...toViemOverrides(overrides, logger),
        address: address as `0x${string}`,
        abi: abi as any,
        functionName,
        args: args as any,
        ...(value !== undefined ? { value } : {}),
        account,
        chain: walletClient.chain ?? null,
      } as any)
      return {
        hash,
        async wait() {
          await waitForSuccessfulReceipt(publicClient, hash as `0x${string}`)
        },
      }
    },

    encodeFunctionData({ abi, functionName, args }) {
      return viemEncodeFunctionData({
        abi: abi as any,
        functionName,
        args: args as any,
      })
    },
  }
}
