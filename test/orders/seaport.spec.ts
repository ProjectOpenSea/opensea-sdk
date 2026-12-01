import { describe, expect, test, vi } from "vitest"
import {
  orderComponentsToJson,
  orderToJson,
  toSeaportOrder,
  toSeaportOrderComponents,
  toSeaportOverrides,
} from "../../src/orders/seaport"
import type { OrderComponents } from "../../src/orders/types"
import { mockOrderComponents } from "../fixtures/orders"

describe("Orders: seaport-js boundary", () => {
  test("reads API order components into seaport-js's bigint form", () => {
    const components = toSeaportOrderComponents(mockOrderComponents)

    expect(components.startTime).toBe(0n)
    expect(components.endTime).toBe(1000000000000n)
    expect(components.totalOriginalConsiderationItems).toBe(2n)
    expect(components.counter).toBe(0n)
    expect(components.offer[0].identifierOrCriteria).toBe(123n)
    expect(components.consideration[0].startAmount).toBe(1000000000000000000n)
    expect(components.consideration[0].recipient).toBe(
      "0x3000000000000000000000000000000000000003",
    )
  })

  test("accepts numbers and bigints where SDK 14 accepted them", () => {
    const components: OrderComponents = {
      ...mockOrderComponents,
      startTime: 5,
      endTime: 10n,
      totalOriginalConsiderationItems: 2,
      counter: 3n,
    }

    expect(toSeaportOrderComponents(components)).toMatchObject({
      startTime: 5n,
      endTime: 10n,
      totalOriginalConsiderationItems: 2n,
      counter: 3n,
    })
  })

  test("writes a decimal salt from the API back as 32 byte hex", () => {
    const components = toSeaportOrderComponents({
      ...mockOrderComponents,
      salt: "255",
    })
    expect(orderComponentsToJson(components).salt).toBe(
      `0x${"00".repeat(31)}ff`,
    )
  })

  test("round-trips an order through seaport-js and back to the API's JSON shape", () => {
    const json = {
      parameters: {
        ...mockOrderComponents,
        totalOriginalConsiderationItems: "2",
        // The SDK writes the salt as 32 byte hex, the format 5.x posted, and
        // reads it back from hex or decimal.
        salt: "0x0000000000000000000000000000000000000000000000000000000000000000",
      },
      signature:
        "0x5151515151515151515151515151515151515151515151515151515151515151515151515151515151515151515151515151515151515151515151515151515151",
    }

    const roundTripped = orderToJson(toSeaportOrder(json))

    expect(roundTripped).toEqual(json)
    expect(JSON.parse(JSON.stringify(roundTripped))).toEqual(json)
    expect(
      orderComponentsToJson(toSeaportOrderComponents(json.parameters)),
    ).toEqual(json.parameters)
  })

  describe("toSeaportOverrides", () => {
    test("is undefined when there are no overrides", () => {
      expect(toSeaportOverrides(undefined)).toBeUndefined()
    })

    test("maps ethers-style gasLimit to gas and reads numbers as bigints", () => {
      expect(
        toSeaportOverrides({
          gasLimit: 300000,
          maxFeePerGas: "20",
          maxPriorityFeePerGas: 2n,
          value: "1",
          nonce: "4",
        }),
      ).toEqual({
        gas: 300000n,
        maxFeePerGas: 20n,
        maxPriorityFeePerGas: 2n,
        value: 1n,
        nonce: 4,
      })
    })

    test("falls back to gasLimit when gas is null", () => {
      expect(toSeaportOverrides({ gas: null, gasLimit: 5 })).toEqual({
        gas: 5n,
      })
    })

    test("logs the keys it drops, and logs nothing when it drops none", () => {
      const logger = vi.fn()
      toSeaportOverrides({ gasLimit: 1, accessList: [], type: 2 }, logger)
      expect(logger).toHaveBeenCalledTimes(1)
      expect(logger.mock.calls[0][0]).toContain("accessList, type")

      const quiet = vi.fn()
      toSeaportOverrides({ gasLimit: 1, value: 2n }, quiet)
      expect(quiet).not.toHaveBeenCalled()
    })

    test("prefers gas over gasLimit and drops keys seaport-js does not take", () => {
      expect(
        toSeaportOverrides({ gas: 1n, gasLimit: 2n, from: "0xabc" }),
      ).toEqual({ gas: 1n })
    })
  })
})
