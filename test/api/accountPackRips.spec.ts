import { describe, expect, test, vi } from "vitest"
import { OpenSeaAPI } from "../../src/api/api"

describe("account pack rip history", () => {
  test("serializes filters and auth and camelizes the response", async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          rips: [{ price_usd: "5", ripped_at: 123 }],
          next: "next",
        }),
      ),
    )
    const api = new OpenSeaAPI({
      apiKey: "test",
      authToken: "wallet-token",
      fetch,
    })
    const result = await api.accounts.getAccountPackRips("wallet/1", {
      outcome: "sold_back",
      category: ["cards & art", "toys"],
      limit: 50,
      cursor: "a+/=&b",
    })
    const url = new URL(String(fetch.mock.calls[0][0]))
    expect(url.pathname).toBe("/api/v2/account/wallet%2F1/pack_rips")
    expect(url.searchParams.getAll("category")).toEqual(["cards & art", "toys"])
    expect(url.searchParams.get("outcome")).toBe("sold_back")
    expect(url.searchParams.get("limit")).toBe("50")
    expect(url.searchParams.get("cursor")).toBe("a+/=&b")
    expect(
      new Headers(fetch.mock.calls[0][1].headers).get("authorization"),
    ).toBe("Bearer wallet-token")
    expect(result).toEqual({
      rips: [{ priceUsd: "5", rippedAt: 123 }],
      next: "next",
    })
  })
})
