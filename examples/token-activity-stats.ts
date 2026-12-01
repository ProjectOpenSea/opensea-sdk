import { Chain, OpenSeaSDK } from "@opensea/sdk/viem"
import { createPublicClient, http } from "viem"
import { base } from "viem/chains"

// Precomputed trade count and USD volume for a token, without aggregating raw
// events. A requested window is missing from `windows` when the token had no
// swaps in that period.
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

  const activity = await sdk.api.tokens.getTokenActivityStats(
    Chain.Base,
    "0x4200000000000000000000000000000000000006",
    { windows: ["1h", "24h"] },
  )

  console.log(activity.windows["24h"]?.trades)
  console.log(activity.windows["24h"]?.volumeUsd)
}

main().catch(console.error)
