import {
  createPublicClient,
  createWalletClient,
  custom,
  decodeFunctionData,
  encodeFunctionData,
  encodeFunctionResult,
  getAddress,
  isAddressEqual,
  parseAbi,
  zeroAddress,
} from "viem"
import { describe, expect, test, vi } from "vitest"
import type { Listing } from "../../src/api/types"
import { OrderType } from "../../src/orders/types"
import { Chain, TokenStandard } from "../../src/types"
import { camelizeKeysDeep } from "../../src/utils/case"
import { getSeaportAddress } from "../../src/utils/chain"
import { OpenSeaSDK } from "../../src/viem"
import { mockCollection } from "../fixtures/collections"
import basicNative from "../fixtures/fulfillment/basic-order-native.json"
import { mockNFT } from "../fixtures/nfts"

/**
 * A viem wallet client created without an `account`, as `createWalletClient({ transport:
 * custom(window.ethereum) })` is in a browser dapp. The SDK acts for the `accountAddress` each call
 * names, as long as the wallet exposes it. Only the EIP-1193 provider and the OpenSea API are
 * stubbed; the SDK and seaport-js are real.
 */

const CHAIN = Chain.Mainnet
const SEAPORT = getSeaportAddress(CHAIN)
const OWNER = "0x8ba1f109551bd432803012645ac136ddd64dba72"
// The wallet exposes OWNER first and OTHER second. Acting as OTHER proves the SDK uses the
// address each call names rather than the wallet's first account.
const OTHER = "0x9999999999999999999999999999999999999999"
const UNEXPOSED = "0x7777777777777777777777777777777777777777"
const NFT_CONTRACT = "0x5555555555555555555555555555555555555555"
const TX_HASH = `0x${"ab".repeat(32)}` as const

const reads = parseAbi([
  "function ownerOf(uint256) view returns (address)",
  "function isApprovedForAll(address,address) view returns (bool)",
  "function getApproved(uint256) view returns (address)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function getCounter(address) view returns (uint256)",
])

const answerCall = (data: `0x${string}`, nftOwner: string) => {
  const { functionName } = decodeFunctionData({ abi: reads, data })
  const result = {
    ownerOf: nftOwner,
    isApprovedForAll: true,
    getApproved: zeroAddress,
    balanceOf: 10n ** 30n,
    allowance: 10n ** 30n,
    getCounter: 0n,
  }[functionName]
  return encodeFunctionResult({ abi: reads, functionName, result } as never)
}

/** An injected wallet that exposes OWNER and OTHER and records what it is asked to sign and send. */
function setup({
  nftOwner = OWNER,
  exposed = [OWNER, OTHER],
  chain = CHAIN,
}: {
  nftOwner?: string
  exposed?: string[]
  chain?: Chain
} = {}) {
  const sent: Array<Record<string, string>> = []
  const signed: Array<[string, string]> = []
  const request = vi.fn(
    async ({ method, params }: { method: string; params?: unknown }) => {
      const args = (params ?? []) as Array<Record<string, string> | string>
      switch (method) {
        case "eth_chainId":
          return "0x1"
        case "eth_accounts":
        case "eth_requestAccounts":
          return exposed
        case "eth_blockNumber":
          return "0x10"
        case "eth_estimateGas":
          return "0x5208"
        case "eth_call":
          return answerCall(
            (args[0] as Record<string, string>).data as `0x${string}`,
            nftOwner,
          )
        case "eth_signTypedData_v4":
          signed.push(args as [string, string])
          return `0x${"11".repeat(65)}`
        case "eth_sendTransaction":
          sent.push(args[0] as Record<string, string>)
          return TX_HASH
        case "eth_getTransactionByHash":
          return {
            hash: args[0],
            blockHash: `0x${"cd".repeat(32)}`,
            blockNumber: "0x10",
            transactionIndex: "0x0",
            from: OWNER,
            to: SEAPORT,
            nonce: "0x0",
            gas: "0x5208",
            maxFeePerGas: "0x1",
            maxPriorityFeePerGas: "0x1",
            input: "0x",
            value: "0x0",
            type: "0x2",
            chainId: "0x1",
            r: `0x${"11".repeat(32)}`,
            s: `0x${"22".repeat(32)}`,
            yParity: "0x0",
          }
        case "eth_getTransactionReceipt":
          return {
            transactionHash: args[0],
            transactionIndex: "0x0",
            blockHash: `0x${"cd".repeat(32)}`,
            blockNumber: "0x10",
            from: OWNER,
            to: SEAPORT,
            contractAddress: null,
            cumulativeGasUsed: "0x5208",
            gasUsed: "0x5208",
            effectiveGasPrice: "0x1",
            logs: [],
            logsBloom: `0x${"00".repeat(256)}`,
            status: "0x1",
            type: "0x2",
          }
      }
      throw new Error(`unexpected ${method}`)
    },
  )
  const transport = custom({ request })
  const walletClient = createWalletClient({ transport })
  const publicClient = createPublicClient({ transport })
  const sdk = new OpenSeaSDK(
    { publicClient, walletClient },
    { chain, apiKey: "test" },
  )
  vi.spyOn(sdk.api.nfts, "getNFT").mockResolvedValue({
    nft: { ...mockNFT, contract: NFT_CONTRACT, identifier: "1" },
  })
  vi.spyOn(sdk.api.collections, "getCollection").mockResolvedValue(
    mockCollection,
  )
  return { sdk, walletClient, sent, signed }
}

describe("@opensea/sdk/viem with a wallet client that has no account", () => {
  test("the wallet client really has no hoisted account", () => {
    expect(setup().walletClient.account).toBeUndefined()
  })

  test("createListing signs as the accountAddress the call names, not the first account", async () => {
    const { sdk, signed } = setup({ nftOwner: OTHER })
    const postListing = vi
      .spyOn(sdk.api.orders, "postListing")
      .mockResolvedValue({} as Listing)

    await sdk.createListing({
      asset: { tokenAddress: NFT_CONTRACT, tokenId: "1" },
      accountAddress: getAddress(OTHER),
      amount: "0.5",
    })

    expect(signed).toHaveLength(1)
    expect(isAddressEqual(signed[0][0] as `0x${string}`, OTHER)).toBe(true)
    const [order, protocolAddress] = postListing.mock.calls[0]
    expect(protocolAddress).toBe(SEAPORT)
    expect(
      isAddressEqual(order.parameters.offerer as `0x${string}`, OTHER),
    ).toBe(true)
    expect(order.signature).toBe(`0x${"11".repeat(65)}`)
  })

  test("fulfillOrder sends the API's transaction from the accountAddress", async () => {
    const { sdk, sent } = setup()
    const response = camelizeKeysDeep(basicNative.response)
    vi.spyOn(sdk.api.orders, "generateFulfillmentData").mockResolvedValue(
      response as never,
    )

    const hash = await sdk.fulfillOrder({
      order: {
        orderHash: basicNative._capture.order_hash,
        protocolAddress: SEAPORT,
        type: OrderType.BASIC,
      } as unknown as Listing,
      accountAddress: getAddress(OTHER),
    })

    expect(hash).toBe(TX_HASH)
    expect(sent).toHaveLength(1)
    expect(isAddressEqual(sent[0].from as `0x${string}`, OTHER)).toBe(true)
    expect(
      isAddressEqual(sent[0].to as `0x${string}`, SEAPORT as `0x${string}`),
    ).toBe(true)
  })

  test("wrapNative sends from the accountAddress", async () => {
    const { sdk, sent } = setup()

    await sdk.wrapNative({ amount: "0.1", accountAddress: getAddress(OTHER) })

    expect(isAddressEqual(sent[0].from as `0x${string}`, OTHER)).toBe(true)
    expect(sent[0].data).toBe(
      encodeFunctionData({
        abi: parseAbi(["function deposit() payable"]),
        functionName: "deposit",
      }),
    )
  })

  describe("offchainCancelOrder with useSignerToDeriveOffererSignature", () => {
    const orderHash = `0x${"12".repeat(32)}`

    test("signs the OrderHash as the accountAddress it names", async () => {
      const { sdk, signed } = setup()
      const cancel = vi
        .spyOn(sdk.api.orders, "offchainCancelOrder")
        .mockResolvedValue({} as never)

      await sdk.offchainCancelOrder(
        SEAPORT,
        orderHash,
        CHAIN,
        undefined,
        true,
        getAddress(OTHER),
      )

      expect(signed).toHaveLength(1)
      expect(isAddressEqual(signed[0][0] as `0x${string}`, OTHER)).toBe(true)
      expect(cancel).toHaveBeenCalledWith(
        SEAPORT,
        orderHash,
        CHAIN,
        `0x${"11".repeat(65)}`,
      )
    })

    test("asks for accountAddress, rather than signing as the first account, when the wallet exposes several", async () => {
      const { sdk, signed } = setup()
      const cancel = vi.spyOn(sdk.api.orders, "offchainCancelOrder")

      await expect(
        sdk.offchainCancelOrder(SEAPORT, orderHash, CHAIN, undefined, true),
      ).rejects.toThrow("exposes 2 accounts and the call names none")
      expect(signed).toEqual([])
      expect(cancel).not.toHaveBeenCalled()
    })

    test("signs as the wallet's only account when no accountAddress is given", async () => {
      const { sdk, signed } = setup({ exposed: [OWNER] })
      vi.spyOn(sdk.api.orders, "offchainCancelOrder").mockResolvedValue(
        {} as never,
      )

      await sdk.offchainCancelOrder(SEAPORT, orderHash, CHAIN, undefined, true)

      expect(isAddressEqual(signed[0][0] as `0x${string}`, OWNER)).toBe(true)
    })

    test("rejects an accountAddress the wallet does not expose before signing", async () => {
      const { sdk, signed } = setup()
      const cancel = vi.spyOn(sdk.api.orders, "offchainCancelOrder")

      await expect(
        sdk.offchainCancelOrder(
          SEAPORT,
          orderHash,
          CHAIN,
          undefined,
          true,
          UNEXPOSED,
        ),
      ).rejects.toThrow("is not available through wallet or provider")
      expect(signed).toEqual([])
      expect(cancel).not.toHaveBeenCalled()
    })
  })

  test("an accountAddress the wallet does not expose is rejected", async () => {
    const { sdk, signed, sent } = setup()

    await expect(
      sdk.createListing({
        asset: { tokenAddress: NFT_CONTRACT, tokenId: "1" },
        accountAddress: UNEXPOSED,
        amount: "0.5",
      }),
    ).rejects.toThrow(
      "Specified accountAddress is not available through wallet or provider",
    )
    expect(signed).toEqual([])
    expect(sent).toEqual([])
  })

  describe("chain checks on the SDK's own sends", () => {
    test("wrapNative refuses to send when the wallet is on another chain than the SDK", async () => {
      // The wallet and public client are on Ethereum (0x1); the SDK is configured for Base.
      const { sdk, sent } = setup({ chain: Chain.Base })

      await expect(
        sdk.wrapNative({ amount: "1", accountAddress: getAddress(OWNER) }),
      ).rejects.toThrow(
        "the SDK is configured for chain 8453, but the wallet client is on chain 1",
      )
      expect(sent).toEqual([])
    })

    test("offchainCancelOrder refuses to sign on another chain", async () => {
      const { sdk, signed } = setup({ chain: Chain.Base })

      await expect(
        sdk.offchainCancelOrder(
          SEAPORT,
          `0x${"12".repeat(32)}`,
          Chain.Base,
          undefined,
          true,
          getAddress(OWNER),
        ),
      ).rejects.toThrow("Chain mismatch")
      expect(signed).toEqual([])
    })
  })

  describe("transfer", () => {
    test("rejects a fromAddress the wallet does not expose", async () => {
      const { sdk, sent } = setup()

      await expect(
        sdk.transfer({
          asset: {
            tokenAddress: NFT_CONTRACT,
            tokenId: "1",
            tokenStandard: TokenStandard.ERC721,
          },
          fromAddress: UNEXPOSED,
          toAddress: OWNER,
        }),
      ).rejects.toThrow(
        "Specified accountAddress is not available through wallet or provider",
      )
      expect(sent).toEqual([])
    })
  })
})
