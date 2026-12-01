import { Chain, OpenSeaSDK } from "@opensea/sdk/viem"
import { createPublicClient, createWalletClient, http } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { mainnet } from "viem/chains"

async function main(): Promise<void> {
  const transport = http()
  const publicClient = createPublicClient({ chain: mainnet, transport })

  // Read-only: the public client is enough for API calls and reads.
  const reader = new OpenSeaSDK(
    { publicClient },
    { chain: Chain.Mainnet, apiKey: "YOUR_API_KEY" },
  )
  const collection =
    await reader.api.collections.getCollection("doodles-official")
  console.log(collection.name)

  // Signing: add a wallet client to create orders, fulfill, approve and
  // cancel. Constructing the SDK sends nothing; those calls do.
  const privateKey = process.env.PRIVATE_KEY
  if (!privateKey) {
    return
  }
  const account = privateKeyToAccount(privateKey as `0x${string}`)
  const walletClient = createWalletClient({
    account,
    chain: mainnet,
    transport,
  })
  const signer = new OpenSeaSDK(
    { publicClient, walletClient },
    { chain: Chain.Mainnet, apiKey: "YOUR_API_KEY" },
  )
  // For example: signer.createListing({ asset, accountAddress, amount }).
  console.log(`signing as ${account.address} on ${signer.chain}`)
}

main().catch(console.error)
