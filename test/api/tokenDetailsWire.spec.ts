import { expect, test, vi } from "vitest"
import { OpenSeaAPI } from "../../src/api/api"

test("token details camelize generated response fields through the fetcher", async () => {
  const fetch = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        address: "0x123",
        chain: "ethereum",
        decimals: 18,
        name: "Token",
        symbol: "TKN",
        opensea_url: "https://opensea.io",
        usd_price: "1",
        image_url: null,
        description_source: "TOKEN_METADATA",
        holders_count: 5,
      }),
    ),
  )
  const api = new OpenSeaAPI({ apiKey: "test", fetch })
  const result = await api.tokens.getToken("ethereum", "0x123")
  expect(result.imageUrl).toBeNull()
  expect(result.descriptionSource).toBe("TOKEN_METADATA")
  expect(result.holdersCount).toBe(5)
})
