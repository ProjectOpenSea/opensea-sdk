import { afterEach, describe, expect, test, vi } from "vitest"
import { OpenSeaAPI } from "../../src/api/api"

function respond(value: unknown) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async () => new Response(JSON.stringify(value), { status: 200 }),
    )
}

function query(fetch: ReturnType<typeof respond>, index = 0) {
  return new URL(String(fetch.mock.calls[index][0])).searchParams
}

afterEach(() => vi.restoreAllMocks())

describe("existing REST discovery options", () => {
  test("collection filters preserve positional arguments, false and zero", async () => {
    const fetch = respond({ nfts: [], next: null })
    const api = new OpenSeaAPI({ apiKey: "test" })
    const ranges = '[{"traitType":"Level","min":0,"max":10}]'
    await api.nfts.getNFTsByCollection(
      "cards",
      25,
      "cursor",
      [{ traitType: "Color", value: "Red" }],
      false,
      {
        isListed: false,
        priceMin: 0,
        priceMax: 2.5,
        rarityMin: 1,
        rarityMax: 50,
        sortBy: "rarity",
        sortDirection: "asc",
        numericTraits: ranges,
      },
    )
    expect(Object.fromEntries(query(fetch))).toEqual({
      limit: "25",
      next: "cursor",
      traits: '[{"traitType":"Color","value":"Red"}]',
      has_agent_binding: "false",
      is_listed: "false",
      price_min: "0",
      price_max: "2.5",
      rarity_min: "1",
      rarity_max: "50",
      sort_by: "rarity",
      sort_direction: "asc",
      numeric_traits: ranges,
    })
    await api.nfts.getNFTsByCollection("cards")
    expect([...query(fetch, 1)]).toEqual([])
  })

  test("history, depth, catalog and wallets remain opt-in", async () => {
    const fetch = respond({ social_media_accounts: [] })
    const api = new OpenSeaAPI({ apiKey: "test" })
    await api.collections.getCollectionStats("cards", {
      volumeTimeframe: "seven_days",
    })
    await api.collections.getCollectionOfferAggregates("cards", {
      includeDepth: true,
    })
    await api.nfts.getNFTsByGroup("trading_cards", { includeCatalog: true })
    await api.accounts.getAccount("MixedCaseWallet", { include: ["wallets"] })
    expect(query(fetch, 0).get("volume_timeframe")).toBe("seven_days")
    expect(query(fetch, 1).get("include_depth")).toBe("true")
    expect(query(fetch, 2).get("include_catalog")).toBe("true")
    expect(query(fetch, 3).getAll("include")).toEqual(["wallets"])
    expect(new URL(String(fetch.mock.calls[3][0])).pathname).toBe(
      "/api/v2/accounts/MixedCaseWallet",
    )
    await api.collections.getCollectionStats("cards")
    await api.collections.getCollectionOfferAggregates("cards")
    await api.nfts.getNFTsByGroup("trading_cards")
    await api.accounts.getAccount("MixedCaseWallet")
    for (const index of [4, 5, 6, 7])
      expect([...query(fetch, index)]).toEqual([])
  })

  test("collection analytics keep cursor and owner filters and camelize nested prices", async () => {
    const price = { chain: "ethereum", token_unit: 1, usd_price: "1000.01" }
    const fetch = respond({})
    const reply = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200 })
    fetch
      .mockResolvedValueOnce(
        reply({
          offer_aggregates: [
            {
              offer_price: price,
              total_value: price,
              bidders: [],
              total_offers: 1,
            },
          ],
          depth: {
            listings: [
              {
                price: {
                  token: {
                    chain: "ethereum",
                    contract_address: "0xabc",
                    unit: "1",
                  },
                },
                quantity: 2,
              },
            ],
            offers: [],
          },
          next: "next-page",
        }),
      )
      .mockResolvedValueOnce(
        reply({
          holders: [
            { address: "MixedCaseOwner", quantity: 1, percentage: 0.2 },
          ],
        }),
      )
      .mockResolvedValueOnce(
        reply({
          floor_prices: [{ time: 1, token_unit: null, usd_price: "1000.01" }],
        }),
      )
    const api = new OpenSeaAPI({ apiKey: "test" })
    const offers = await api.collections.getCollectionOfferAggregates(
      "cards/1",
      { cursor: "a+/=&b", limit: 10, sortDirection: "asc", includeDepth: true },
    )
    const holders = await api.collections.getCollectionHolders("cards/1", {
      cursor: "a+/=&b",
      limit: 10,
      sortDirection: "desc",
      ownedBy: "MixedCaseOwner",
    })
    const floors = await api.collections.getCollectionFloorPrices("cards/1", {
      timeframe: "all_time",
      resolution: 25,
    })
    await api.collections.getCollectionOfferAggregates("cards/1", {
      includeDepth: false,
    })
    expect(
      fetch.mock.calls.map(([url]) => new URL(String(url)).pathname),
    ).toEqual([
      "/api/v2/collections/cards%2F1/offer_aggregates",
      "/api/v2/collections/cards%2F1/holders",
      "/api/v2/collections/cards%2F1/floor_prices",
      "/api/v2/collections/cards%2F1/offer_aggregates",
    ])
    expect(Object.fromEntries(query(fetch, 0))).toEqual({
      cursor: "a+/=&b",
      limit: "10",
      sort_direction: "asc",
      include_depth: "true",
    })
    expect(Object.fromEntries(query(fetch, 1))).toEqual({
      cursor: "a+/=&b",
      limit: "10",
      sort_direction: "desc",
      owned_by: "MixedCaseOwner",
    })
    expect(Object.fromEntries(query(fetch, 2))).toEqual({
      timeframe: "all_time",
      resolution: "25",
    })
    expect(Object.fromEntries(query(fetch, 3))).toEqual({
      include_depth: "false",
    })
    expect(offers.next).toBe("next-page")
    expect(offers.offerAggregates[0].offerPrice.usdPrice).toBe("1000.01")
    expect(offers.depth?.listings[0].price.token).toEqual({
      chain: "ethereum",
      contractAddress: "0xabc",
      unit: "1",
    })
    expect(holders.holders[0].address).toBe("MixedCaseOwner")
    expect(floors.floorPrices[0]).toEqual({
      time: 1,
      tokenUnit: null,
      usdPrice: "1000.01",
    })
  })

  test("scoped collection edits send nested wire keys and preserve explicit clears", async () => {
    const fetch = respond({ success: true })
    const { walletAuth } = new OpenSeaAPI({
      apiKey: "test",
      authToken: "test-token",
    })
    await expect(
      walletAuth.modifyCollection("cards/1", {
        externalUrl: "",
        buyerSideCreatorFeeEnabled: false,
        creatorFees: [{ address: "0xabc", basisPoints: 50 }],
      }),
    ).resolves.toEqual({ success: true })
    await expect(
      walletAuth.updateCollectionMetadata("cards/1", {
        about: { previewMedia: [] },
        overview: { modules: {} },
        logoImageToken: "image-token",
      }),
    ).resolves.toEqual({ success: true })
    await expect(
      walletAuth.setCollectionVisibility("cards/1", { hidden: false }),
    ).resolves.toEqual({ success: true })
    expect(
      fetch.mock.calls.map(([url, request]) => ({
        path: new URL(String(url)).pathname,
        method: request?.method,
        apiKey: new Headers(request?.headers).get("x-api-key"),
        authorization: new Headers(request?.headers).get("authorization"),
        body: JSON.parse(String(request?.body)),
      })),
    ).toEqual([
      {
        path: "/api/v2/collections/cards%2F1",
        method: "PATCH",
        apiKey: "test",
        authorization: "Bearer test-token",
        body: {
          external_url: "",
          buyer_side_creator_fee_enabled: false,
          creator_fees: [{ address: "0xabc", basis_points: 50 }],
        },
      },
      {
        path: "/api/v2/collections/cards%2F1/metadata",
        method: "PATCH",
        apiKey: "test",
        authorization: "Bearer test-token",
        body: {
          about: { preview_media: [] },
          overview: { modules: {} },
          logo_image_token: "image-token",
        },
      },
      {
        path: "/api/v2/collections/cards%2F1/visibility",
        method: "PATCH",
        apiKey: "test",
        authorization: "Bearer test-token",
        body: { hidden: false },
      },
    ])
  })

  test("collection P&L stays decimal strings with unknown basis preserved", async () => {
    respond({
      collections: [
        {
          cost_basis_usd: "123456789.123456789",
          profit_loss_usd: null,
          profit_loss_percent: null,
          known_basis_quantity: 0,
          cost_basis_coverage: "NONE",
          valuation_method: "COLLECTION_TOP_OFFER",
        },
      ],
      next: null,
    })
    const api = new OpenSeaAPI({ apiKey: "test" })
    const result = await api.accounts.getProfileCollections("0xabc")
    expect(result.collections[0]).toMatchObject({
      costBasisUsd: "123456789.123456789",
      profitLossUsd: null,
      profitLossPercent: null,
      knownBasisQuantity: 0,
    })
  })
})
