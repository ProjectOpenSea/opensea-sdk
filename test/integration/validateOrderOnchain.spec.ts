import { seaportAbi } from "@opensea/seaport-js/abi"
import { type Hex, isAddressEqual, type Log, parseEventLogs } from "viem"
import { beforeAll, describe, expect, test } from "vitest"
import { orderComponentsToJson } from "../../src/orders/seaport"
import type { OrderComponents } from "../../src/orders/types"
import type { OpenSeaSDK } from "../../src/sdk"
import { OFFER_AMOUNT } from "../utils/env"
import { requireFixtureReady } from "../utils/fixture"
import { normalizeChainName } from "../utils/runtime"
import {
  CREATE_LISTING_2_CHAIN,
  CREATE_LISTING_2_CONTRACT_ADDRESS,
  CREATE_LISTING_2_TOKEN_ID,
  getSdkForChain,
  getWalletAddress,
  hasWallet,
  LISTING_AMOUNT,
} from "../utils/setupIntegration"
import { getRandomExpiration, getRandomSalt } from "../utils/utils"

/**
 * Reads the order a validate() transaction approved from its OrderValidated
 * event, so the test can check its onchain status and cancel it.
 */
const readValidatedOrder = async (sdk: OpenSeaSDK, txHash: string) => {
  const receipt = await sdk.seaport.publicClient.getTransactionReceipt({
    hash: txHash as Hex,
  })
  expect(receipt, "validate() receipt").toBeTruthy()
  const validated = parseEventLogs({
    abi: seaportAbi,
    eventName: "OrderValidated",
    logs: receipt.logs.filter((log: Log) =>
      isAddressEqual(log.address, sdk.seaport.seaportAddress),
    ),
  })[0]
  expect(validated, "OrderValidated event").toBeTruthy()

  const { orderHash, orderParameters } = validated.args
  const counter = await sdk.seaport.getCounter(orderParameters.offerer)
  const seaportComponents = {
    ...orderParameters,
    offer: [...orderParameters.offer],
    consideration: [...orderParameters.consideration],
    counter,
  }
  expect(sdk.seaport.getOrderHash(seaportComponents)).toBe(orderHash)
  const components: OrderComponents = orderComponentsToJson(seaportComponents)
  return { orderHash, components }
}

/** Asserts the order is validated onchain, cancels it, asserts it is cancelled. */
const expectValidatedThenCancel = async (sdk: OpenSeaSDK, txHash: string) => {
  const { orderHash, components } = await readValidatedOrder(sdk, txHash)
  const statusAfterValidate = await sdk.seaport.getOrderStatus(orderHash)
  expect(statusAfterValidate.isValidated).toBe(true)
  expect(statusAfterValidate.isCancelled).toBe(false)

  await sdk.cancelOrders({
    orders: [components],
    accountAddress: getWalletAddress(),
  })
  const statusAfterCancel = await sdk.seaport.getOrderStatus(orderHash)
  expect(statusAfterCancel.isCancelled).toBe(true)
}

describe.skipIf(!hasWallet)(
  `SDK: validateOrderOnchain - ${normalizeChainName(CREATE_LISTING_2_CHAIN)}`,
  () => {
    beforeAll(requireFixtureReady)

    test("Create listing, validate onchain, then cancel", async () => {
      const sdk = getSdkForChain(CREATE_LISTING_2_CHAIN)

      const txHash = await sdk.createListingAndValidateOnchain({
        accountAddress: getWalletAddress(),
        amount: LISTING_AMOUNT,
        asset: {
          tokenAddress: CREATE_LISTING_2_CONTRACT_ADDRESS,
          tokenId: CREATE_LISTING_2_TOKEN_ID,
        },
        expirationTime: getRandomExpiration(),
        salt: getRandomSalt(),
      })

      expect(txHash).toMatch(/^0x[0-9a-fA-F]{64}$/)
      await expectValidatedThenCancel(sdk, txHash)
    }, 120_000)

    test("Create offer, validate onchain, then cancel", async () => {
      const sdk = getSdkForChain(CREATE_LISTING_2_CHAIN)

      const txHash = await sdk.createOfferAndValidateOnchain({
        accountAddress: getWalletAddress(),
        amount: +OFFER_AMOUNT,
        asset: {
          tokenAddress: CREATE_LISTING_2_CONTRACT_ADDRESS,
          tokenId: CREATE_LISTING_2_TOKEN_ID,
        },
        expirationTime: getRandomExpiration(),
        salt: getRandomSalt(),
      })

      expect(txHash).toMatch(/^0x[0-9a-fA-F]{64}$/)
      await expectValidatedThenCancel(sdk, txHash)
    }, 120_000)
  },
)
