import { ethers } from "ethers"
import { describe, expect, test, vi } from "vitest"
import { OpenSeaSDK } from "../../src"
import {
  createViemContractCaller,
  createViemWallet,
} from "../../src/provider/viem-adapter"
import { Chain, EventType, TokenStandard } from "../../src/types"

const SEAPORT = "0x0000000000000068F116a894984e2DB1123eB395"
const TX_HASH = `0x${"ab".repeat(32)}`

/**
 * Neither ethers' provider.waitForTransaction nor viem's
 * waitForTransactionReceipt throws when the transaction was mined but reverted:
 * both resolve with a receipt whose status says so (0 / "reverted").
 */
function sdkWithMinedReceipt(status: number) {
  const provider = new ethers.JsonRpcProvider("http://127.0.0.1:1", 1, {
    staticNetwork: true,
  })
  vi.spyOn(provider, "waitForTransaction").mockResolvedValue({
    hash: TX_HASH,
    status,
  } as unknown as ethers.TransactionReceipt)
  const wallet = ethers.Wallet.createRandom().connect(provider)
  vi.spyOn(wallet, "sendTransaction").mockResolvedValue({
    hash: TX_HASH,
  } as unknown as ethers.TransactionResponse)
  const sdk = new OpenSeaSDK(wallet, { chain: Chain.Mainnet, apiKey: "test" })
  vi.spyOn(sdk.api.orders, "generateFulfillmentData").mockResolvedValue({
    protocol: "seaport1.6",
    fulfillmentData: {
      transaction: {
        to: SEAPORT,
        value: "1000",
        function:
          "fulfillOrder(((address,address,(uint8,address,uint256,uint256,uint256)[],(uint8,address,uint256,uint256,uint256,address)[],uint8,uint256,uint256,bytes32,uint256,bytes32,uint256),bytes),bytes32)",
        inputData: {
          order: {
            parameters: {
              offerer: "0xfba662e1a8e91a350702cf3b87d0c2d2fb4ba57f",
              zone: ethers.ZeroAddress,
              offer: [
                {
                  itemType: 2,
                  token: "0x88d381e3c65221abea498c69e990d1deb7bd3863",
                  identifierOrCriteria: "1",
                  startAmount: "1",
                  endAmount: "1",
                },
              ],
              consideration: [
                {
                  itemType: 0,
                  token: ethers.ZeroAddress,
                  identifierOrCriteria: "0",
                  startAmount: "1000",
                  endAmount: "1000",
                  recipient: "0xfba662e1a8e91a350702cf3b87d0c2d2fb4ba57f",
                },
              ],
              orderType: 0,
              startTime: "0",
              endTime: "9999999999",
              zoneHash: ethers.ZeroHash,
              salt: "1",
              conduitKey: ethers.ZeroHash,
              totalOriginalConsiderationItems: "1",
            },
            signature: "0x",
          },
          fulfillerConduitKey: ethers.ZeroHash,
        },
      },
      orders: [],
    },
  } as never)
  return { sdk, wallet }
}

describe("transactions that are mined but revert", () => {
  test("fulfillOrder rejects and emits TransactionFailed, not TransactionConfirmed", async () => {
    const { sdk, wallet } = sdkWithMinedReceipt(0)
    const events: string[] = []
    sdk.addListener(EventType.TransactionConfirmed, () =>
      events.push("confirmed"),
    )
    sdk.addListener(EventType.TransactionFailed, () => events.push("failed"))

    await expect(
      sdk.fulfillOrder({
        order: {
          orderHash: "0x123",
          protocolAddress: SEAPORT,
          side: "listing",
        } as never,
        accountAddress: wallet.address,
      }),
    ).rejects.toThrow(/reverted/)
    expect(events).toEqual(["failed"])
  })

  test("fulfillOrder still resolves with the hash when the transaction succeeds", async () => {
    const { sdk, wallet } = sdkWithMinedReceipt(1)
    await expect(
      sdk.fulfillOrder({
        order: {
          orderHash: "0x123",
          protocolAddress: SEAPORT,
          side: "listing",
        } as never,
        accountAddress: wallet.address,
      }),
    ).resolves.toBe(TX_HASH)
  })

  test("the viem wallet's provider rejects for a reverted receipt", async () => {
    const wallet = createViemWallet({
      publicClient: {
        waitForTransactionReceipt: vi
          .fn()
          .mockResolvedValue({ transactionHash: TX_HASH, status: "reverted" }),
      } as never,
    })
    await expect(wallet.provider.waitForTransaction(TX_HASH)).rejects.toThrow(
      /reverted/,
    )
  })

  test("the viem wallet's provider resolves for a successful receipt", async () => {
    const wallet = createViemWallet({
      publicClient: {
        waitForTransactionReceipt: vi
          .fn()
          .mockResolvedValue({ transactionHash: TX_HASH, status: "success" }),
      } as never,
    })
    await expect(
      wallet.provider.waitForTransaction(TX_HASH),
    ).resolves.toBeUndefined()
  })
})

describe("viem transaction responses that are mined but revert", () => {
  const ACCOUNT = "0x0000000000000000000000000000000000000001"

  function viemClients(status: "success" | "reverted") {
    return {
      publicClient: {
        waitForTransactionReceipt: vi
          .fn()
          .mockResolvedValue({ transactionHash: TX_HASH, status }),
      } as never,
      walletClient: {
        account: { address: ACCOUNT },
        sendTransaction: vi.fn().mockResolvedValue(TX_HASH),
        writeContract: vi.fn().mockResolvedValue(TX_HASH),
      } as never,
    }
  }

  async function sentTransaction(status: "success" | "reverted") {
    const wallet = createViemWallet(viemClients(status))
    if (!("signer" in wallet)) {
      throw new Error("expected the viem wallet to expose a signer")
    }
    return wallet.signer.sendTransaction({ to: SEAPORT, data: "0x" })
  }

  async function writtenContract(status: "success" | "reverted") {
    const caller = createViemContractCaller(viemClients(status))
    return caller.writeContract({
      address: SEAPORT,
      abi: [],
      functionName: "approve",
      args: [],
    })
  }

  test("signer.sendTransaction().wait() rejects for a reverted receipt", async () => {
    const tx = await sentTransaction("reverted")
    await expect(tx.wait()).rejects.toThrow(`Transaction ${TX_HASH} reverted`)
  })

  test("signer.sendTransaction().wait() resolves for a successful receipt", async () => {
    const tx = await sentTransaction("success")
    await expect(tx.wait()).resolves.toBeUndefined()
  })

  test("contractCaller.writeContract().wait() rejects for a reverted receipt", async () => {
    const tx = await writtenContract("reverted")
    await expect(tx.wait()).rejects.toThrow(`Transaction ${TX_HASH} reverted`)
  })

  test("contractCaller.writeContract().wait() resolves for a successful receipt", async () => {
    const tx = await writtenContract("success")
    await expect(tx.wait()).resolves.toBeUndefined()
  })
})

describe("transfers and WETH wrapping that fail", () => {
  const ERC721 = "0x88d381e3c65221abea498c69e990d1deb7bd3863"
  const RECIPIENT = "0x0000000000000000000000000000000000000002"

  function silenceConsole() {
    vi.spyOn(console, "error").mockImplementation(() => {})
  }

  test("transfer rejects and emits TransactionFailed for a reverted receipt", async () => {
    silenceConsole()
    const { sdk, wallet } = sdkWithMinedReceipt(0)
    const events: string[] = []
    sdk.addListener(EventType.TransactionConfirmed, () =>
      events.push("confirmed"),
    )
    sdk.addListener(EventType.TransactionFailed, () => events.push("failed"))

    await expect(
      sdk.transfer({
        asset: {
          tokenAddress: ERC721,
          tokenId: "1",
          tokenStandard: TokenStandard.ERC721,
        },
        fromAddress: wallet.address,
        toAddress: RECIPIENT,
      }),
    ).rejects.toThrow(/reverted/)
    expect(events).toEqual(["failed"])
  })

  test("transfer rejects when the wallet refuses to send", async () => {
    silenceConsole()
    const { sdk, wallet } = sdkWithMinedReceipt(1)
    const rejected = new Error("user rejected transaction")
    vi.mocked(wallet.sendTransaction).mockRejectedValueOnce(rejected)

    await expect(
      sdk.transfer({
        asset: {
          tokenAddress: ERC721,
          tokenId: "1",
          tokenStandard: TokenStandard.ERC721,
        },
        fromAddress: wallet.address,
        toAddress: RECIPIENT,
      }),
    ).rejects.toBe(rejected)
  })

  test("wrapNative rejects and emits TransactionFailed for a reverted receipt", async () => {
    silenceConsole()
    const { sdk, wallet } = sdkWithMinedReceipt(0)
    const events: string[] = []
    sdk.addListener(EventType.TransactionConfirmed, () =>
      events.push("confirmed"),
    )
    sdk.addListener(EventType.TransactionFailed, () => events.push("failed"))

    await expect(
      sdk.wrapNative({ amount: "0.1", accountAddress: wallet.address }),
    ).rejects.toThrow(/reverted/)
    expect(events).toEqual(["failed"])
  })

  test("unwrapNative rejects when the wallet refuses to send", async () => {
    silenceConsole()
    const { sdk, wallet } = sdkWithMinedReceipt(1)
    const rejected = new Error("user rejected transaction")
    vi.mocked(wallet.sendTransaction).mockRejectedValueOnce(rejected)

    await expect(
      sdk.unwrapNative({ amount: "0.1", accountAddress: wallet.address }),
    ).rejects.toBe(rejected)
  })

  test("transfer, wrapNative and unwrapNative still resolve when the transaction succeeds", async () => {
    const { sdk, wallet } = sdkWithMinedReceipt(1)
    await expect(
      sdk.transfer({
        asset: {
          tokenAddress: ERC721,
          tokenId: "1",
          tokenStandard: TokenStandard.ERC721,
        },
        fromAddress: wallet.address,
        toAddress: RECIPIENT,
      }),
    ).resolves.toBeUndefined()
    await expect(
      sdk.wrapNative({ amount: "0.1", accountAddress: wallet.address }),
    ).resolves.toBeUndefined()
    await expect(
      sdk.unwrapNative({ amount: "0.1", accountAddress: wallet.address }),
    ).resolves.toBeUndefined()
    expect(wallet.sendTransaction).toHaveBeenCalledTimes(3)
  })

  test("deprecated wrapEth and unwrapWeth send the same transactions as wrapNative and unwrapNative", async () => {
    const { sdk, wallet } = sdkWithMinedReceipt(1)
    const send = vi.mocked(wallet.sendTransaction)
    const sent = () => {
      const tx = send.mock.calls.at(-1)?.[0]
      return { to: tx?.to, data: tx?.data, value: tx?.value }
    }

    await sdk.wrapNative({ amount: "0.1", accountAddress: wallet.address })
    const wrapNative = sent()
    await sdk.wrapEth({ amountInEth: "0.1", accountAddress: wallet.address })
    expect(sent()).toEqual(wrapNative)
    expect(wrapNative.value).toBe(ethers.parseEther("0.1"))

    await sdk.unwrapNative({ amount: "0.1", accountAddress: wallet.address })
    const unwrapNative = sent()
    await sdk.unwrapWeth({ amountInEth: "0.1", accountAddress: wallet.address })
    expect(sent()).toEqual(unwrapNative)
  })

  test("listeners on the deprecated WrapEth and UnwrapWeth events still fire", async () => {
    const { sdk, wallet } = sdkWithMinedReceipt(1)
    const events: string[] = []
    sdk.addListener(EventType.WrapEth, () => events.push("WrapEth"))
    sdk.addListener(EventType.UnwrapWeth, () => events.push("UnwrapWeth"))

    await sdk.wrapNative({ amount: "0.1", accountAddress: wallet.address })
    await sdk.unwrapNative({ amount: "0.1", accountAddress: wallet.address })
    expect(events).toEqual(["WrapEth", "UnwrapWeth"])
  })
})
