import { describe, expect, test, vi } from "vitest"
import { OpenSeaAPI } from "../../src/api/api"
import { mockOrderComponents } from "../fixtures/orders"

describe("order post wire format", () => {
  test("criteria offer serializes numeric fields while preserving criteria", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("{}"))
    const api = new OpenSeaAPI({ apiKey: "test", fetch })
    const parameters = {
      ...mockOrderComponents,
      startTime: 12n,
      endTime: 34n,
      counter: 56n,
      totalOriginalConsiderationItems: 2n,
    }
    await api.offers.postCollectionOffer(
      { parameters, signature: "0xsig" },
      "collection",
      undefined,
      undefined,
      [{ type: "Color", value: "Blue" }],
      [{ type: "Level", min: 1, max: 5 }],
    )
    const body = JSON.parse(String(fetch.mock.calls[0][1].body))
    expect(body.protocol_data.parameters).toEqual({
      ...parameters,
      startTime: "12",
      endTime: "34",
      counter: "56",
      totalOriginalConsiderationItems: 2,
    })
    expect(body.criteria).toEqual({
      collection: { slug: "collection" },
      traits: [{ type: "Color", value: "Blue" }],
      numericTraits: [{ type: "Level", min: 1, max: 5 }],
    })
    expect(parameters.counter).toBe(56n)
  })

  test("criteria offer submits the criteria returned by the build endpoint", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("{}"))
    const api = new OpenSeaAPI({ apiKey: "test", fetch })
    const criteria = {
      collection: { slug: "collection" },
      contract: { address: "0xcontract" },
      traits: [{ type: "Color", value: "Blue" }],
      numericTraits: [{ type: "Level", min: 1, max: 5 }],
    }

    await api.offers.postCollectionOffer(
      { parameters: mockOrderComponents, signature: "0xsig" },
      "collection",
      undefined,
      undefined,
      undefined,
      undefined,
      criteria,
    )

    expect(JSON.parse(String(fetch.mock.calls[0][1].body)).criteria).toEqual(
      criteria,
    )
  })

  test.each([
    "",
    "  ",
    "\n\t",
  ])("criteria offer rejects blank consideration count %j before sending", async count => {
    const fetch = vi.fn()
    const api = new OpenSeaAPI({ apiKey: "test", fetch })
    await expect(
      api.offers.postCollectionOffer(
        {
          parameters: {
            ...mockOrderComponents,
            totalOriginalConsiderationItems: count,
          },
          signature: "0xsig",
        },
        "collection",
      ),
    ).rejects.toThrow("totalOriginalConsiderationItems")
    expect(fetch).not.toHaveBeenCalled()
  })

  test("criteria offer rejects invalid counts before sending", async () => {
    const fetch = vi.fn()
    const api = new OpenSeaAPI({ apiKey: "test", fetch })
    await expect(
      api.offers.postCollectionOffer(
        {
          parameters: {
            ...mockOrderComponents,
            totalOriginalConsiderationItems: 2147483648n,
          },
          signature: "0xsig",
        },
        "collection",
      ),
    ).rejects.toThrow("totalOriginalConsiderationItems")
    expect(fetch).not.toHaveBeenCalled()
  })

  test.each([
    "postListing",
    "postOffer",
  ] as const)("%s serializes numeric values according to the spec", async method => {
    const fetch = vi.fn().mockResolvedValue(new Response("{}"))
    const api = new OpenSeaAPI({ apiKey: "test", fetch })
    const parameters = {
      ...mockOrderComponents,
      startTime: 12n,
      endTime: 34,
      counter: 56n,
      totalOriginalConsiderationItems: 2n,
    }
    await api.orders[method](
      { parameters, signature: "0xsig" },
      "0x0000000000000000000000000000000000000001",
    )
    const body = JSON.parse(String(fetch.mock.calls[0][1].body))
    expect(body.parameters).toEqual({
      ...parameters,
      startTime: "12",
      endTime: "34",
      counter: "56",
      totalOriginalConsiderationItems: 2,
    })
    expect(body.protocol_address).toBe(
      "0x0000000000000000000000000000000000000001",
    )
    expect(parameters.startTime).toBe(12n)
  })

  test.each([
    "postListing",
    "postOffer",
  ] as const)("%s rejects counts outside int32 before sending", async method => {
    const fetch = vi.fn()
    const api = new OpenSeaAPI({ apiKey: "test", fetch })
    await expect(
      api.orders[method](
        {
          parameters: {
            ...mockOrderComponents,
            totalOriginalConsiderationItems: 2147483648n,
          },
          signature: "0xsig",
        },
        "0x0000000000000000000000000000000000000001",
      ),
    ).rejects.toThrow("totalOriginalConsiderationItems")
    expect(fetch).not.toHaveBeenCalled()
  })
})
