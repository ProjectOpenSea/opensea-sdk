import { expect, test, vi } from "vitest"
import { OpenSeaAPI } from "../../src/api/api"

test("batch token lookup forwards contracts and camelizes returned tokens", async () => {
  const fetch = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        tokens: [{ address: "0xabc", usd_price: "1", image_url: null }],
      }),
    ),
  )
  const api = new OpenSeaAPI({ apiKey: "test", fetch })
  const contracts = [
    { chain: "ethereum", address: "0xabc" },
    { chain: "base", address: "missing" },
  ]
  const result = await api.tokens.getTokensBatch({ contracts })
  expect(new URL(String(fetch.mock.calls[0][0])).pathname).toBe(
    "/api/v2/tokens/batch",
  )
  expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toEqual({ contracts })
  expect(result.tokens).toEqual([
    { address: "0xabc", usdPrice: "1", imageUrl: null },
  ])
})
