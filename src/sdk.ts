import { Seaport } from "@opensea/seaport-js"
import type { Address, Hex } from "viem"
import { OpenSeaAPI } from "./api/api"
import {
  createEthersContractCaller,
  createEthersWallet,
  getEthersAccounts,
} from "./provider/ethers-adapter"
import { createViemClientsFromEthers } from "./provider/ethers-to-viem"
import type { EthersSignerOrProvider } from "./provider/ethers-types"
import { BaseOpenSeaSDK } from "./sdk/base"
import { Chain, type OpenSeaAPIConfig } from "./types"
import {
  getChainId,
  getDefaultConduit,
  getDefaultPaymentTokenDecimals,
  getSeaportAddress,
} from "./utils/utils"

/** The chain's EVM chain id, or undefined for a chain without one (Solana). */
const evmChainId = (chain: Chain): number | undefined => {
  try {
    return Number(getChainId(chain))
  } catch {
    return undefined
  }
}

/**
 * The OpenSea SDK main class (ethers entry point).
 *
 * @example
 * ```ts
 * import { ethers } from 'ethers'
 * import { OpenSeaSDK, Chain } from '@opensea/sdk'
 *
 * const provider = new ethers.JsonRpcProvider('https://mainnet.infura.io')
 * const sdk = new OpenSeaSDK(provider, { chain: Chain.Mainnet, apiKey: 'YOUR_KEY' })
 * ```
 *
 * @category Main Classes
 */
export class OpenSeaSDK extends BaseOpenSeaSDK {
  /**
   * Create a new instance of OpenSeaSDK.
   * @param signerOrProvider Signer or provider to use for transactions, from either the CommonJS or
   * the ESM build of ethers.
   * @param apiConfig configuration options, including `chain`
   * @param logger optional function for logging debug strings. defaults to no logging
   */
  constructor(
    signerOrProvider: EthersSignerOrProvider,
    apiConfig: OpenSeaAPIConfig = {},
    logger?: (arg: string) => void,
  ) {
    const runner = signerOrProvider
    apiConfig.chain ??= Chain.Mainnet
    const chain = apiConfig.chain
    const api = new OpenSeaAPI(apiConfig)
    const resolvedLogger = logger ?? ((arg: string) => arg)

    const adapterOptions = { chainId: evmChainId(chain) }
    const wallet = createEthersWallet(runner, adapterOptions)
    const contractCaller = createEthersContractCaller(runner, adapterOptions)

    const defaultConduit = getDefaultConduit(chain)
    const seaportAddress = getSeaportAddress(chain)
    // seaport-js takes viem clients. These ones send every request through
    // the caller's ethers signer or provider.
    const { publicClient, walletClient } =
      createViemClientsFromEthers(signerOrProvider)
    const seaport = new Seaport({
      publicClient,
      walletClient,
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
      getAvailableAccounts: () => getEthersAccounts(runner, resolvedLogger),
      cachedPaymentTokenDecimals: getDefaultPaymentTokenDecimals(chain),
    })
  }
}
