import { Chain, OpenSeaSDK } from "@opensea/sdk"
import { ethers } from "ethers"

// Builds the ordered transactions to pay on one chain and mint a drop on
// another.
async function main(): Promise<void> {
  const provider = new ethers.JsonRpcProvider("https://mainnet.base.org")
  const sdk = new OpenSeaSDK(provider, {
    chain: Chain.Base,
    apiKey: "YOUR_API_KEY",
  })

  const mint = await sdk.api.drops.buildCrossChainMintTransactions(
    "pyro-on-ape",
    {
      payer: "0x1111111111111111111111111111111111111111",
      minter: "0x1111111111111111111111111111111111111111",
      quantity: 1,
      payment: {
        chain: "base",
        tokenAddress: "0x0000000000000000000000000000000000000000",
      },
    },
  )

  // Submit mint.transactions in order, then poll the exact returned request.
  console.log(mint.transactions.length)
  const receipt = await sdk.api.transactions.getTransactionReceipt(
    mint.receiptRequest,
  )
  console.log(receipt)
}

main().catch(console.error)
