import { describe, expect, test, vi } from "vitest"
import { Chain, type OpenSeaApiError } from "../../src"
import { OpenSeaAPI } from "../../src/api/api"
import { getOfferPaymentToken } from "../../src/utils"
import { BAYC_CONTRACT_ADDRESS } from "../utils/constants"
import { api } from "../utils/sdk"

/**
 * Helper to create a Response-like object with headers.get() method
 * for testing _parseRetryAfter which now expects native Response objects.
 */
function mockResponse(headers: Record<string, string>) {
  return {
    headers: {
      get: (key: string) => headers[key.toLowerCase()] ?? headers[key] ?? null,
    },
  }
}

describe("API", () => {
  let fetchStub: any

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    // Restore any stubs after each test
    if (fetchStub) {
      fetchStub.mockRestore()
      fetchStub = undefined
    }
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  test("swap agent controls and raw metadata survive HTTP casing conversion", async () => {
    vi.useRealTimers()
    fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          quote: {
            routes: [
              {
                from_quantity: "1000",
                to_quantity: "9007199254740993",
                min_to_quantity: null,
              },
            ],
          },
          transactions: [
            {
              chain: "solana",
              svm: {
                serialized_transaction: "unsigned-base64",
                blockhash: "blockhash",
                last_valid_block_height: 123,
                requires_jito_bundle: false,
                marketplace_fee_transfer: {
                  raw_amount: "9007199254740993",
                  recipient: "recipient",
                },
              },
            },
          ],
        }),
        { status: 200 },
      ),
    )
    const localApi = new OpenSeaAPI({ apiKey: "key" })
    const result = await localApi.tokens.getSwapQuote({
      fromChain: "solana",
      fromAddress: "native",
      toChain: "solana",
      toAddress: "mint",
      quantity: "1000",
      address: "wallet",
      singleTransactionOnly: true,
      transactionFormat: "serialized",
      computeUnitLimit: 400000,
      computeUnitPriceMicroLamports: "9007199254740993",
      jitoTipLamports: "0",
      swapProvider: "jupiter",
    })
    const url = new URL(fetchStub.mock.calls[0][0])
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      single_transaction_only: "true",
      transaction_format: "serialized",
      compute_unit_limit: "400000",
      compute_unit_price_micro_lamports: "9007199254740993",
      jito_tip_lamports: "0",
      swap_provider: "jupiter",
    })
    expect(result.quote.routes[0]).toMatchObject({
      toQuantity: "9007199254740993",
      minToQuantity: null,
    })
    expect(result.transactions[0].svm).toMatchObject({
      serializedTransaction: "unsigned-base64",
      blockhash: "blockhash",
      lastValidBlockHeight: 123,
      requiresJitoBundle: false,
      marketplaceFeeTransfer: {
        rawAmount: "9007199254740993",
        recipient: "recipient",
      },
    })
  })

  test("prepares unsigned Solana swap transactions with exact control values", async () => {
    vi.useRealTimers()
    fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          quote: {},
          transactions: [{ svm: { requires_jito_bundle: true } }],
        }),
        { status: 200 },
      ),
    )
    const localApi = new OpenSeaAPI({ apiKey: "key" })

    const response = await localApi.tokens.executeSwap({
      fromAssets: [{ chain: "solana", contract: "native", amount: "1000" }],
      toAssets: [{ chain: "solana", contract: "mint", amount: "0" }],
      address: "wallet",
      computeUnitLimit: 400000,
      computeUnitPriceMicroLamports: "0",
      jitoTipLamports: "10000",
      swapProvider: "jupiter",
      transactionFormat: "serialized",
    })

    const [url, init] = fetchStub.mock.calls[0]
    expect(url).toBe("https://api.opensea.io/api/v2/swap/execute")
    expect(init?.method).toBe("POST")
    expect(JSON.parse(String(init?.body))).toMatchObject({
      compute_unit_limit: 400000,
      compute_unit_price_micro_lamports: "0",
      jito_tip_lamports: "10000",
      swap_provider: "jupiter",
      transaction_format: "serialized",
    })
    expect(response.transactions[0].svm?.requiresJitoBundle).toBe(true)
  })

  test("API has correct base url", () => {
    expect(api.apiBaseUrl).toBe("https://api.opensea.io")
  })

  test("request supports scoped write methods and camelizes responses", async () => {
    vi.useRealTimers()
    fetchStub = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ shelf_id: "shelf-1" }), { status: 200 }),
      )
    const localApi = new OpenSeaAPI({ apiKey: "key", authToken: "jwt" })

    const result = await localApi.request<{ shelf_id: string }>(
      "PATCH",
      "/api/v2/profile/shelves/shelf-1",
      { title: "Updated" },
    )

    expect(result).toEqual({ shelfId: "shelf-1" })
    expect(fetchStub).toHaveBeenCalledWith(
      "https://api.opensea.io/api/v2/profile/shelves/shelf-1",
      expect.objectContaining({
        method: "PATCH",
        headers: expect.objectContaining({ Authorization: "Bearer jwt" }),
        body: JSON.stringify({ title: "Updated" }),
      }),
    )
  })

  test("getTraits keeps collection-authored trait keys intact", async () => {
    // The traits payload is keyed by trait name and trait value, not by field
    // name. Camelizing it renames `fur_color` to `furColor`, and the two
    // distinct values below collapse into a single `darkBrown` entry whose
    // count is wrong. The caller cannot detect this data loss.
    vi.useRealTimers()
    fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          categories: { fur_color: "string" },
          counts: { fur_color: { dark_brown: 12, darkBrown: 3 } },
        }),
        { status: 200 },
      ),
    )
    const localApi = new OpenSeaAPI({ apiKey: "key" })

    const traits = await localApi.collections.getTraits("doodles-official")

    expect(traits.categories).toEqual({ fur_color: "string" })
    expect(traits.counts.fur_color).toEqual({ dark_brown: 12, darkBrown: 3 })
  })

  test("getCollectionTraitFloors reaches the endpoint from the public surface", async () => {
    // The 12.2.0 method lived only on the private CollectionsAPI field, so the release example
    // threw on `sdk.api.collections` before making a request. Driving it from `OpenSeaAPI` with a
    // stubbed transport is what the per-sub-client tests cannot cover, because they construct
    // CollectionsAPI directly. See opensea-sdk#2007.
    vi.useRealTimers()
    fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          chain: "ethereum",
          floors: [
            {
              trait_type: "Background",
              value: "Purple",
              floor_price: 1.25,
              payment_token_symbol: "ETH",
            },
          ],
        }),
        { status: 200 },
      ),
    )
    const localApi = new OpenSeaAPI({ apiKey: "key" })

    const result =
      await localApi.collections.getCollectionTraitFloors("boredapeyachtclub")

    expect(fetchStub.mock.calls[0][0]).toBe(
      "https://api.opensea.io/api/v2/traits/boredapeyachtclub/floors",
    )
    expect(result).toEqual({
      chain: "ethereum",
      floors: [
        {
          traitType: "Background",
          value: "Purple",
          floorPrice: 1.25,
          paymentTokenSymbol: "ETH",
        },
      ],
    })
  })

  test("getCollectionTraitFloors encodes the slug into the path", async () => {
    // A slug is caller-supplied, so an unencoded `/` would re-target the request at another path.
    vi.useRealTimers()
    fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ chain: "ethereum", floors: [] }), {
        status: 200,
      }),
    )
    const localApi = new OpenSeaAPI({ apiKey: "key" })

    await localApi.collections.getCollectionTraitFloors("a/b")

    expect(fetchStub.mock.calls[0][0]).toBe(
      "https://api.opensea.io/api/v2/traits/a%2Fb/floors",
    )
  })

  test("camelizes other GET responses by default", async () => {
    // The traits opt-out must not leak into every other read.
    vi.useRealTimers()
    fetchStub = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ fur_color: "brown" }), { status: 200 }),
      )
    const localApi = new OpenSeaAPI({ apiKey: "key" })

    const result = await localApi.get<{ fur_color: string }>("/api/v2/anything")

    expect(result).toEqual({ furColor: "brown" })
  })

  test("request accepts empty successful responses", async () => {
    vi.useRealTimers()
    fetchStub = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 204 }))
    const localApi = new OpenSeaAPI({ apiKey: "key", authToken: "jwt" })

    await expect(
      localApi.request("DELETE", "/api/v2/profile/shelves/shelf-1"),
    ).resolves.toBeUndefined()
  })

  test("Includes API key in request", async () => {
    vi.useRealTimers()
    fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          address: getOfferPaymentToken(Chain.Mainnet),
          decimals: 18,
          eth_price: "1",
          name: "Wrapped Ether",
          symbol: "WETH",
          usd_price: "1",
        }),
        { status: 200 },
      ),
    )

    const oldLogger = api.logger

    // The API key is now deliberately sanitized from log output.
    // Verify the request is logged with the expected app-id header.
    const offerPaymentToken = getOfferPaymentToken(Chain.Mainnet)
    const logPromise = new Promise<void>((resolve, reject) => {
      api.logger = log => {
        try {
          expect(log).toContain(`"x-app-id":"opensea-js"`)
          resolve()
        } catch (e) {
          reject(e)
        } finally {
          api.logger = oldLogger
        }
      }
    })

    await Promise.all([
      logPromise,
      api.accounts.getPaymentToken(offerPaymentToken),
    ])
  })

  test("API handles errors", async () => {
    vi.useRealTimers()
    fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ errors: ["not found"] }), {
        status: 404,
        statusText: "Not Found",
      }),
    )

    await expect(
      api.nfts.getNFT(BAYC_CONTRACT_ADDRESS, "404040"),
    ).rejects.toThrow("not found")
  })

  test("API handles rate limit errors with retry-after", async () => {
    // Mock the _fetch method directly to simulate rate limit response followed by success
    const rateLimitError = new Error("429 Too Many Requests") as OpenSeaApiError
    rateLimitError.statusCode = 429
    rateLimitError.retryAfter = 1 // 1 second retry delay
    rateLimitError.responseBody = { error: "Rate limited" }

    const successResponse = {
      address: "0x0000000000000000000000000000000000000000",
      decimals: 18,
      ethPrice: "1",
      name: "Ether",
      symbol: "ETH",
      usdPrice: "1800",
    }

    // First call fails with rate limit, second call succeeds
    fetchStub = vi
      .spyOn(api as unknown as { _fetch: () => Promise<unknown> }, "_fetch")
      .mockRejectedValueOnce(rateLimitError)
      .mockResolvedValueOnce(successResponse)

    // Start the operation (will hit rate limit and start waiting)
    const promise = api.accounts.getPaymentToken(
      "0x0000000000000000000000000000000000000000",
    )

    // Advance time by 1 second to complete the retry delay
    await vi.advanceTimersByTimeAsync(1000)

    // This should auto-retry and eventually succeed
    const result = await promise

    expect(fetchStub.mock.calls.length).toBe(2) // Should have retried once
    expect(result.address).toBe("0x0000000000000000000000000000000000000000")
  })

  test.each([
    "get",
    "request",
  ] as const)("API %s aborts while waiting to retry a rate-limited request", async method => {
    const rateLimitError = Object.assign(new Error("429 Too Many Requests"), {
      statusCode: 429,
      retryAfter: 30,
    }) as OpenSeaApiError
    const localApi = new OpenSeaAPI({ apiKey: "key" })
    fetchStub = vi
      .spyOn(
        localApi as unknown as { _fetch: () => Promise<unknown> },
        "_fetch",
      )
      .mockRejectedValueOnce(rateLimitError)
      .mockResolvedValueOnce({ ok: true })
    const controller = new AbortController()
    let outcome: "pending" | "resolved" | "rejected" = "pending"
    let rejection: unknown

    const requestPromise =
      method === "get"
        ? localApi.get("/api/v2/test", {}, { signal: controller.signal })
        : localApi.request("POST", "/api/v2/test", undefined, undefined, {
            signal: controller.signal,
          })
    const observed = requestPromise.then(
      () => {
        outcome = "resolved"
      },
      error => {
        outcome = "rejected"
        rejection = error
      },
    )

    await vi.advanceTimersByTimeAsync(0)
    expect(fetchStub).toHaveBeenCalledTimes(1)

    controller.abort()
    await vi.advanceTimersByTimeAsync(0)

    expect(outcome).toBe("rejected")
    expect((rejection as Error).message).toBe("Request aborted")
    // The retry never ran, so the aborted caller did not sit out the
    // 30 second Retry-After only to fire a second request.
    expect(fetchStub).toHaveBeenCalledTimes(1)
    await observed
  })

  test("API parses Retry-After HTTP-date header", () => {
    // Pin system time for deterministic date math
    vi.setSystemTime(new Date("2020-01-01T00:00:00.000Z"))

    const response = mockResponse({
      "retry-after": "Wed, 01 Jan 2020 00:00:01 GMT",
    })

    const retryAfter = (
      api as unknown as { _parseRetryAfter: (r: unknown) => number | undefined }
    )._parseRetryAfter(response)

    expect(retryAfter).toBe(1)
  })

  test("API returns undefined for past Retry-After HTTP-date header", () => {
    vi.setSystemTime(new Date("2020-01-01T00:00:10.000Z"))

    const response = mockResponse({
      "retry-after": "Wed, 01 Jan 2020 00:00:01 GMT",
    })

    const retryAfter = (
      api as unknown as { _parseRetryAfter: (r: unknown) => number | undefined }
    )._parseRetryAfter(response)

    expect(retryAfter).toBe(undefined)
  })

  test("API caps numeric Retry-After at 5 minutes", () => {
    const response = mockResponse({
      "retry-after": "9999",
    })

    const retryAfter = (
      api as unknown as { _parseRetryAfter: (r: unknown) => number | undefined }
    )._parseRetryAfter(response)

    expect(retryAfter).toBe(300) // Capped at 5 minutes
  })

  test("API caps HTTP-date Retry-After at 5 minutes", () => {
    vi.setSystemTime(new Date("2020-01-01T00:00:00.000Z"))

    const response = mockResponse({
      // 1 hour in the future
      "retry-after": "Wed, 01 Jan 2020 01:00:00 GMT",
    })

    const retryAfter = (
      api as unknown as { _parseRetryAfter: (r: unknown) => number | undefined }
    )._parseRetryAfter(response)

    expect(retryAfter).toBe(300) // Capped at 5 minutes
  })

  test("API returns undefined for invalid Retry-After string", () => {
    const response = mockResponse({
      "retry-after": "invalid-string",
    })

    const retryAfter = (
      api as unknown as { _parseRetryAfter: (r: unknown) => number | undefined }
    )._parseRetryAfter(response)

    expect(retryAfter).toBe(undefined)
  })

  test("API returns undefined for negative Retry-After", () => {
    const response = mockResponse({
      "retry-after": "-5",
    })

    const retryAfter = (
      api as unknown as { _parseRetryAfter: (r: unknown) => number | undefined }
    )._parseRetryAfter(response)

    expect(retryAfter).toBe(undefined)
  })

  test("API returns undefined for zero Retry-After", () => {
    const response = mockResponse({
      "retry-after": "0",
    })

    const retryAfter = (
      api as unknown as { _parseRetryAfter: (r: unknown) => number | undefined }
    )._parseRetryAfter(response)

    expect(retryAfter).toBe(undefined)
  })

  test("API trims whitespace from Retry-After header", () => {
    const response = mockResponse({
      "retry-after": "  5  ",
    })

    const retryAfter = (
      api as unknown as { _parseRetryAfter: (r: unknown) => number | undefined }
    )._parseRetryAfter(response)

    expect(retryAfter).toBe(5)
  })

  test("API returns undefined for malformed numeric Retry-After suffixes", () => {
    const response = mockResponse({
      "retry-after": "5s",
    })

    const retryAfter = (
      api as unknown as { _parseRetryAfter: (r: unknown) => number | undefined }
    )._parseRetryAfter(response)

    expect(retryAfter).toBe(undefined)
  })

  test("API returns undefined for fractional numeric Retry-After values", () => {
    const response = mockResponse({
      "retry-after": "1.5",
    })

    const retryAfter = (
      api as unknown as { _parseRetryAfter: (r: unknown) => number | undefined }
    )._parseRetryAfter(response)

    expect(retryAfter).toBe(undefined)
  })

  test("API handles custom 599 rate limit errors with retry-after", async () => {
    // Mock the _fetch method to simulate 599 rate limit response followed by success
    const rateLimitError = new Error(
      "599 Network Connect Timeout Error",
    ) as OpenSeaApiError
    rateLimitError.statusCode = 599
    rateLimitError.retryAfter = 1 // 1 second retry delay
    rateLimitError.responseBody = { message: "Custom rate limit" }

    const successResponse = {
      address: "0x0000000000000000000000000000000000000000",
      decimals: 18,
      ethPrice: "1",
      name: "Ether",
      symbol: "ETH",
      usdPrice: "1800",
    }

    // First call fails with 599, second call succeeds
    fetchStub = vi
      .spyOn(api as unknown as { _fetch: () => Promise<unknown> }, "_fetch")
      .mockRejectedValueOnce(rateLimitError)
      .mockResolvedValueOnce(successResponse)

    // Start the operation (will hit rate limit and start waiting)
    const promise = api.accounts.getPaymentToken(
      "0x0000000000000000000000000000000000000000",
    )

    // Advance time by 1 second to complete the retry delay
    await vi.advanceTimersByTimeAsync(1000)

    // This should auto-retry and eventually succeed
    const result = await promise

    expect(fetchStub.mock.calls.length).toBe(2) // Should have retried once
    expect(result.address).toBe("0x0000000000000000000000000000000000000000")
  })

  test("API handles invalid retry-after header gracefully", async () => {
    // Simulate an invalid retry-after header to test fallback parsing
    const rateLimitError = new Error("429 Too Many Requests") as OpenSeaApiError
    rateLimitError.statusCode = 429
    rateLimitError.retryAfter = undefined // Simulate invalid header parsing
    rateLimitError.responseBody = { error: "Rate limited" }

    const successResponse = {
      address: "0x0000000000000000000000000000000000000000",
      decimals: 18,
      ethPrice: "1",
      name: "Ether",
      symbol: "ETH",
      usdPrice: "1800",
    }

    // First call fails, second call succeeds (tests exponential backoff)
    fetchStub = vi
      .spyOn(api as unknown as { _fetch: () => Promise<unknown> }, "_fetch")
      .mockRejectedValueOnce(rateLimitError)
      .mockResolvedValueOnce(successResponse)

    // Start the operation (will hit rate limit and use exponential backoff)
    const promise = api.accounts.getPaymentToken(
      "0x0000000000000000000000000000000000000000",
    )

    // Advance time by 1 second (default baseRetryDelay for first retry)
    await vi.advanceTimersByTimeAsync(1000)

    // This should auto-retry with exponential backoff and eventually succeed
    const result = await promise

    expect(fetchStub.mock.calls.length).toBe(2) // Should have retried once
    expect(result.address).toBe("0x0000000000000000000000000000000000000000")
  })

  test("API post supports timeout option", async () => {
    const fetchStubLocal = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      )

    await api.post("/api/v2/test", undefined, undefined, { timeout: 5000 })

    expect(fetchStubLocal).toHaveBeenCalledTimes(1)
    const callArgs = fetchStubLocal.mock.calls[0]
    // Verify the signal was provided (timeout creates an AbortController)
    expect(callArgs[1]?.signal).toBeDefined()

    fetchStubLocal.mockRestore()
  })

  test("API post registers abort signal handler", async () => {
    const fetchStubLocal = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      )

    const controller = new AbortController()

    await api.post("/api/v2/test", undefined, undefined, {
      signal: controller.signal,
    })

    expect(fetchStubLocal).toHaveBeenCalledTimes(1)
    const callArgs = fetchStubLocal.mock.calls[0]
    // Verify the signal was passed through to fetch
    expect(callArgs[1]?.signal).toBeDefined()

    fetchStubLocal.mockRestore()
  })

  test("API post throws immediately for pre-aborted signal", async () => {
    const controller = new AbortController()
    controller.abort()

    try {
      await api.post("/api/v2/test", undefined, undefined, {
        signal: controller.signal,
      })
      throw new Error("Should have thrown")
    } catch (error) {
      expect((error as Error).message).toContain("aborted")
    }
  })

  test("API get supports timeout option", async () => {
    const fetchStubLocal = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      )

    await api.get("/api/v2/test", {}, { timeout: 3000 })

    expect(fetchStubLocal).toHaveBeenCalledTimes(1)
    const callArgs = fetchStubLocal.mock.calls[0]
    // Verify the signal was provided (timeout creates an AbortController)
    expect(callArgs[1]?.signal).toBeDefined()

    fetchStubLocal.mockRestore()
  })

  test("API get throws immediately for pre-aborted signal", async () => {
    const controller = new AbortController()
    controller.abort()

    try {
      await api.get("/api/v2/test", {}, { signal: controller.signal })
      throw new Error("Should have thrown")
    } catch (error) {
      expect((error as Error).message).toContain("aborted")
    }
  })

  test("API get serializes falsy query params (0 and false)", async () => {
    const successResponse = { ok: true }

    fetchStub = vi
      .spyOn(api as unknown as { _fetch: () => Promise<unknown> }, "_fetch")
      .mockResolvedValue(successResponse)

    await api.get("/api/v2/test", { limit: 0, include: false })

    expect(fetchStub.mock.calls.length).toBe(1)
    const url = fetchStub.mock.calls[0][0] as string
    expect(url).toContain("limit=0")
    expect(url).toContain("include=false")
  })

  test("API get serializes empty string query params", async () => {
    const successResponse = { ok: true }

    fetchStub = vi
      .spyOn(api as unknown as { _fetch: () => Promise<unknown> }, "_fetch")
      .mockResolvedValue(successResponse)

    await api.get("/api/v2/test", { name: "" })

    expect(fetchStub.mock.calls.length).toBe(1)
    const url = fetchStub.mock.calls[0][0] as string
    expect(url).toContain("name=")
  })

  test("API get excludes null and undefined query params", async () => {
    const successResponse = { ok: true }

    fetchStub = vi
      .spyOn(api as unknown as { _fetch: () => Promise<unknown> }, "_fetch")
      .mockResolvedValue(successResponse)

    await api.get("/api/v2/test", {
      valid: "value",
      nullParam: null,
      undefinedParam: undefined,
    })

    expect(fetchStub.mock.calls.length).toBe(1)
    const url = fetchStub.mock.calls[0][0] as string
    expect(url).toContain("valid=value")
    expect(url).not.toContain("nullParam")
    expect(url).not.toContain("undefinedParam")
  })

  test("API get serializes arrays with falsy values", async () => {
    const successResponse = { ok: true }

    fetchStub = vi
      .spyOn(api as unknown as { _fetch: () => Promise<unknown> }, "_fetch")
      .mockResolvedValue(successResponse)

    await api.get("/api/v2/test", { ids: [0, 1, 2] })

    expect(fetchStub.mock.calls.length).toBe(1)
    const url = fetchStub.mock.calls[0][0] as string
    expect(url).toContain("ids=0")
    expect(url).toContain("ids=1")
    expect(url).toContain("ids=2")
  })

  test("API get filters null and undefined from array params", async () => {
    const successResponse = { ok: true }

    fetchStub = vi
      .spyOn(api as unknown as { _fetch: () => Promise<unknown> }, "_fetch")
      .mockResolvedValue(successResponse)

    await api.get("/api/v2/test", { ids: ["a", null, "b", undefined, "c"] })

    expect(fetchStub.mock.calls.length).toBe(1)
    const url = fetchStub.mock.calls[0][0] as string
    expect(url).toContain("ids=a")
    expect(url).toContain("ids=b")
    expect(url).toContain("ids=c")
    // URL should not contain "null" or "undefined" as string values
    expect(url).not.toContain("ids=null")
    expect(url).not.toContain("ids=undefined")
  })

  test("API get does not append trailing '?' when query is empty", async () => {
    const successResponse = { ok: true }

    fetchStub = vi
      .spyOn(api as unknown as { _fetch: () => Promise<unknown> }, "_fetch")
      .mockResolvedValue(successResponse)

    await api.get("/api/v2/test")

    expect(fetchStub.mock.calls.length).toBe(1)
    const url = fetchStub.mock.calls[0][0] as string
    expect(url).toBe(`${api.apiBaseUrl}/api/v2/test`)
    expect(url).not.toContain("?")
  })

  describe("requestInstantApiKey (static)", () => {
    test("POSTs to /api/v2/auth/keys without auth header", async () => {
      // Wire body uses snake_case `api_key`; the SDK camelizes it to `apiKey`
      // before returning so consumers see the camelCase shape declared by
      // RequestInstantApiKeyResponse.
      const mockBody = { api_key: "test-key-123" }
      const fetchStubLocal = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(
          new Response(JSON.stringify(mockBody), { status: 201 }),
        )

      const result = await OpenSeaAPI.requestInstantApiKey()

      expect(fetchStubLocal).toHaveBeenCalledTimes(1)
      const [url, init] = fetchStubLocal.mock.calls[0] as [
        string,
        RequestInit & { headers: Record<string, string> },
      ]
      expect(url).toBe("https://api.opensea.io/api/v2/auth/keys")
      expect(init.method).toBe("POST")
      // No api-key header in any casing: the endpoint is unauthenticated.
      const headerKeys = Object.keys(init.headers).map(k => k.toLowerCase())
      expect(headerKeys).not.toContain("x-api-key")
      expect(result).toEqual({ apiKey: "test-key-123" })

      fetchStubLocal.mockRestore()
    })

    test("respects apiBaseUrl override", async () => {
      const fetchStubLocal = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(new Response("{}", { status: 201 }))

      await OpenSeaAPI.requestInstantApiKey("https://testnets-api.opensea.io")

      const url = fetchStubLocal.mock.calls[0][0] as string
      expect(url).toBe("https://testnets-api.opensea.io/api/v2/auth/keys")

      fetchStubLocal.mockRestore()
    })

    test("throws on non-2xx response", async () => {
      const fetchStubLocal = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(
          new Response("{}", { status: 429, statusText: "Too Many Requests" }),
        )

      await expect(OpenSeaAPI.requestInstantApiKey()).rejects.toThrow(/429/)

      fetchStubLocal.mockRestore()
    })

    test("attaches statusCode to the thrown error", async () => {
      const fetchStubLocal = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response("{}", {
          status: 503,
          statusText: "Service Unavailable",
        }),
      )

      await expect(OpenSeaAPI.requestInstantApiKey()).rejects.toMatchObject({
        statusCode: 503,
      })

      fetchStubLocal.mockRestore()
    })
  })

  describe("error status codes", () => {
    // A caller that scrubs remote error text before showing it has no way to recover the status
    // from the message, so every non-OK response has to carry statusCode, not just rate limits.
    const localApi = () => new OpenSeaAPI({ apiKey: "key" })

    test.each([
      401, 403, 404, 500, 502, 503,
    ])("a %i response throws an error carrying statusCode", async status => {
      vi.useRealTimers()
      fetchStub = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(new Response("{}", { status, statusText: "nope" }))

      await expect(
        localApi().collections.getCollection("boredapeyachtclub"),
      ).rejects.toMatchObject({ statusCode: status })
    })

    test("the structured-errors branch carries the status and the body", async () => {
      vi.useRealTimers()
      fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ errors: ["not found"] }), {
          status: 404,
          statusText: "Not Found",
        }),
      )

      const error = await localApi()
        .collections.getCollection("nope")
        .catch((e: unknown) => e)

      expect(error).toBeInstanceOf(Error)
      expect(error).toMatchObject({
        statusCode: 404,
        responseBody: { errors: ["not found"] },
      })
      expect((error as Error).message).toContain("not found")
    })

    test("exposes the body's codes, aligned with errors", async () => {
      vi.useRealTimers()
      const body = {
        errors: ["Offer must outbid the current best", "Expiration too soon"],
        codes: [
          "BASIC_ITEM_OFFER_MIN_OUTBID_INCREMENT",
          "BASIC_ITEM_OFFER_EXPIRATION_TOO_SOON",
        ],
      }
      fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify(body), {
          status: 400,
          statusText: "Bad Request",
        }),
      )

      const error = (await localApi()
        .collections.getCollection("nope")
        .catch((e: unknown) => e)) as OpenSeaApiError

      expect(error.statusCode).toBe(400)
      expect(error.codes).toEqual(body.codes)
      expect(error.responseBody).toEqual(body)
    })

    test("exposes a generic code on a single-error body", async () => {
      vi.useRealTimers()
      fetchStub = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(
          new Response(
            JSON.stringify({ errors: ["not found"], codes: ["NOT_FOUND"] }),
            { status: 404, statusText: "Not Found" },
          ),
        )

      const error = (await localApi()
        .collections.getCollection("nope")
        .catch((e: unknown) => e)) as OpenSeaApiError

      expect(error.codes).toEqual(["NOT_FOUND"])
    })

    test("leaves codes undefined when the body has none", async () => {
      vi.useRealTimers()
      fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ errors: ["not found"] }), {
          status: 404,
          statusText: "Not Found",
        }),
      )

      const error = (await localApi()
        .collections.getCollection("nope")
        .catch((e: unknown) => e)) as OpenSeaApiError

      expect(error.codes).toBeUndefined()
      expect(error).not.toHaveProperty("codes")
    })

    test("ignores a codes field that is not an array of strings", async () => {
      vi.useRealTimers()
      fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ errors: ["bad"], codes: [null] }), {
          status: 400,
          statusText: "Bad Request",
        }),
      )

      const error = (await localApi()
        .collections.getCollection("nope")
        .catch((e: unknown) => e)) as OpenSeaApiError

      expect(error.codes).toBeUndefined()
    })

    test("exposes codes on an error body with no errors entries", async () => {
      vi.useRealTimers()
      fetchStub = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ errors: [], codes: [] }), {
          status: 500,
          statusText: "Internal Server Error",
        }),
      )

      const error = (await localApi()
        .collections.getCollection("nope")
        .catch((e: unknown) => e)) as OpenSeaApiError

      expect(error.statusCode).toBe(500)
      expect(error.codes).toEqual([])
    })

    test("a rate limit error carries the body's codes", async () => {
      // Called directly so the test does not sit through the SDK's rate limit retries.
      const api = localApi() as unknown as {
        _createRateLimitError(response: Response): Promise<OpenSeaApiError>
      }
      const error = await api._createRateLimitError(
        new Response(
          JSON.stringify({
            errors: ["Too many requests"],
            codes: ["RATE_LIMITED"],
          }),
          { status: 429, statusText: "Too Many Requests" },
        ),
      )

      expect(error.statusCode).toBe(429)
      expect(error.codes).toEqual(["RATE_LIMITED"])
    })
  })
})
