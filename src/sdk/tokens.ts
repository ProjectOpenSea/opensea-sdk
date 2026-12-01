import { WETH_DEPOSIT_ABI, WETH_WITHDRAW_ABI } from "../abi/abis"
import { type Amount, EventType } from "../types"
import { getNativeWrapTokenAddress } from "../utils/chain"
import { parseEther } from "../utils/units"
import type { SDKContext } from "./context"

/**
 * Token wrapping and unwrapping operations
 */
export class TokensManager {
  constructor(private context: SDKContext) {}

  /**
   * Wrap the chain's native token into its wrapped ERC-20 (for example ETH into
   * WETH on Ethereum and Base, POL into WPOL on Polygon, AVAX into WAVAX on Avalanche).
   * Emits the `WrapNative` event when the transaction is prompted.
   * @param options
   * @param options.amount Amount of the native token to wrap, in decimal units (for example "0.1")
   * @param options.accountAddress Address of the wallet holding the native token
   * @throws On chains without a wrapped native token (Arc, Stable), and when the transaction is denied or reverts
   */
  async wrapNative({
    amount,
    accountAddress,
  }: {
    amount: Amount
    accountAddress: string
  }) {
    await this.context.requireAccountIsAvailable(accountAddress)

    const value = parseEther(amount.toString())

    this.context.dispatch(EventType.WrapNative, {
      accountAddress,
      amount: value,
    })

    try {
      const transaction = await this.context.contractCaller.writeContract({
        address: getNativeWrapTokenAddress(this.context.chain),
        abi: WETH_DEPOSIT_ABI,
        functionName: "deposit",
        args: [],
        value,
        from: accountAddress,
      })
      await this.context.confirmTransaction(
        transaction.hash,
        EventType.WrapNative,
        "Wrapping native token",
      )
    } catch (error) {
      console.error(error)
      this.context.dispatch(EventType.TransactionDenied, {
        error,
        accountAddress,
      })
      throw error
    }
  }

  /**
   * Unwrap the chain's wrapped native ERC-20 back into the native token (for
   * example WETH into ETH, WPOL into POL, WAVAX into AVAX).
   * Emits the `UnwrapNative` event when the transaction is prompted.
   * @param options
   * @param options.amount Amount of the wrapped native token to unwrap, in decimal units (for example "0.1")
   * @param options.accountAddress Address of the wallet holding the wrapped native token
   * @throws On chains without a wrapped native token (Arc, Stable), and when the transaction is denied or reverts
   */
  async unwrapNative({
    amount,
    accountAddress,
  }: {
    amount: Amount
    accountAddress: string
  }) {
    await this.context.requireAccountIsAvailable(accountAddress)

    const value = parseEther(amount.toString())

    this.context.dispatch(EventType.UnwrapNative, {
      accountAddress,
      amount: value,
    })

    try {
      const transaction = await this.context.contractCaller.writeContract({
        address: getNativeWrapTokenAddress(this.context.chain),
        abi: WETH_WITHDRAW_ABI,
        functionName: "withdraw",
        args: [value],
        from: accountAddress,
      })
      await this.context.confirmTransaction(
        transaction.hash,
        EventType.UnwrapNative,
        "Unwrapping wrapped native token",
      )
    } catch (error) {
      console.error(error)
      this.context.dispatch(EventType.TransactionDenied, {
        error,
        accountAddress,
      })
      throw error
    }
  }
}
