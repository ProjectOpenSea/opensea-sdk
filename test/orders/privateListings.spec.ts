import type { CreateInputItem, OrderWithCounter } from "@opensea/seaport-js"
import { ItemType } from "@opensea/seaport-js"
import { zeroAddress } from "viem"
import { describe, expect, test } from "vitest"
import {
  computePrivateListingValue,
  constructPrivateListingCounterOrder,
  getPrivateListingConsiderations,
  getPrivateListingFulfillments,
} from "../../src/orders/privateListings"

const SELLER_ADDRESS = "0x1111111111111111111111111111111111111111"
const TAKER_ADDRESS = "0x2222222222222222222222222222222222222222"
const FEE_RECIPIENT = "0x3333333333333333333333333333333333333333"
const NFT_CONTRACT = "0x4444444444444444444444444444444444444444"
const WETH_ADDRESS = "0x5555555555555555555555555555555555555555"
const TOKEN_A = "0x6666666666666666666666666666666666666666"
const TOKEN_B = "0x7777777777777777777777777777777777777777"
// The same address in checksummed and lowercase form.
const TOKEN_A_CHECKSUMMED = "0xAbCdEf0000000000000000000000000000000000"
const TOKEN_A_LOWERCASE = "0xabcdef0000000000000000000000000000000000"

const createMockOrder = (
  consideration: OrderWithCounter["parameters"]["consideration"],
): OrderWithCounter => ({
  parameters: {
    offerer: SELLER_ADDRESS,
    zone: zeroAddress,
    offer: [
      {
        itemType: ItemType.ERC721,
        token: NFT_CONTRACT,
        identifierOrCriteria: 1n,
        startAmount: 1n,
        endAmount: 1n,
      },
    ],
    consideration,
    orderType: 0,
    startTime: 0n,
    endTime: 0n,
    zoneHash:
      "0x0000000000000000000000000000000000000000000000000000000000000000",
    salt: 0n,
    conduitKey:
      "0x0000000000000000000000000000000000000000000000000000000000000000",
    totalOriginalConsiderationItems: BigInt(consideration.length),
    counter: 0n,
  },
  signature: "0x",
})

describe("Orders: privateListings", () => {
  describe("computePrivateListingValue", () => {
    test("should return 0 for zero-payment private listings", () => {
      const order = createMockOrder([
        // Only NFT going to taker, no payment items
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
      ])

      const value = computePrivateListingValue(order, TAKER_ADDRESS)
      expect(value).toBe(0n)
    })

    test("should sum native currency items not going to taker", () => {
      const order = createMockOrder([
        // NFT to taker
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
        // Payment to seller (1 ETH)
        {
          itemType: ItemType.NATIVE,
          token: zeroAddress,
          identifierOrCriteria: 0n,
          startAmount: 1000000000000000000n,
          endAmount: 1000000000000000000n,
          recipient: SELLER_ADDRESS,
        },
        // Fee to fee recipient (0.1 ETH)
        {
          itemType: ItemType.NATIVE,
          token: zeroAddress,
          identifierOrCriteria: 0n,
          startAmount: 100000000000000000n,
          endAmount: 100000000000000000n,
          recipient: FEE_RECIPIENT,
        },
      ])

      const value = computePrivateListingValue(order, TAKER_ADDRESS)
      // 1 ETH + 0.1 ETH = 1.1 ETH
      expect(value).toBe(1100000000000000000n)
    })

    test("should ignore ERC20 currency items", () => {
      const order = createMockOrder([
        // NFT to taker
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
        // WETH payment to seller (should be ignored)
        {
          itemType: ItemType.ERC20,
          token: WETH_ADDRESS,
          identifierOrCriteria: 0n,
          startAmount: 1000000000000000000n,
          endAmount: 1000000000000000000n,
          recipient: SELLER_ADDRESS,
        },
      ])

      const value = computePrivateListingValue(order, TAKER_ADDRESS)
      expect(value).toBe(0n)
    })

    test("should handle mixed native and ERC20 payments", () => {
      const order = createMockOrder([
        // NFT to taker
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
        // Native payment to seller (0.5 ETH)
        {
          itemType: ItemType.NATIVE,
          token: zeroAddress,
          identifierOrCriteria: 0n,
          startAmount: 500000000000000000n,
          endAmount: 500000000000000000n,
          recipient: SELLER_ADDRESS,
        },
        // WETH payment (should be ignored)
        {
          itemType: ItemType.ERC20,
          token: WETH_ADDRESS,
          identifierOrCriteria: 0n,
          startAmount: 500000000000000000n,
          endAmount: 500000000000000000n,
          recipient: SELLER_ADDRESS,
        },
      ])

      const value = computePrivateListingValue(order, TAKER_ADDRESS)
      // Only native ETH counts
      expect(value).toBe(500000000000000000n)
    })
  })

  describe("constructPrivateListingCounterOrder", () => {
    test("should return empty offer for zero-payment private listings", () => {
      const order = createMockOrder([
        // Only NFT going to taker
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
      ])

      const counterOrder = constructPrivateListingCounterOrder(
        order,
        TAKER_ADDRESS,
      )

      expect(counterOrder.parameters.offer).toEqual([])
      expect(counterOrder.parameters.consideration).toEqual([])
      expect(counterOrder.parameters.offerer).toBe(TAKER_ADDRESS)
    })

    test("should aggregate payment items into single offer", () => {
      const order = createMockOrder([
        // NFT to taker
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
        // Payment to seller
        {
          itemType: ItemType.NATIVE,
          token: zeroAddress,
          identifierOrCriteria: 0n,
          startAmount: 1000000000000000000n,
          endAmount: 1000000000000000000n,
          recipient: SELLER_ADDRESS,
        },
        // Fee to fee recipient
        {
          itemType: ItemType.NATIVE,
          token: zeroAddress,
          identifierOrCriteria: 0n,
          startAmount: 100000000000000000n,
          endAmount: 100000000000000000n,
          recipient: FEE_RECIPIENT,
        },
      ])

      const counterOrder = constructPrivateListingCounterOrder(
        order,
        TAKER_ADDRESS,
      )

      expect(counterOrder.parameters.offer).toHaveLength(1)
      expect(counterOrder.parameters.offer[0].itemType).toBe(ItemType.NATIVE)
      expect(counterOrder.parameters.offer[0].startAmount).toBe(
        1100000000000000000n,
      )
      expect(counterOrder.parameters.offer[0].endAmount).toBe(
        1100000000000000000n,
      )
    })

    test("should throw if payment items contain non-currency items", () => {
      const order = createMockOrder([
        // NFT to taker
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
        // Another NFT to seller (invalid)
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 2n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: SELLER_ADDRESS,
        },
      ])

      expect(() =>
        constructPrivateListingCounterOrder(order, TAKER_ADDRESS),
      ).toThrow("did not contain only currency items")
    })

    test("should throw if payment items have mixed currency types", () => {
      const order = createMockOrder([
        // NFT to taker
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
        // ETH to seller
        {
          itemType: ItemType.NATIVE,
          token: zeroAddress,
          identifierOrCriteria: 0n,
          startAmount: 500000000000000000n,
          endAmount: 500000000000000000n,
          recipient: SELLER_ADDRESS,
        },
        // WETH to fee recipient (different currency type)
        {
          itemType: ItemType.ERC20,
          token: WETH_ADDRESS,
          identifierOrCriteria: 0n,
          startAmount: 100000000000000000n,
          endAmount: 100000000000000000n,
          recipient: FEE_RECIPIENT,
        },
      ])

      expect(() =>
        constructPrivateListingCounterOrder(order, TAKER_ADDRESS),
      ).toThrow("Not all currency items were the same")
    })

    test("should throw if ERC20 payment items reference different tokens", () => {
      // Without the token check these two are summed into a single 120 TOKEN_A
      // offer item, and Seaport rejects the match onchain instead.
      const order = createMockOrder([
        // NFT to taker
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
        // TOKEN_A payment to seller
        {
          itemType: ItemType.ERC20,
          token: TOKEN_A,
          identifierOrCriteria: 0n,
          startAmount: 100n,
          endAmount: 100n,
          recipient: SELLER_ADDRESS,
        },
        // TOKEN_B payment to fee recipient
        {
          itemType: ItemType.ERC20,
          token: TOKEN_B,
          identifierOrCriteria: 0n,
          startAmount: 20n,
          endAmount: 20n,
          recipient: FEE_RECIPIENT,
        },
      ])

      expect(() =>
        constructPrivateListingCounterOrder(order, TAKER_ADDRESS),
      ).toThrow("payment items must all use the same token")
    })

    test("should not treat differently-cased identical ERC20 tokens as different currencies", () => {
      const order = createMockOrder([
        // NFT to taker
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
        // TOKEN_A checksummed, payment to seller
        {
          itemType: ItemType.ERC20,
          token: TOKEN_A_CHECKSUMMED,
          identifierOrCriteria: 0n,
          startAmount: 100n,
          endAmount: 100n,
          recipient: SELLER_ADDRESS,
        },
        // Same token lowercased, payment to fee recipient
        {
          itemType: ItemType.ERC20,
          token: TOKEN_A_LOWERCASE,
          identifierOrCriteria: 0n,
          startAmount: 20n,
          endAmount: 20n,
          recipient: FEE_RECIPIENT,
        },
      ])

      const counterOrder = constructPrivateListingCounterOrder(
        order,
        TAKER_ADDRESS,
      )

      expect(counterOrder.parameters.offer).toHaveLength(1)
      expect(counterOrder.parameters.offer[0].itemType).toBe(ItemType.ERC20)
      expect(counterOrder.parameters.offer[0].token).toBe(TOKEN_A_CHECKSUMMED)
      expect(counterOrder.parameters.offer[0].startAmount).toBe(120n)
      expect(counterOrder.parameters.offer[0].endAmount).toBe(120n)
    })

    test("should still aggregate multiple payment items in the same token", () => {
      const order = createMockOrder([
        // NFT to taker
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
        // WETH to seller
        {
          itemType: ItemType.ERC20,
          token: WETH_ADDRESS,
          identifierOrCriteria: 0n,
          startAmount: 900000000000000000n,
          endAmount: 900000000000000000n,
          recipient: SELLER_ADDRESS,
        },
        // WETH fee
        {
          itemType: ItemType.ERC20,
          token: WETH_ADDRESS,
          identifierOrCriteria: 0n,
          startAmount: 100000000000000000n,
          endAmount: 100000000000000000n,
          recipient: FEE_RECIPIENT,
        },
      ])

      const counterOrder = constructPrivateListingCounterOrder(
        order,
        TAKER_ADDRESS,
      )

      expect(counterOrder.parameters.offer).toHaveLength(1)
      expect(counterOrder.parameters.offer[0].token).toBe(WETH_ADDRESS)
      expect(counterOrder.parameters.offer[0].startAmount).toBe(
        1000000000000000000n,
      )
    })
  })

  describe("getPrivateListingConsiderations", () => {
    test("stamps the private-sale recipient onto every offer item, preserving order and fields", () => {
      const offer: CreateInputItem[] = [
        { itemType: ItemType.ERC721, token: NFT_CONTRACT, identifier: 1n },
        {
          itemType: ItemType.ERC1155,
          token: NFT_CONTRACT,
          identifier: 2n,
          amount: 5n,
        },
      ]

      expect(getPrivateListingConsiderations(offer, TAKER_ADDRESS)).toEqual([
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifier: 1n,
          recipient: TAKER_ADDRESS,
        },
        {
          itemType: ItemType.ERC1155,
          token: NFT_CONTRACT,
          identifier: 2n,
          amount: 5n,
          recipient: TAKER_ADDRESS,
        },
      ])
    })

    test("returns an empty array for an empty offer", () => {
      expect(getPrivateListingConsiderations([], TAKER_ADDRESS)).toEqual([])
    })
  })

  describe("getPrivateListingFulfillments", () => {
    test("matches each offered NFT to its counterpart and routes every currency item to the counter order", () => {
      const order = createMockOrder([
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
        {
          itemType: ItemType.NATIVE,
          token: zeroAddress,
          identifierOrCriteria: 0n,
          startAmount: 1000000000000000000n,
          endAmount: 1000000000000000000n,
          recipient: SELLER_ADDRESS,
        },
        {
          itemType: ItemType.NATIVE,
          token: zeroAddress,
          identifierOrCriteria: 0n,
          startAmount: 100000000000000000n,
          endAmount: 100000000000000000n,
          recipient: FEE_RECIPIENT,
        },
      ])

      expect(getPrivateListingFulfillments(order)).toEqual([
        // The offered NFT against the consideration item going to the taker.
        {
          offerComponents: [{ orderIndex: 0n, itemIndex: 0n }],
          considerationComponents: [{ orderIndex: 0n, itemIndex: 0n }],
        },
        // Payment and fee both come from the counter order's single offer item.
        {
          offerComponents: [{ orderIndex: 1n, itemIndex: 0n }],
          considerationComponents: [{ orderIndex: 0n, itemIndex: 1n }],
        },
        {
          offerComponents: [{ orderIndex: 1n, itemIndex: 0n }],
          considerationComponents: [{ orderIndex: 0n, itemIndex: 2n }],
        },
      ])
    })

    test("skips non-currency consideration items, leaving only the NFT fulfillment", () => {
      const order = createMockOrder([
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 1n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
      ])

      expect(getPrivateListingFulfillments(order)).toEqual([
        {
          offerComponents: [{ orderIndex: 0n, itemIndex: 0n }],
          considerationComponents: [{ orderIndex: 0n, itemIndex: 0n }],
        },
      ])
    })

    test("throws when an offered NFT has no matching consideration item", () => {
      // The consideration NFT carries a different identifier than the offered one.
      const order = createMockOrder([
        {
          itemType: ItemType.ERC721,
          token: NFT_CONTRACT,
          identifierOrCriteria: 999n,
          startAmount: 1n,
          endAmount: 1n,
          recipient: TAKER_ADDRESS,
        },
      ])

      expect(() => getPrivateListingFulfillments(order)).toThrow(
        "Could not find matching offer item in the consideration",
      )
    })
  })
})
