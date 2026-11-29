import { ethers } from "ethers"
import { describe, expect, test, vi } from "vitest"
import { OpenSeaSDK } from "../../src"
import { createViemWallet } from "../../src/provider/viem-adapter"
import { Chain, EventType } from "../../src/types"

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
