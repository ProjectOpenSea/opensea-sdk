/**
 * Ethers v6 adapter: wraps an ethers Signer/Provider in the SDK's abstract interfaces.
 *
 * ethers is an optional peer dependency, so it is loaded the first time a contract caller is
 * created rather than when the module is. The root entry point re-exports helpers (auth, upload,
 * types) that need no ethers, and loading it must not fail for a consumer without ethers.
 */
import type * as Ethers from "ethers"
import type { JsonRpcProvider, Signer } from "ethers"
import type { EthersSignerOrProvider } from "./ethers-types"
import type {
  ContractCaller,
  OpenSeaProvider,
  OpenSeaSigner,
  OpenSeaWallet,
  TransactionResponse,
} from "./types"

/** What the entry point tells the adapter about the SDK it serves. */
export interface EthersAdapterOptions {
  /**
   * The chain id the SDK is configured for. When set, every send and signature first checks that
   * the ethers provider is on it.
   */
  chainId?: number
}

/**
 * Refuses to send or sign when the ethers provider is on another chain than the SDK. Without
 * this, a signer on Ethereum and an SDK configured for Base would send Base's calldata on
 * Ethereum.
 */
async function requireChain(
  provider: { getNetwork(): Promise<{ chainId: bigint }> } | null | undefined,
  chainId: number | undefined,
): Promise<void> {
  if (chainId === undefined) return
  // createEthersWallet already refuses a signer without a provider; refuse here
  // too, so a send or signature is never made on a chain nothing checked.
  if (!provider) {
    throw new Error(
      `Cannot check the chain: the ethers signer has no provider, and the SDK is configured for chain ${chainId}. Connect the signer to a provider.`,
    )
  }
  const { chainId: providerChainId } = await provider.getNetwork()
  if (providerChainId !== BigInt(chainId)) {
    throw new Error(
      `Chain mismatch: the SDK is configured for chain ${chainId}, but the ethers provider is on chain ${providerChainId}. Switch the wallet to chain ${chainId}, or create the SDK for the provider's chain.`,
    )
  }
}

/** Refuses a call that names an account other than the signer's. */
async function requireSignerAccount(
  signer: Signer,
  from: string | undefined,
): Promise<void> {
  if (from === undefined) return
  const signerAddress = await signer.getAddress()
  if (signerAddress.toLowerCase() !== from.toLowerCase()) {
    throw new Error(
      `The ethers signer is ${signerAddress} and cannot act for ${from}. Pass a signer for ${from}.`,
    )
  }
}

/**
 * Creates an OpenSeaWallet from an ethers Signer or JsonRpcProvider.
 */
export function createEthersWallet(
  runner: EthersSignerOrProvider,
  options: EthersAdapterOptions = {},
): OpenSeaWallet {
  const signerOrProvider = asEthers(runner)
  const provider = createEthersProvider(signerOrProvider)

  if (isEthersSigner(signerOrProvider)) {
    return {
      signer: createEthersSigner(signerOrProvider, options),
      provider,
    }
  }

  return { provider }
}

/**
 * Creates an OpenSeaSigner from an ethers Signer.
 */
function createEthersSigner(
  signer: Signer,
  { chainId }: EthersAdapterOptions,
): OpenSeaSigner {
  return {
    async getAddress(): Promise<string> {
      if ("address" in signer) {
        return signer.address as string
      }
      return signer.getAddress()
    },

    async sendTransaction(tx) {
      await requireChain(signer.provider, chainId)
      const ethTx = await signer.sendTransaction({
        to: tx.to,
        data: tx.data,
        value: tx.value,
        from: tx.from,
        ...tx.overrides,
        // Bind the transaction to the SDK's chain (EIP-155), whatever signer
        // sends it: ethers refuses a mismatch with its network, and a signed
        // transaction for this chain cannot execute on another.
        ...(chainId === undefined ? {} : { chainId }),
      })
      return {
        hash: ethTx.hash,
        async wait() {
          await ethTx.wait()
        },
      }
    },

    async signTypedData(domain, types, value, from) {
      await requireSignerAccount(signer, from)
      await requireChain(signer.provider, chainId)
      if (typeof (signer as any).signTypedData !== "function") {
        throw new Error(
          "The provided signer does not support signTypedData. Please use an ethers Signer that supports EIP-712 signing.",
        )
      }
      return (signer as any).signTypedData(domain, types, value)
    },
  }
}

/**
 * Creates an OpenSeaProvider from an ethers Signer or JsonRpcProvider.
 */
function createEthersProvider(
  signerOrProvider: Signer | JsonRpcProvider,
): OpenSeaProvider {
  const provider = isEthersSigner(signerOrProvider)
    ? (signerOrProvider.provider as JsonRpcProvider)
    : signerOrProvider

  if (!provider) {
    throw new Error(
      "Signer must be connected to a provider. " +
        "Use `signer.connect(provider)` or pass a JsonRpcProvider directly.",
    )
  }

  return {
    async waitForTransaction(hash: string) {
      // Resolves with a status 0 receipt, rather than throwing, when the
      // transaction was mined but reverted.
      const receipt = await provider.waitForTransaction(hash)
      if (receipt?.status === 0) {
        throw new Error(`Transaction ${hash} reverted onchain`)
      }
    },
  }
}

let ethersModule: typeof Ethers | undefined

/** Loads ethers on first use, with an actionable error when it is not installed. */
function loadEthers(): typeof Ethers {
  if (!ethersModule) {
    try {
      ethersModule = require("ethers") as typeof Ethers
    } catch (error) {
      throw new Error(
        "The @opensea/sdk entry point takes an ethers Signer or JsonRpcProvider, so it needs ethers v6 installed (`npm install ethers`). " +
          "To use viem instead, import OpenSeaSDK from @opensea/sdk/viem.",
        { cause: error },
      )
    }
  }
  return ethersModule
}

/**
 * Creates a ContractCaller using ethers Contract.
 */
export function createEthersContractCaller(
  runner: EthersSignerOrProvider,
  { chainId }: EthersAdapterOptions = {},
): ContractCaller {
  const signerOrProvider = asEthers(runner)
  const readProvider = isEthersSigner(signerOrProvider)
    ? (signerOrProvider.provider as JsonRpcProvider)
    : signerOrProvider

  if (!readProvider) {
    throw new Error(
      "Signer must be connected to a provider. " +
        "Use `signer.connect(provider)` or pass a JsonRpcProvider directly.",
    )
  }

  const { Contract, Interface } = loadEthers()

  return {
    async readContract({ address, abi, functionName, args }) {
      const contract = new Contract(address, abi as any[], readProvider)
      return contract[functionName].staticCall(...args)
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
      if (isEthersSigner(signerOrProvider)) {
        await requireSignerAccount(
          signerOrProvider,
          from ?? (overrides?.from as string | undefined),
        )
      }
      await requireChain(readProvider, chainId)
      const contract = new Contract(address, abi as any[], signerOrProvider)
      const txArgs = [...args]
      if (value !== undefined || overrides) {
        txArgs.push({ ...overrides, value })
      }
      const tx = await contract[functionName](...txArgs)
      return {
        hash: tx.hash,
        async wait() {
          await tx.wait()
        },
      }
    },

    encodeFunctionData({ abi, functionName, args }) {
      const iface = new Interface(abi as any[])
      return iface.encodeFunctionData(functionName, args)
    },
  }
}

/**
 * Get available accounts from an ethers Signer or JsonRpcProvider.
 */
export async function getEthersAccounts(
  runner: EthersSignerOrProvider,
  logger: (msg: string) => void,
): Promise<string[]> {
  const signerOrProvider = asEthers(runner)
  const accounts: string[] = []
  try {
    if ("address" in signerOrProvider) {
      accounts.push(signerOrProvider.address as string)
    } else if ("listAccounts" in signerOrProvider) {
      const listed = (
        await (signerOrProvider as JsonRpcProvider).listAccounts()
      ).map(acct => acct.address)
      accounts.push(...listed)
    } else if ("getAddress" in signerOrProvider) {
      accounts.push(await (signerOrProvider as Signer).getAddress())
    }
  } catch (error) {
    logger(
      `Failed to get available accounts: ${error instanceof Error ? error.message : error}`,
    )
  }
  return accounts
}

/**
 * The ethers class types for a value the constructor accepted structurally. Both ethers builds
 * hand over the same objects at runtime; the structural types exist only so the public
 * declarations name no ethers types.
 */
function asEthers(runner: EthersSignerOrProvider): Signer | JsonRpcProvider {
  return runner as unknown as Signer | JsonRpcProvider
}

function isEthersSigner(
  signerOrProvider: Signer | JsonRpcProvider,
): signerOrProvider is Signer {
  return "signTransaction" in signerOrProvider
}
