import { Chain, OpenSeaSDK } from "@opensea/sdk"
import { ethers } from "ethers"

// A free-tier key needs no signup and expires after 7 days. Use a permanent
// key from https://opensea.io/settings/developer in production.
async function main(): Promise<void> {
  const provider = new ethers.JsonRpcProvider(
    "https://eth-mainnet.g.alchemy.com/v2/YOUR_ALCHEMY_API_KEY",
  )
  const { apiKey } = await OpenSeaSDK.requestInstantApiKey()
  const sdk = new OpenSeaSDK(provider, { chain: Chain.Mainnet, apiKey })

  const collection = await sdk.api.collections.getCollection("doodles-official")
  console.log(collection.name)
}

main().catch(console.error)
