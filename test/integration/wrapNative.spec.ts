import { parseEther } from "ethers"
import { beforeAll, describe, expect, test } from "vitest"
import { requireFixtureReady, wethAsset } from "../utils/fixture"
import {
  ETH_TO_WRAP,
  FIXTURE_CHAIN,
  getSdkForChain,
  getWalletAddress,
  hasWallet,
} from "../utils/setupIntegration"

describe.skipIf(!hasWallet)(
  `SDK: wrapped native token - ${FIXTURE_CHAIN}`,
  () => {
    beforeAll(requireFixtureReady)

    test("Wrap and unwrap the native token", async () => {
      const sdk = getSdkForChain(FIXTURE_CHAIN)
      const accountAddress = getWalletAddress()
      const wrapAmount = parseEther(ETH_TO_WRAP)

      const startingBalance = await sdk.getBalance({
        accountAddress,
        asset: wethAsset(),
      })
      console.log(
        "Starting wrapped native balance:",
        startingBalance.toString(),
      )

      await sdk.wrapNative({ accountAddress, amount: ETH_TO_WRAP })

      const wrappedBalance = await sdk.getBalance({
        accountAddress,
        asset: wethAsset(),
      })
      console.log("Balance after wrapping:", wrappedBalance.toString())
      expect(wrappedBalance - startingBalance).toBe(wrapAmount)

      console.log("Unwrapping...")
      await sdk.unwrapNative({ accountAddress, amount: ETH_TO_WRAP })

      const unwrappedBalance = await sdk.getBalance({
        accountAddress,
        asset: wethAsset(),
      })
      console.log("Balance after unwrapping:", unwrappedBalance.toString())
      expect(unwrappedBalance - startingBalance).toBe(0n)
    }, 120_000)
  },
)
