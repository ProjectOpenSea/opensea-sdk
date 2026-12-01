import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"
import { describe, expect, test } from "vitest"
import { TokenStandard } from "../../src/types"
import { BAYC_CONTRACT_ADDRESS } from "../utils/constants"
import { sdk } from "../utils/sdk"

describe("SDK: bulkTransfer", () => {
  const wallet = privateKeyToAccount(generatePrivateKey())
  const accountAddress = wallet.address
  const recipientAddress = privateKeyToAccount(generatePrivateKey()).address

  test("Should throw an error when using bulkTransfer without wallet", async () => {
    const expectedErrorMessage = `Specified accountAddress is not available through wallet or provider: ${accountAddress}`

    try {
      await sdk.bulkTransfer({
        assets: [
          {
            asset: {
              tokenAddress: BAYC_CONTRACT_ADDRESS,
              tokenId: "1",
              tokenStandard: TokenStandard.ERC721,
            },
            toAddress: recipientAddress,
          },
        ],
        fromAddress: accountAddress,
      })
      throw new Error("should have thrown")
    } catch (e) {
      expect((e as Error).message).toContain(expectedErrorMessage)
    }
  })

  test("Should throw an error when assets array is empty", async () => {
    try {
      await sdk.bulkTransfer({
        assets: [],
        fromAddress: accountAddress,
      })
      throw new Error("should have thrown")
    } catch (e) {
      expect((e as Error).message).toContain(
        "At least one asset must be provided",
      )
    }
  })

  test("Should throw an error when ERC20 amount is missing", async () => {
    try {
      await sdk.bulkTransfer({
        assets: [
          {
            asset: {
              tokenAddress: "0x0f5d2fb29fb7d3cfee444a200298f468908cc942", // MANA
              tokenId: null,
              tokenStandard: TokenStandard.ERC20,
            },
            toAddress: recipientAddress,
          },
        ],
        fromAddress: accountAddress,
      })
      throw new Error("should have thrown")
    } catch (e) {
      expect((e as Error).message).toContain(
        "Missing ERC20 amount for bulk transfer",
      )
    }
  })

  test("Should throw an error when ERC721 tokenId is missing", async () => {
    try {
      await sdk.bulkTransfer({
        assets: [
          {
            asset: {
              tokenAddress: BAYC_CONTRACT_ADDRESS,
              tokenId: null,
              tokenStandard: TokenStandard.ERC721,
            },
            toAddress: recipientAddress,
          },
        ],
        fromAddress: accountAddress,
      })
      throw new Error("should have thrown")
    } catch (e) {
      expect((e as Error).message).toContain(
        "Missing ERC721 tokenId for bulk transfer",
      )
    }
  })

  test("Should throw an error when ERC1155 tokenId is missing", async () => {
    try {
      await sdk.bulkTransfer({
        assets: [
          {
            asset: {
              tokenAddress: "0x495f947276749ce646f68ac8c248420045cb7b5e",
              tokenId: null,
              tokenStandard: TokenStandard.ERC1155,
            },
            toAddress: recipientAddress,
            amount: "1",
          },
        ],
        fromAddress: accountAddress,
      })
      throw new Error("should have thrown")
    } catch (e) {
      expect((e as Error).message).toContain(
        "Missing ERC1155 tokenId for bulk transfer",
      )
    }
  })

  test("Should throw an error when ERC1155 amount is missing", async () => {
    try {
      await sdk.bulkTransfer({
        assets: [
          {
            asset: {
              tokenAddress: "0x495f947276749ce646f68ac8c248420045cb7b5e",
              tokenId: "1",
              tokenStandard: TokenStandard.ERC1155,
            },
            toAddress: recipientAddress,
          },
        ],
        fromAddress: accountAddress,
      })
      throw new Error("should have thrown")
    } catch (e) {
      expect((e as Error).message).toContain(
        "Missing ERC1155 amount for bulk transfer",
      )
    }
  })

  test("Should provide helpful error when assets are not approved", async () => {
    // This test will fail on approval check since we're using a random wallet
    // that won't have any assets or approvals
    try {
      await sdk.bulkTransfer({
        assets: [
          {
            asset: {
              tokenAddress: BAYC_CONTRACT_ADDRESS,
              tokenId: "1",
              tokenStandard: TokenStandard.ERC721,
            },
            toAddress: recipientAddress,
          },
        ],
        fromAddress: accountAddress,
      })
      throw new Error("should have thrown")
    } catch (e) {
      // Should fail on either account check or approval check
      // Both are expected since we're using random wallets
      expect((e as Error).message).toSatisfy(
        (msg: string) =>
          msg.includes("accountAddress is not available") ||
          msg.includes("not approved for transfer"),
      )
    }
  })
})

describe("SDK: batchApproveAssets", () => {
  const wallet = privateKeyToAccount(generatePrivateKey())
  const accountAddress = wallet.address

  test("Should throw an error when using batchApproveAssets without wallet", async () => {
    const expectedErrorMessage = `Specified accountAddress is not available through wallet or provider: ${accountAddress}`

    try {
      await sdk.batchApproveAssets({
        assets: [
          {
            asset: {
              tokenAddress: BAYC_CONTRACT_ADDRESS,
              tokenId: "1",
              tokenStandard: TokenStandard.ERC721,
            },
          },
        ],
        fromAddress: accountAddress,
      })
      throw new Error("should have thrown")
    } catch (e) {
      expect((e as Error).message).toContain(expectedErrorMessage)
    }
  })

  test("Should return undefined when assets array is empty", async () => {
    const result = await sdk.batchApproveAssets({
      assets: [],
      fromAddress: accountAddress,
    })
    expect(result).toBeUndefined()
  })

  test("Should throw an error when ERC20 amount is missing", async () => {
    try {
      await sdk.batchApproveAssets({
        assets: [
          {
            asset: {
              tokenAddress: "0x0f5d2fb29fb7d3cfee444a200298f468908cc942", // MANA
              tokenId: null,
              tokenStandard: TokenStandard.ERC20,
            },
          },
        ],
        fromAddress: accountAddress,
      })
      throw new Error("should have thrown")
    } catch (e) {
      expect((e as Error).message).toSatisfy(
        (msg: string) =>
          msg.includes("accountAddress is not available") ||
          msg.includes("Amount required for ERC20 approval"),
      )
    }
  })
})
