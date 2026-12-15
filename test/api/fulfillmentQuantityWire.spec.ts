import { expect, test, vi } from "vitest"
import { OpenSeaAPI } from "../../src/api/api"
import { OrderSide } from "../../src/types"

test.each([
  [OrderSide.LISTING, "listings"],
  [OrderSide.OFFER, "offers"],
])("serializes %s fulfillment quantity as an integer", async (side, path) => {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({})))
  const api = new OpenSeaAPI({ apiKey: "test", fetch })
  await api.orders.generateFulfillmentData(
    "0xfulfiller",
    "0xhash",
    "0xprotocol",
    side,
    undefined,
    undefined,
    "5",
  )
  expect(new URL(String(fetch.mock.calls[0][0])).pathname).toBe(
    `/api/v2/${path}/fulfillment_data`,
  )
  expect(JSON.parse(String(fetch.mock.calls[0][1].body)).units_to_fill).toBe(5)
})

test.each([
  "0",
  "-1",
  "1.5",
  "",
  "9007199254740992",
])("rejects unsafe fulfillment quantity %s before sending", async quantity => {
  const fetch = vi.fn()
  const api = new OpenSeaAPI({ apiKey: "test", fetch })
  await expect(
    api.orders.generateFulfillmentData(
      "0xfulfiller",
      "0xhash",
      "0xprotocol",
      OrderSide.LISTING,
      undefined,
      undefined,
      quantity,
    ),
  ).rejects.toThrow("unitsToFill must be a positive safe integer")
  expect(fetch).not.toHaveBeenCalled()
})
