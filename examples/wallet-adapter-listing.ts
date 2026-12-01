import { Chain, OpenSeaSDK } from "@opensea/sdk/viem"
import { createWalletFromEnv } from "@opensea/wallet-adapters"
import { walletAdapterToViemClient } from "@opensea/wallet-adapters/viem"
import { createPublicClient, http } from "viem"
import { base } from "viem/chains"

// Signs with a managed wallet (Privy, Turnkey, Fireblocks, Bankr) or a raw
// private key, picked from environment variables. Orders are signed with the
// adapter's signTypedData; fulfillments, approvals and onchain cancels go
// through its sendTransaction. The public client handles reads and receipts.
//
// Creating listings and offers needs an adapter whose
// capabilities.signTypedData is true, and @opensea/wallet-adapters 2.1.0 or
// later, whose viem bridge routes typed-data signing through the adapter. With
// ethers, pass walletAdapterToEthersSigner(wallet, provider) from
// @opensea/wallet-adapters/ethers to OpenSeaSDK from @opensea/sdk instead.
async function main(): Promise<void> {
  const rpcUrl = "https://mainnet.base.org"
  const walletClient = await walletAdapterToViemClient(
    createWalletFromEnv(),
    base,
    rpcUrl,
  )
  const publicClient = createPublicClient({
    chain: base,
    transport: http(rpcUrl),
  })
  const sdk = new OpenSeaSDK(
    { publicClient, walletClient },
    { chain: Chain.Base, apiKey: "YOUR_API_KEY" },
  )

  const listing = await sdk.createListing({
    asset: {
      tokenAddress: "0x0000000000000000000000000000000000000001",
      tokenId: "1",
    },
    accountAddress: walletClient.account.address,
    amount: "0.5",
  })
  console.log(listing.orderHash)
}

main().catch(console.error)
