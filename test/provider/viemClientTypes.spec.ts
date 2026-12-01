import type { OpenSeaSDK as PackageOpenSeaSDK } from "@opensea/sdk/viem"
import {
  createPublicClient,
  createWalletClient,
  http,
  publicActions,
} from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { base, optimism, zksync } from "viem/chains"
import { describe, expect, test } from "vitest"
import { Chain } from "../../src/types"
import { OpenSeaSDK } from "../../src/viem"

/**
 * viem's client types are invariant in their chain and account, so a client for a chain with its
 * own formatters (Base, Optimism, zkSync), or a wallet client extended with `publicActions`, does
 * not fit a bare `PublicClient` or `WalletClient`. These assignments are checked by
 * `pnpm check-types` against the `@opensea/sdk/viem` constructor; the test constructs the SDK
 * from each at runtime too.
 */
type ViemClients = ConstructorParameters<typeof PackageOpenSeaSDK>[0]

const transport = http("http://127.0.0.1:1")
const account = privateKeyToAccount(`0x${"1".repeat(64)}`)
const walletClient = createWalletClient({
  account,
  chain: base,
  transport,
}).extend(publicActions)

const cases: Array<[string, ViemClients, Chain]> = [
  [
    "base",
    {
      publicClient: createPublicClient({ chain: base, transport }),
      walletClient,
    },
    Chain.Base,
  ],
  [
    "optimism",
    {
      publicClient: createPublicClient({ chain: optimism, transport }),
      walletClient: createWalletClient({ account, chain: optimism, transport }),
    },
    Chain.Optimism,
  ],
  [
    "zksync",
    {
      publicClient: createPublicClient({ chain: zksync, transport }),
      walletClient: createWalletClient({ account, chain: zksync, transport }),
    },
    Chain.Mainnet,
  ],
  // A wallet client extended with publicActions works as the public client too.
  ["publicActions", { publicClient: walletClient, walletClient }, Chain.Base],
]

describe("@opensea/sdk/viem client types", () => {
  test.each(cases)("accepts %s clients", (_name, clients, chain) => {
    const sdk = new OpenSeaSDK(clients, { chain })
    expect(sdk.seaport.publicClient).toBe(clients.publicClient)
    expect(sdk.seaport.walletClient).toBe(clients.walletClient)
  })
})
