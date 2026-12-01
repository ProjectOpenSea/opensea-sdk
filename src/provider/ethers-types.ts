/**
 * Structural types for the ethers values `OpenSeaSDK` accepts.
 *
 * They name no ethers types, so the root entry's declarations type-check for a consumer who has
 * not installed ethers (ethers is an optional peer dependency). They are written to fit ethers v6
 * signers and providers from either build: ethers ships separate ESM (`lib.esm`) and CommonJS
 * (`lib.commonjs`) declarations whose classes TypeScript treats as unrelated because of their
 * private fields (https://github.com/ProjectOpenSea/opensea-sdk/issues/2039). Neither the SDK nor
 * seaport-js checks class identity at runtime. `test/provider/ethersBuilds.spec.ts` pins that
 * `Wallet`, `JsonRpcSigner`, `JsonRpcProvider` and `BrowserProvider` from both builds still fit.
 *
 * Only the members the SDK calls are listed. Parameters are typed loosely: TypeScript compares
 * method parameters bivariantly, so ethers' own, narrower parameter types still fit.
 */

/** A transaction request as ethers takes it. Every field is optional, as in ethers. */
export interface EthersTransactionRequestLike {
  to?: unknown
  from?: unknown
  data?: unknown
  value?: unknown
  nonce?: unknown
  gasLimit?: unknown
  gasPrice?: unknown
  maxFeePerGas?: unknown
  maxPriorityFeePerGas?: unknown
  chainId?: unknown
  type?: unknown
  accessList?: unknown
  authorizationList?: unknown
}

/** An EIP-712 field, as ethers' `TypedDataField`. */
export interface EthersTypedDataFieldLike {
  name: string
  type: string
}

/** An ethers v6 `Provider` from either build. */
export interface EthersProviderLike {
  getNetwork(): Promise<{ readonly chainId: bigint }>
  getBlockNumber(): Promise<number>
  getBalance(address: string, blockTag?: string | number): Promise<bigint>
  call(tx: EthersTransactionRequestLike): Promise<string>
  estimateGas(tx: EthersTransactionRequestLike): Promise<bigint>
  waitForTransaction(
    hash: string,
    confirms?: number,
    timeout?: number,
  ): Promise<unknown>
}

/** An ethers v6 `Signer` from either build, such as `walletAdapterToEthersSigner(...)`. */
export interface EthersSignerLike {
  readonly provider: EthersProviderLike | null
  getAddress(): Promise<string>
  signTransaction(tx: EthersTransactionRequestLike): Promise<string>
  signMessage(message: string | Uint8Array): Promise<string>
  signTypedData(
    domain: Record<string, unknown>,
    types: Record<string, Array<EthersTypedDataFieldLike>>,
    value: Record<string, unknown>,
  ): Promise<string>
  sendTransaction(tx: EthersTransactionRequestLike): Promise<{
    readonly hash: string
    wait(confirms?: number, timeout?: number): Promise<unknown>
  }>
}

/**
 * An ethers v6 `JsonRpcProvider` or `BrowserProvider` from either build. Its node, or the
 * browser wallet behind it, signs and sends when no signer is given.
 */
export interface EthersJsonRpcProviderLike extends EthersProviderLike {
  send(
    method: string,
    params: Array<unknown> | Record<string, unknown>,
  ): Promise<unknown>
  getSigner(address?: number | string): Promise<EthersSignerLike>
}

/**
 * What `new OpenSeaSDK(...)` accepts: an ethers v6 `Signer` or `JsonRpcProvider` from either the
 * CommonJS or the ESM build.
 */
export type EthersSignerOrProvider =
  | EthersSignerLike
  | EthersJsonRpcProviderLike
