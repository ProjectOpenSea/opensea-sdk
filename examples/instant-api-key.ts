import { Chain, OpenSeaSDK } from "@opensea/sdk/viem"
import { createPublicClient, http } from "viem"
import { mainnet } from "viem/chains"

// A free-tier key needs no signup and expires after 7 days. Use a permanent
// key from https://opensea.io/settings/developer in production.
async function main(): Promise<void> {
  const publicClient = createPublicClient({
    chain: mainnet,
    transport: http(
      "https://eth-mainnet.g.alchemy.com/v2/YOUR_ALCHEMY_API_KEY",
    ),
  })
  const { apiKey } = await OpenSeaSDK.requestInstantApiKey()
  const sdk = new OpenSeaSDK({ publicClient }, { chain: Chain.Mainnet, apiKey })

  const collection = await sdk.api.collections.getCollection("doodles-official")
  console.log(collection.name)
}

main().catch(console.error)
