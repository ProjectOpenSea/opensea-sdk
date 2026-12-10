import { afterEach, describe, expect, test, vi } from "vitest"
import { OpenSeaAPI } from "../../src/api/api"

describe("API: OrdersAPI.getDurationLimits", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  test("sends order_type and camelizes the response", async () => {
    const fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          min_duration_seconds: 3600,
          max_duration_seconds: 15552000,
          preset_durations_seconds: [3600, 10800, 86400],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    )
    const api = new OpenSeaAPI({ apiKey: "key" })

    const limits = await api.orders.getDurationLimits("item_offer")

    expect(limits).toEqual({
      minDurationSeconds: 3600,
      maxDurationSeconds: 15552000,
      presetDurationsSeconds: [3600, 10800, 86400],
    })
    const url = new URL(String(fetchStub.mock.calls[0][0]))
    expect(url.pathname).toBe("/api/v2/orders/duration_limits")
    expect([...url.searchParams.entries()]).toEqual([
      ["order_type", "item_offer"],
    ])
  })
})
