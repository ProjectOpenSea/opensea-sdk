/**
 * Viem entry point for the OpenSea SDK.
 *
 * @example
 * ```ts
 * import { createPublicClient, createWalletClient, http } from 'viem'
 * import { mainnet } from 'viem/chains'
 * import { OpenSeaSDK, Chain } from '@opensea/sdk/viem'
 *
 * const publicClient = createPublicClient({ chain: mainnet, transport: http() })
 * const walletClient = createWalletClient({ chain: mainnet, transport: http(), account: '0x...' })
 *
 * const sdk = new OpenSeaSDK(
 *   { publicClient, walletClient },
 *   { chain: Chain.Mainnet, apiKey: 'YOUR_API_KEY' },
 * )
 * ```
 */

import { Seaport } from "@opensea/seaport-js"
import type { Address, Hex } from "viem"
import { OpenSeaAPI } from "./api/api"
import {
  createViemContractCaller,
  createViemWallet,
  type ViemAdapterParams,
} from "./provider/viem-adapter"
import { BaseOpenSeaSDK } from "./sdk/base"
import { Chain, type OpenSeaAPIConfig } from "./types"
import { checksumAddress } from "./utils/address"
import {
  getChainId,
  getDefaultConduit,
  getDefaultPaymentTokenDecimals,
  getSeaportAddress,
} from "./utils/utils"

// Re-export everything from the main entry point
export { OpenSeaAPI } from "./api/api"
export * from "./api/types"
export * from "./api/uploadContext"
export * from "./api/walletAuth"
export * from "./auth"
export * from "./constants"
export * from "./orders/types"
export type {
  ContractCaller,
  OpenSeaProvider,
  OpenSeaSigner,
  OpenSeaWallet,
  TransactionResponse,
} from "./provider/types"
export * from "./types"
export * from "./utils"

/** The chain's EVM chain id, or undefined for a chain without one (Solana). */
const evmChainId = (chain: Chain): number | undefined => {
  try {
    return Number(getChainId(chain))
  } catch {
    return undefined
  }
}

/**
 * OpenSea SDK for use with viem.
 *
 * Accepts viem `PublicClient` and optional `WalletClient` instead of ethers types.
 * The public API surface is identical to the ethers entry point.
 *
 * @category Main Classes
 */
export class OpenSeaSDK extends BaseOpenSeaSDK {
  /**
   * Create a new instance of OpenSeaSDK using viem clients.
   * @param viemClients The viem PublicClient and optional WalletClient
   * @param apiConfig Configuration options, including `chain`
   * @param logger Optional function for logging debug strings
   */
  constructor(
    viemClients: ViemAdapterParams,
    apiConfig: OpenSeaAPIConfig = {},
    logger?: (arg: string) => void,
  ) {
    apiConfig.chain ??= Chain.Mainnet
    const chain = apiConfig.chain
    const api = new OpenSeaAPI(apiConfig)
    const resolvedLogger = logger ?? ((arg: string) => arg)

    const adapterOptions = {
      chainId: evmChainId(chain),
      logger: resolvedLogger,
    }
    const wallet = createViemWallet(viemClients, adapterOptions)
    const contractCaller = createViemContractCaller(viemClients, adapterOptions)

    const defaultConduit = getDefaultConduit(chain)
    const seaportAddress = getSeaportAddress(chain)
    // seaport-js is viem-native, so the caller's clients go to it as they are,
    // whatever their transport.
    const seaport = new Seaport({
      publicClient: viemClients.publicClient,
      walletClient: viemClients.walletClient,
      seaportAddress: seaportAddress as Address,
      defaultConduitKey: defaultConduit.key as Hex,
      conduitKeyToConduit: {
        [defaultConduit.key]: defaultConduit.address as Address,
      },
    })

    super({
      wallet,
      contractCaller,
      seaport,
      api,
      chain,
      logger: resolvedLogger,
      getAvailableAccounts: async () => {
        const { walletClient } = viemClients
        if (!walletClient) {
          return []
        }
        try {
          // A wallet client without a hoisted account acts for any address
          // the wallet exposes.
          const addresses = walletClient.account
            ? [walletClient.account.address]
            : await walletClient.getAddresses()
          return addresses.map(address => checksumAddress(address))
        } catch {
          return []
        }
      },
      cachedPaymentTokenDecimals: getDefaultPaymentTokenDecimals(chain),
    })
  }
}
