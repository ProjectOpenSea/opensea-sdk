import { expect, test, vi } from "vitest"
import { OpenSeaAPI } from "../../src/api/api"

async function checkPost<T>(
  call: (api: OpenSeaAPI) => Promise<T>,
  path: string,
  body: object,
  wireResponse: object,
  sdkResponse: T,
) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => Response.json(wireResponse))
  const api = new OpenSeaAPI({ apiKey: "test", fetch })
  expect(await call(api)).toEqual(sdkResponse)
  expect(fetch).toHaveBeenCalledTimes(1)
  const [[input, init]] = fetch.mock.calls
  const url = new URL(String(input))
  expect(url.pathname).toBe(path)
  expect(url.search).toBe("")
  expect(init?.method).toBe("POST")
  const headers = new Headers(init?.headers)
  expect(headers.get("x-api-key")).toBe("test")
  expect(headers.has("Authorization")).toBe(false)
  expect(JSON.parse(String(init?.body))).toEqual(body)
}

const order = { hash: "order-id", chain: "base", protocolAddress: "protocol" }
const orderWire = {
  hash: "order-id",
  chain: "base",
  protocol_address: "protocol",
}
const fulfiller = { address: "fulfiller" }
const consideration = { assetContractAddress: "contract", tokenId: "42" }

const considerationWire = { asset_contract_address: "contract", token_id: "42" }

test("lists fulfillment steps for a purchase with consideration and a recipient", async () => {
  const response = {
    steps: [{ buyItemAction: { transaction: { data: "0x01" } } }],
  }
  await checkPost(
    api =>
      api.listings.createListingFulfillmentActions({
        listing: order,
        fulfiller,
        consideration,
        recipient: "recipient",
        unitsToFill: 2,
        includeOptionalCreatorFees: true,
      }),
    "/api/v2/listings/fulfillment/actions",
    {
      listing: orderWire,
      fulfiller,
      consideration: considerationWire,
      recipient: "recipient",
      units_to_fill: 2,
      include_optional_creator_fees: true,
    },
    response,
    response,
  )
})

test("lists fulfillment steps for a sale with the selected consideration", async () => {
  const response = {
    steps: [
      { itemApprovalAction: {} },
      { acceptOfferAction: { assetIdentifiers: [] } },
    ],
  }
  await checkPost(
    api =>
      api.offers.createOfferFulfillmentActions({
        offer: order,
        fulfiller,
        consideration,
        unitsToFill: 2,
      }),
    "/api/v2/offers/fulfillment/actions",
    {
      offer: orderWire,
      fulfiller,
      consideration: considerationWire,
      units_to_fill: 2,
    },
    response,
    response,
  )
})

test("returns cross-chain gas, values and structured Solana instructions in camelCase", async () => {
  await checkPost(
    api =>
      api.listings.getCrossChainFulfillmentData({
        listings: [order],
        fulfiller,
        payment: { chain: "solana", tokenAddress: "mint" },
        recipient: null,
      }),
    "/api/v2/listings/cross_chain_fulfillment_data",
    {
      listings: [orderWire],
      fulfiller,
      payment: { chain: "solana", token_address: "mint" },
      recipient: null,
    },
    {
      transactions: [
        {
          chain: "solana",
          data: "summary",
          svm: {
            address_lookup_tables: ["table"],
            from: "payer",
            instructions: [],
            requires_jito_bundle: false,
          },
        },
        { chain: "base", data: "0x01", gas_limit: "90000", value_hex: "0x01" },
      ],
    },
    {
      transactions: [
        {
          chain: "solana",
          data: "summary",
          svm: {
            addressLookupTables: ["table"],
            from: "payer",
            instructions: [],
            requiresJitoBundle: false,
          },
        },
        { chain: "base", data: "0x01", gasLimit: "90000", valueHex: "0x01" },
      ],
    },
  )
})

test("builds a transfer without converting raw quantity strings to numbers", async () => {
  const response = {
    steps: [
      { approvalAction: {} },
      { transferAction: { transaction: { data: "0x01" } } },
    ],
  }
  await checkPost(
    api =>
      api.assets.transferAssets({
        fromAddress: "sender",
        toAddress: "receiver",
        assets: [
          {
            chain: "base",
            contract: "contract",
            tokenId: "42",
            quantity: "9007199254740993",
          },
        ],
      }),
    "/api/v2/assets/transfer",
    {
      from_address: "sender",
      to_address: "receiver",
      assets: [
        {
          chain: "base",
          contract: "contract",
          token_id: "42",
          quantity: "9007199254740993",
        },
      ],
    },
    response,
    response,
  )
})
