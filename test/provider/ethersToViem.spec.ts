import { ethers } from "ethers"
import {
  type Hex,
  UserRejectedRequestError,
  verifyTypedData,
  zeroAddress,
} from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { describe, expect, test, vi } from "vitest"
import {
  createEthersRequest,
  createViemClientsFromEthers,
} from "../../src/provider/ethers-to-viem"

const PRIVATE_KEY = `0x${"1".repeat(64)}` as const
const ACCOUNT = privateKeyToAccount(PRIVATE_KEY)
const TX_HASH = `0x${"ab".repeat(32)}`
const TO = "0x2222222222222222222222222222222222222222"

const TYPED_DATA = {
  domain: {
    name: "Seaport",
    version: "1.6",
    chainId: 1,
    verifyingContract: "0x0000000000000068F116a894984e2DB1123eB395",
  },
  types: {
    Item: [
      { name: "token", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    Order: [
      { name: "offerer", type: "address" },
      { name: "items", type: "Item[]" },
    ],
  },
  primaryType: "Order",
  message: {
    offerer: ACCOUNT.address,
    items: [
      { token: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", amount: 5n },
    ],
  },
} as const

/** A JsonRpcProvider-like object whose `send` records each call. */
const sendProvider = (answers: Record<string, unknown> = {}) => ({
  send: vi.fn(async (method: string, _params: unknown[]) => {
    if (method in answers) return answers[method]
    throw new Error(`unexpected ${method}`)
  }),
})

/** An ethers Signer-like object over the given provider. */
const fakeSigner = (provider: unknown, address = ACCOUNT.address) => ({
  provider,
  address,
  getAddress: vi.fn(async () => address),
  signTransaction: vi.fn(),
  sendTransaction: vi.fn(async (_tx: Record<string, unknown>) => ({
    hash: TX_HASH,
  })),
  signTypedData: vi.fn(async () => "0xsig"),
})

describe("ethers-to-viem transport", () => {
  test("forwards reads to the provider's send", async () => {
    const provider = sendProvider({ eth_call: "0x01", eth_chainId: "0x89" })
    const request = createEthersRequest(provider as never)

    await expect(
      request({ method: "eth_call", params: [{ to: TO }, "latest"] }),
    ).resolves.toBe("0x01")
    expect(provider.send).toHaveBeenCalledWith("eth_call", [
      { to: TO },
      "latest",
    ])

    const { publicClient } = createViemClientsFromEthers(provider as never)
    await expect(publicClient.getChainId()).resolves.toBe(137)
  })

  test("with a JsonRpcProvider and no signer, the node signs and sends", async () => {
    const provider = sendProvider({
      eth_sendTransaction: TX_HASH,
      eth_signTypedData_v4: "0xnodesig",
    })
    const { walletClient } = createViemClientsFromEthers(provider as never)

    expect(walletClient.account).toBeUndefined()
    const hash = await walletClient.sendTransaction({
      account: ACCOUNT.address,
      chain: null,
      to: TO,
      value: 1n,
      gas: 21000n,
    })
    expect(hash).toBe(TX_HASH)
    const [method, [tx]] = provider.send.mock.calls[0] as [
      string,
      [Record<string, unknown>],
    ]
    expect(method).toBe("eth_sendTransaction")
    expect(tx).toMatchObject({ from: ACCOUNT.address, to: TO, value: "0x1" })
  })

  test("routes eth_sendTransaction to the signer, as an ethers request", async () => {
    const provider = sendProvider()
    const signer = fakeSigner(provider)
    const { walletClient } = createViemClientsFromEthers(signer as never)

    expect(walletClient.account?.address).toBe(ACCOUNT.address)
    const hash = await walletClient.sendTransaction({
      account: ACCOUNT.address,
      chain: null,
      to: TO,
      data: "0x1234",
      value: 10n,
      gas: 50000n,
      maxFeePerGas: 7n,
      nonce: 3,
    })

    expect(hash).toBe(TX_HASH)
    expect(provider.send).not.toHaveBeenCalled()
    const [tx] = signer.sendTransaction.mock.calls[0]
    // `from` stays, so ethers rejects a mismatched account; amounts are
    // bigints and gas is gasLimit.
    expect(tx).toEqual({
      from: ACCOUNT.address,
      to: TO,
      data: "0x1234",
      value: 10n,
      gasLimit: 50000n,
      maxFeePerGas: 7n,
      nonce: 3,
    })
  })

  test("routes eth_signTypedData_v4 to the signer without the domain type, with addresses checksummed", async () => {
    const signer = fakeSigner(sendProvider())
    const { walletClient } = createViemClientsFromEthers(signer as never)

    await walletClient.signTypedData({
      account: ACCOUNT.address,
      ...TYPED_DATA,
    })

    const [domain, types, message] = signer.signTypedData.mock
      .calls[0] as unknown as [
      Record<string, unknown>,
      Record<string, unknown>,
      { offerer: string; items: Array<{ token: string; amount: string }> },
    ]
    expect(types).not.toHaveProperty("EIP712Domain")
    expect(Object.keys(types).sort()).toEqual(["Item", "Order"])
    expect(domain.verifyingContract).toBe(TYPED_DATA.domain.verifyingContract)
    expect(message.offerer).toBe(ACCOUNT.address)
    expect(message.items[0].token).toBe(
      "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
    )
    expect(message.items[0].amount).toBe("5")
  })

  test("a real ethers Wallet signs what a viem account would", async () => {
    const wallet = new ethers.Wallet(PRIVATE_KEY, sendProvider() as never)
    const { walletClient } = createViemClientsFromEthers(wallet)

    const signature = await walletClient.signTypedData({
      account: wallet.address as Hex,
      ...TYPED_DATA,
    })

    expect(signature).toBe(await ACCOUNT.signTypedData(TYPED_DATA))
    await expect(
      verifyTypedData({ address: ACCOUNT.address, signature, ...TYPED_DATA }),
    ).resolves.toBe(true)
  })

  test("both clients report the same chain, so seaport-js's CHAIN_MISMATCH check passes", async () => {
    const withSend = createViemClientsFromEthers(
      fakeSigner(sendProvider({ eth_chainId: "0x2105" })) as never,
    )
    await expect(withSend.walletClient.getChainId()).resolves.toBe(8453)
    await expect(withSend.publicClient.getChainId()).resolves.toBe(8453)

    const withoutSend = createViemClientsFromEthers(
      fakeSigner({ getNetwork: async () => ({ chainId: 10n }) }) as never,
    )
    await expect(withoutSend.walletClient.getChainId()).resolves.toBe(10)
    await expect(withoutSend.publicClient.getChainId()).resolves.toBe(10)
  })

  test("answers eth_accounts with the signer's address", async () => {
    const request = createEthersRequest(fakeSigner(sendProvider()) as never)
    await expect(request({ method: "eth_accounts" })).resolves.toEqual([
      ACCOUNT.address,
    ])
    await expect(request({ method: "eth_requestAccounts" })).resolves.toEqual([
      ACCOUNT.address,
    ])
  })

  test("leaves the wallet client without an account when the signer has no sync address", async () => {
    const signer = fakeSigner(sendProvider())
    const { address: _address, ...withoutAddress } = signer
    const { walletClient } = createViemClientsFromEthers(
      withoutAddress as never,
    )
    expect(walletClient.account).toBeUndefined()
  })

  test("throws when the signer has no provider", () => {
    expect(() => createEthersRequest(fakeSigner(null) as never)).toThrow(
      "Signer must be connected to a provider",
    )
  })

  describe("a provider without send", () => {
    const readProvider = () => ({
      getNetwork: vi.fn(async () => ({ chainId: 8453n })),
      getBlockNumber: vi.fn(async () => 16),
      call: vi.fn(async (_tx: Record<string, unknown>) => "0xbeef"),
      estimateGas: vi.fn(async () => 21000n),
      getBalance: vi.fn(async () => 5n),
      getBlock: vi.fn(async () => ({
        hash: `0x${"cd".repeat(32)}`,
        parentHash: `0x${"ef".repeat(32)}`,
        number: 16,
        timestamp: 1700000000,
        nonce: "0x0000000000000000",
        difficulty: 0n,
        gasLimit: 30000000n,
        gasUsed: 21000n,
        miner: zeroAddress,
        extraData: "0x",
        baseFeePerGas: 1n,
        transactions: [],
      })),
      getTransactionReceipt: vi.fn(async () => ({
        to: TO,
        from: ACCOUNT.address,
        contractAddress: null,
        hash: TX_HASH,
        index: 0,
        blockHash: `0x${"cd".repeat(32)}`,
        blockNumber: 16,
        logsBloom: `0x${"00".repeat(256)}`,
        logs: [],
        gasUsed: 21000n,
        cumulativeGasUsed: 21000n,
        gasPrice: 1n,
        type: 2,
        status: 1,
      })),
      getTransaction: vi.fn(async () => null),
    })

    test("answers the reads seaport-js makes through the ethers Provider API", async () => {
      const provider = readProvider()
      const { publicClient } = createViemClientsFromEthers(
        fakeSigner(provider) as never,
      )

      await expect(publicClient.getChainId()).resolves.toBe(8453)
      await expect(publicClient.getBlockNumber()).resolves.toBe(16n)
      await expect(
        publicClient.getBalance({ address: ACCOUNT.address }),
      ).resolves.toBe(5n)
      // A 0x block number reaches ethers as a number, not the decimal string
      // ethers rejects.
      await expect(
        publicClient.getBalance({
          address: ACCOUNT.address,
          blockNumber: 16n,
        }),
      ).resolves.toBe(5n)
      expect(provider.getBalance).toHaveBeenLastCalledWith(ACCOUNT.address, 16)
      await expect(
        publicClient.estimateGas({ account: ACCOUNT.address, to: TO }),
      ).resolves.toBe(21000n)
      await expect(
        publicClient.call({ to: TO, data: "0x12" }),
      ).resolves.toEqual({ data: "0xbeef" })
      expect(provider.call.mock.calls[0][0]).toMatchObject({
        to: TO,
        data: "0x12",
      })

      const block = await publicClient.getBlock()
      expect(block.timestamp).toBe(1700000000n)

      const receipt = await publicClient.getTransactionReceipt({
        hash: TX_HASH as Hex,
      })
      expect(receipt.status).toBe("success")
      expect(receipt.blockNumber).toBe(16n)
    })

    test("throws a clear error for any other method", async () => {
      const request = createEthersRequest(fakeSigner(readProvider()) as never)
      await expect(request({ method: "eth_getLogs" })).rejects.toThrow(
        "has no `send` method, so the OpenSea SDK cannot forward eth_getLogs",
      )
    })
  })

  test("converts an EIP-7702 authorization list to the shape ethers takes", async () => {
    const signer = fakeSigner(sendProvider())
    const request = createEthersRequest(signer as never)

    await request({
      method: "eth_sendTransaction",
      params: [
        {
          from: ACCOUNT.address,
          to: TO,
          authorizationList: [
            {
              address: TO,
              chainId: "0x1",
              nonce: "0x7",
              r: "0x1234",
              s: "0xabcd",
              yParity: "0x1",
            },
            {
              address: TO,
              chainId: "0x2105",
              nonce: "0x0",
              r: "0x1",
              s: "0x2",
              v: "0x1b",
            },
          ],
        },
      ],
    })

    const [tx] = signer.sendTransaction.mock.calls[0]
    expect(tx.authorizationList).toEqual([
      {
        address: TO,
        chainId: 1n,
        nonce: 7n,
        signature: {
          r: `0x${"0".repeat(60)}1234`,
          s: `0x${"0".repeat(60)}abcd`,
          yParity: 1,
        },
      },
      {
        address: TO,
        chainId: 8453n,
        nonce: 0n,
        signature: {
          r: `0x${"0".repeat(63)}1`,
          s: `0x${"0".repeat(63)}2`,
          yParity: 0,
        },
      },
    ])
  })

  test("refuses to sign typed data for an account other than the signer's", async () => {
    const signer = fakeSigner(sendProvider())
    const request = createEthersRequest(signer as never)
    const other = "0x9999999999999999999999999999999999999999"

    await expect(
      request({
        method: "eth_signTypedData_v4",
        params: [
          other,
          JSON.stringify(TYPED_DATA, (_k, v) =>
            typeof v === "bigint" ? v.toString() : v,
          ),
        ],
      }),
    ).rejects.toMatchObject({ code: 4100 })
    expect(signer.signTypedData).not.toHaveBeenCalled()

    // The signer's own address passes in any case.
    await request({
      method: "eth_signTypedData_v4",
      params: [
        ACCOUNT.address.toLowerCase(),
        JSON.stringify(TYPED_DATA, (_k, v) =>
          typeof v === "bigint" ? v.toString() : v,
        ),
      ],
    })
    expect(signer.signTypedData).toHaveBeenCalledTimes(1)
  })

  test("a failed signer send surfaces its own error and is never retried through the node", async () => {
    const provider = sendProvider({ eth_chainId: "0x1" })
    const signer = fakeSigner(provider)
    signer.sendTransaction.mockRejectedValue(
      Object.assign(
        new Error("insufficient funds for intrinsic transaction cost"),
        {
          code: "INSUFFICIENT_FUNDS",
          info: {
            error: {
              code: -32000,
              message: "insufficient funds for gas * price + value",
            },
          },
        },
      ),
    )
    const { walletClient } = createViemClientsFromEthers(signer as never)

    const error = await walletClient
      .sendTransaction({
        account: ACCOUNT.address,
        chain: null,
        to: TO,
        value: 1n,
        gas: 21000n,
      })
      .catch(e => e)

    expect(String(error.message)).toContain("insufficient funds")
    expect(signer.sendTransaction).toHaveBeenCalledTimes(1)
    const methods = provider.send.mock.calls.map(([method]) => method)
    expect(methods).not.toContain("wallet_sendTransaction")
    expect(methods).not.toContain("eth_sendTransaction")
  })

  test("refuses signing and wallet methods it does not implement instead of forwarding them", async () => {
    const provider = sendProvider()
    const request = createEthersRequest(fakeSigner(provider) as never)

    for (const method of [
      "wallet_sendTransaction",
      "personal_sign",
      "eth_sign",
      "eth_signTransaction",
      "eth_signTypedData_v3",
    ]) {
      await expect(request({ method, params: [] })).rejects.toMatchObject({
        code: -32601,
      })
    }
    expect(provider.send).not.toHaveBeenCalled()
  })

  describe("errors", () => {
    test("an ethers CALL_EXCEPTION keeps its revert data and gets code 3", async () => {
      const revert = Object.assign(new Error("execution reverted"), {
        code: "CALL_EXCEPTION",
        data: "0x1a515574",
      })
      const provider = {
        send: vi.fn(async () => {
          throw revert
        }),
      }
      const request = createEthersRequest(provider as never)

      await expect(
        request({ method: "eth_call", params: [{ to: TO }] }),
      ).rejects.toMatchObject({ code: 3, data: "0x1a515574" })
    })

    test("prefers the revert data ethers decoded over the node's error data", async () => {
      const revert = Object.assign(new Error("execution reverted"), {
        code: "CALL_EXCEPTION",
        data: "0x1a515574",
        info: {
          error: {
            code: 3,
            message: "execution reverted",
            data: { nested: true },
          },
        },
      })
      const request = createEthersRequest({
        send: async () => {
          throw revert
        },
      } as never)

      await expect(
        request({ method: "eth_call", params: [{ to: TO }] }),
      ).rejects.toMatchObject({ code: 3, data: "0x1a515574" })
    })

    test("prefers the node's JSON-RPC error that ethers wraps", async () => {
      const wrapped = Object.assign(new Error("could not coalesce error"), {
        code: "UNKNOWN_ERROR",
        info: { error: { code: -32000, message: "nonce too low" } },
      })
      const request = createEthersRequest({
        send: async () => {
          throw wrapped
        },
      } as never)

      await expect(
        request({ method: "eth_sendTransaction", params: [{}] }),
      ).rejects.toMatchObject({ code: -32000, message: "nonce too low" })
    })

    test("a rejected signature reaches viem as UserRejectedRequestError", async () => {
      const signer = fakeSigner(sendProvider())
      signer.signTypedData.mockRejectedValue(
        Object.assign(new Error("user rejected action"), {
          code: "ACTION_REJECTED",
        }),
      )
      const { walletClient } = createViemClientsFromEthers(signer as never)

      const error = await walletClient
        .signTypedData({ account: ACCOUNT.address, ...TYPED_DATA })
        .catch(e => e)
      expect(
        error.walk((e: unknown) => e instanceof UserRejectedRequestError),
      ).toBeInstanceOf(UserRejectedRequestError)
    })
  })
})
