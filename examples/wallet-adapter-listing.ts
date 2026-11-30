import { Chain, OpenSeaSDK } from "@opensea/sdk"
import { createWalletFromEnv } from "@opensea/wallet-adapters"
import { walletAdapterToEthersSigner } from "@opensea/wallet-adapters/ethers"
import { ethers } from "ethers"

// Signs with a managed wallet (Privy, Turnkey, Fireblocks, Bankr) or a raw
// private key, picked from environment variables. Orders are signed with the
// adapter's signTypedData; fulfillments, approvals and onchain cancels go
// through its sendTransaction. The provider handles reads and receipts only.
//
// Creating listings and offers needs an adapter whose
// capabilities.signTypedData is true.
async function main(): Promise<void> {
  const provider = new ethers.JsonRpcProvider("https://mainnet.base.org")
  const signer = walletAdapterToEthersSigner(createWalletFromEnv(), provider)
  const sdk = new OpenSeaSDK(signer, {
    chain: Chain.Base,
    apiKey: "YOUR_API_KEY",
  })

  const listing = await sdk.createListing({
    asset: {
      tokenAddress: "0x0000000000000000000000000000000000000001",
      tokenId: "1",
    },
    accountAddress: await signer.getAddress(),
    amount: "0.5",
  })
  console.log(listing.orderHash)
}

main().catch(console.error)
