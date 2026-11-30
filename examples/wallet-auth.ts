import { OpenSeaAPI, OpenSeaAuth } from "@opensea/sdk"
import { Wallet } from "ethers"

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
  const signer = new Wallet(privateKey)
  const auth = new OpenSeaAuth()
  let token = await auth.authenticate(signer, { scopes: ["read:favorites"] })

  try {
    token = await auth.getValidToken()
    const api = new OpenSeaAPI({
      apiKey: process.env.OPENSEA_API_KEY,
      authToken: token.accessToken,
    })
    await api.walletAuth.getFavorites(await signer.getAddress(), { limit: 10 })
    await api.walletAuth.declareAgentAccount()
  } finally {
    // revoke() takes the current JWT as a guard, revokes the PAT behind it,
    // and clears the in-memory auth state.
    await auth.revoke(token.accessToken)
  }
}

main().catch(console.error)
