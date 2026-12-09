import { describe, expect, test, vi } from "vitest"
import { OpenSeaAPI } from "../../src/api/api"

describe("pack pulls and API key info", () => {
  test("serializes filters and cursor, and camelizes the response", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ pulls: [], next: "next-page" })),
      )
    const api = new OpenSeaAPI({ apiKey: "test", fetch })
    const result = await api.nfts.getPackPulls({
      window: "week",
      packId: "pack 1",
      category: ["cards", "art"],
      limit: 3,
      cursor: "previous",
    })
    const url = new URL(String(fetch.mock.calls[0][0]))
    expect(url.pathname).toBe("/api/v2/packs/pulls")
    expect(url.searchParams.get("pack_id")).toBe("pack 1")
    expect(url.searchParams.getAll("category")).toEqual(["cards", "art"])
    expect(url.searchParams.get("window")).toBe("week")
    expect(url.searchParams.get("limit")).toBe("3")
    expect(url.searchParams.get("cursor")).toBe("previous")
    expect(result).toEqual({ pulls: [], next: "next-page" })
  })

  test("returns camelized key information through the authenticated client", async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          expires_at: "2026-12-31T00:00:00Z",
          rate_limits: { read: "600/h" },
        }),
      ),
    )
    const api = new OpenSeaAPI({ apiKey: "test", fetch })
    const result = await api.keyInfo.getApiKeyInfo()
    expect(new URL(String(fetch.mock.calls[0][0])).pathname).toBe(
      "/api/v2/auth/keys/info",
    )
    expect(new Headers(fetch.mock.calls[0][1].headers).get("x-api-key")).toBe(
      "test",
    )
    expect(result).toEqual({
      expiresAt: "2026-12-31T00:00:00Z",
      rateLimits: { read: "600/h" },
    })
  })
})
