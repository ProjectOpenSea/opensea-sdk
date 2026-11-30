import { Chain, OpenSeaSDK } from "@opensea/sdk/viem"
import { createPublicClient, http } from "viem"
import { mainnet } from "viem/chains"

async function main(): Promise<void> {
  const publicClient = createPublicClient({ chain: mainnet, transport: http() })
  const sdk = new OpenSeaSDK(
    { publicClient },
    { chain: Chain.Mainnet, apiKey: "YOUR_API_KEY" },
  )

  const collection = await sdk.api.collections.getCollection("doodles-official")
  console.log(collection.name)
}

main().catch(console.error)
