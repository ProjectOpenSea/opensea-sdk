import { afterEach, describe, expect, it, vi } from "vitest"
import { OpenSeaAPI } from "../../src/api/api"

function mockGet(body: unknown) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json(body))
}

afterEach(() => vi.restoreAllMocks())

describe("trader and NFT position reads", () => {
  it("sends trader paging options and preserves exact USD decimals", async () => {
    const fetch = mockGet({
      traders: [
        { rank: 9, total_pnl_usd: "123456789.0123456789", invested_usd: null },
      ],
      next: "next-page",
    })
    const api = new OpenSeaAPI({ apiKey: "test-key" })

    const response = await api.tokens.getTraderLeaderboard({
      timeframe: "one_day",
      limit: 5,
      cursor: "rank+8=",
    })

    const url = new URL(String(fetch.mock.calls[0][0]))
    expect(url.pathname).toBe("/api/v2/traders")
    expect(Object.fromEntries(url.searchParams)).toEqual({
      timeframe: "one_day",
      limit: "5",
      cursor: "rank+8=",
    })
    expect(response).toEqual({
      traders: [
        { rank: 9, totalPnlUsd: "123456789.0123456789", investedUsd: null },
      ],
      next: "next-page",
    })
  })

  it("sends the wallet token and position filters through the shared GET client", async () => {
    const fetch = mockGet({
      positions: [
        {
          item: { chain: "ethereum", contract: "0xabc", identifier: "1" },
          state: "OPEN",
          quantity: "2",
          cost_basis_usd: null,
          position_value_usd: "12.7300",
        },
      ],
      next: null,
    })
    const api = new OpenSeaAPI({
      apiKey: "test-key",
      authToken: "wallet-token",
    })

    const response = await api.accounts.getNftPositions("MixedCaseWallet", {
      state: "OPEN",
      sortBy: "HIGHEST_PNL",
      chains: ["ethereum", "base"],
      cursor: "page+1=",
      limit: 2,
    })

    const [input, init] = fetch.mock.calls[0]
    const url = new URL(String(input))
    const headers = new Headers(init?.headers)
    expect(headers.get("X-API-KEY")).toBe("test-key")
    expect(headers.get("Authorization")).toBe("Bearer wallet-token")
    expect(url.pathname).toBe("/api/v2/account/MixedCaseWallet/nft_positions")
    expect(url.searchParams.get("state")).toBe("OPEN")
    expect(url.searchParams.get("sort_by")).toBe("HIGHEST_PNL")
    expect(url.searchParams.getAll("chains")).toEqual(["ethereum", "base"])
    expect(url.searchParams.get("cursor")).toBe("page+1=")
    expect(url.searchParams.get("limit")).toBe("2")
    expect(response.positions[0]).toMatchObject({
      quantity: "2",
      costBasisUsd: null,
      positionValueUsd: "12.7300",
    })
  })
})
