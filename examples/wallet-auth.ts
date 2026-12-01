import { OpenSeaAPI, OpenSeaAuth } from "@opensea/sdk/viem"
import { privateKeyToAccount } from "viem/accounts"

// For a server-side EVM signer, OpenSeaAuth signs in with SIWE, creates a
// scoped personal access token (PAT), and exchanges it for the short-lived JWT
// that REST and MCP accept. Keep the same OpenSeaAuth instance until you
// revoke, because it holds the SIWE session. Request only the scopes the task
// needs. Guide: https://docs.opensea.io/reference/auth
async function main(): Promise<void> {
  const privateKey = process.env.OPENSEA_PRIVATE_KEY
  if (!privateKey) {
    throw new Error("Set OPENSEA_PRIVATE_KEY")
  }
  const account = privateKeyToAccount(privateKey as `0x${string}`)
  // OpenSeaAuth takes any signer with getAddress() and signMessage(string).
  const signer = {
    getAddress: async () => account.address,
    signMessage: (message: string) => account.signMessage({ message }),
  }
  const auth = new OpenSeaAuth()
  let token = await auth.authenticate(signer, { scopes: ["read:favorites"] })

  try {
    token = await auth.getValidToken()
    const api = new OpenSeaAPI({
      apiKey: process.env.OPENSEA_API_KEY,
      authToken: token.accessToken,
    })
    await api.walletAuth.getFavorites(account.address, { limit: 10 })
    await api.walletAuth.declareAgentAccount()
  } finally {
    // revoke() takes the current JWT as a guard, revokes the PAT behind it,
    // and clears the in-memory auth state.
    await auth.revoke(token.accessToken)
  }
}

main().catch(console.error)
