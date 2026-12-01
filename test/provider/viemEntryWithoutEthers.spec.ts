import { createPublicClient, http } from "viem"
import { mainnet } from "viem/chains"
import { describe, expect, test, vi } from "vitest"

// ethers is an optional peer dependency that only the root entry uses. Any
// import of it from the viem entry's module graph fails this file.
vi.mock("ethers", () => {
  throw new Error("@opensea/sdk/viem imported ethers")
})

describe("@opensea/sdk/viem without ethers", () => {
  test("loads and hands the caller's viem clients to seaport-js", async () => {
    const { OpenSeaSDK, Chain } = await import("../../src/viem")
    const publicClient = createPublicClient({
      chain: mainnet,
      // Any transport works now that seaport-js is viem-native; nothing here
      // needs an HTTP URL to build an ethers provider from.
      transport: http("http://127.0.0.1:1"),
    })

    const sdk = new OpenSeaSDK({ publicClient }, { chain: Chain.Mainnet })

    expect(sdk.seaport.publicClient).toBe(publicClient)
    expect(sdk.seaport.walletClient).toBeUndefined()
    expect(sdk.seaport.seaportAddress).toBe(
      "0x0000000000000068F116a894984e2DB1123eB395",
    )
  })
})
