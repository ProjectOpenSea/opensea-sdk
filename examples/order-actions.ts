import { Chain, OpenSeaSDK } from "@opensea/sdk/viem"
import { createPublicClient, http } from "viem"
import { base } from "viem/chains"

// The action APIs return the ordered approval, signing and transaction steps a
// wallet needs to run. On Solana, pass svm_order.id as the order identifier
// and keep base58 addresses in their original case.
//
// Run actions.steps in order. If a Solana step includes a partially signed
// transaction or needs a Jito bundle, submit it exactly as the response
// directs. Don't rebuild it or broadcast it through a public RPC.
//
// Also available:
//   sdk.api.offers.createOfferActions(request)
//   sdk.api.offers.createOfferFulfillmentActions(request)
//   sdk.api.orders.createCancelOrderActions(protocol, orderIdentifier, request, chain)
async function main(): Promise<void> {
  const publicClient = createPublicClient({
    chain: base,
    transport: http("https://mainnet.base.org"),
  })
  const sdk = new OpenSeaSDK(
    { publicClient },
    {
      chain: Chain.Base,
      apiKey: "YOUR_API_KEY",
    },
  )

  const actions = await sdk.api.listings.createListingFulfillmentActions({
    listing: {
      hash: "<svm_order.id>",
      chain: "solana",
      protocolAddress: "<protocol address from the listing>",
    },
    fulfiller: { address: "<buyer address>" },
    includeOptionalCreatorFees: false,
  })

  console.log(actions.steps.length)
}

main().catch(console.error)
