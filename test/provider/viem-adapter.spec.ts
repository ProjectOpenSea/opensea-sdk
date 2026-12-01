import { describe, expect, it, vi } from "vitest"
import {
  createViemContractCaller,
  createViemWallet,
} from "../../src/provider/viem-adapter"

describe("createViemWallet: typed-data domain", () => {
  function walletWithSpy() {
    const signTypedData = vi.fn().mockResolvedValue("0xsignature")
    const wallet = createViemWallet({
      publicClient: { waitForTransactionReceipt: vi.fn() } as never,
      walletClient: {
        account: { address: "0x0000000000000000000000000000000000000001" },
        signTypedData,
      } as never,
    })
    if (!("signer" in wallet)) {
      throw new Error("expected the viem wallet to expose a signer")
    }
    return { signer: wallet.signer, signTypedData }
  }

  it("omits chainId rather than passing NaN when the domain has none", async () => {
    const { signer, signTypedData } = walletWithSpy()

    await signer.signTypedData(
      {
        name: "OpenSea",
        version: "1",
        verifyingContract: "0x0000000000000000000000000000000000000002",
      } as never,
      { Test: [{ name: "value", type: "string" }] },
      { value: "hello" },
    )

    const { domain } = signTypedData.mock.calls[0][0]
    expect(domain.chainId).toBeUndefined()
    expect(Number.isNaN(domain.chainId)).toBe(false)
  })

  it("still forwards a chainId that is present", async () => {
    const { signer, signTypedData } = walletWithSpy()

    await signer.signTypedData(
      {
        name: "OpenSea",
        version: "1",
        chainId: 1,
        verifyingContract: "0x0000000000000000000000000000000000000002",
      } as never,
      { Test: [{ name: "value", type: "string" }] },
      { value: "hello" },
    )

    expect(signTypedData.mock.calls[0][0].domain.chainId).toBe(1)
  })
})

describe("createViemWallet: typed-data primaryType", () => {
  function walletWithSpy() {
    const signTypedData = vi.fn().mockResolvedValue("0xsignature")
    const wallet = createViemWallet({
      publicClient: { waitForTransactionReceipt: vi.fn() } as never,
      walletClient: {
        account: { address: "0x0000000000000000000000000000000000000001" },
        signTypedData,
      } as never,
    })
    if (!("signer" in wallet)) {
      throw new Error("expected the viem wallet to expose a signer")
    }
    return { signer: wallet.signer, signTypedData }
  }

  const DOMAIN = {
    name: "OpenSea",
    version: "1",
    chainId: 1,
    verifyingContract: "0x0000000000000000000000000000000000000002",
  } as never

  it("signs the root struct when a dependency is declared before it", async () => {
    const { signer, signTypedData } = walletWithSpy()

    await signer.signTypedData(
      DOMAIN,
      {
        Person: [{ name: "name", type: "string" }],
        Mail: [
          { name: "from", type: "Person" },
          { name: "contents", type: "string" },
        ],
      },
      { from: { name: "A" }, contents: "hi" },
    )

    expect(signTypedData.mock.calls[0][0].primaryType).toBe("Mail")
  })

  it("refuses to guess when two structs both qualify as root", async () => {
    const { signer, signTypedData } = walletWithSpy()

    await expect(
      signer.signTypedData(
        DOMAIN,
        {
          Alpha: [{ name: "n", type: "string" }],
          Beta: [{ name: "n", type: "string" }],
        },
        { n: "x" },
      ),
    ).rejects.toThrow(/ambiguous/)
    expect(signTypedData).not.toHaveBeenCalled()
  })
})

describe("viem adapter: account and chain guards", () => {
  const HOISTED = "0x0000000000000000000000000000000000000001"
  const OTHER = "0x0000000000000000000000000000000000000002"

  function clients(walletChainId = 1, publicChainId = 1) {
    const sendTransaction = vi.fn().mockResolvedValue(`0x${"ab".repeat(32)}`)
    const writeContract = vi.fn().mockResolvedValue(`0x${"ab".repeat(32)}`)
    const signTypedData = vi.fn().mockResolvedValue("0xsignature")
    const walletClient = {
      account: { address: HOISTED, type: "local" },
      chain: undefined,
      getChainId: vi.fn().mockResolvedValue(walletChainId),
      sendTransaction,
      writeContract,
      signTypedData,
    }
    const publicClient = {
      getChainId: vi.fn().mockResolvedValue(publicChainId),
      waitForTransactionReceipt: vi.fn(),
    }
    return {
      params: { walletClient, publicClient } as never,
      sendTransaction,
      writeContract,
      signTypedData,
    }
  }

  const signerOf = (wallet: ReturnType<typeof createViemWallet>) => {
    if (!("signer" in wallet)) throw new Error("expected a signer")
    return wallet.signer
  }

  it("refuses a send that names an address other than the hoisted account", async () => {
    const { params, sendTransaction } = clients()
    const signer = signerOf(createViemWallet(params, { chainId: 1 }))

    await expect(
      signer.sendTransaction({ to: OTHER, from: OTHER }),
    ).rejects.toThrow(`account is ${HOISTED}, so it cannot act for ${OTHER}`)
    expect(sendTransaction).not.toHaveBeenCalled()
  })

  it("refuses a write that names another address in its overrides", async () => {
    const { params, writeContract } = clients()
    const caller = createViemContractCaller(params, { chainId: 1 })

    await expect(
      caller.writeContract({
        address: OTHER,
        abi: [],
        functionName: "transferFrom",
        args: [],
        overrides: { from: OTHER },
      }),
    ).rejects.toThrow("cannot act for")
    expect(writeContract).not.toHaveBeenCalled()
  })

  it("refuses to send or sign when the wallet is on another chain than the SDK", async () => {
    const { params, sendTransaction, signTypedData } = clients(1, 1)
    const signer = signerOf(createViemWallet(params, { chainId: 8453 }))

    await expect(signer.sendTransaction({ to: OTHER })).rejects.toThrow(
      "configured for chain 8453, but the wallet client is on chain 1",
    )
    await expect(
      signer.signTypedData(
        { chainId: 8453, name: "S", version: "1", verifyingContract: OTHER },
        { T: [{ name: "v", type: "string" }] },
        { v: "x" },
      ),
    ).rejects.toThrow("Chain mismatch")
    expect(sendTransaction).not.toHaveBeenCalled()
    expect(signTypedData).not.toHaveBeenCalled()
  })

  it("refuses when the public client is on another chain", async () => {
    const { params, writeContract } = clients(8453, 1)
    const caller = createViemContractCaller(params, { chainId: 8453 })

    await expect(
      caller.writeContract({
        address: OTHER,
        abi: [],
        functionName: "deposit",
        args: [],
      }),
    ).rejects.toThrow("the public client on chain 1")
    expect(writeContract).not.toHaveBeenCalled()
  })

  it("sends when the chains match, with only allowlisted overrides before the call's own fields", async () => {
    const { params, sendTransaction } = clients(8453, 8453)
    const logger = vi.fn()
    const signer = signerOf(createViemWallet(params, { chainId: 8453, logger }))

    await signer.sendTransaction({
      to: OTHER,
      data: "0x1234",
      value: 5n,
      from: HOISTED,
      overrides: {
        gasLimit: 21000,
        maxFeePerGas: "7",
        to: "0x0000000000000000000000000000000000000bad",
        account: "0x0000000000000000000000000000000000000bad",
      },
    })

    const [request] = sendTransaction.mock.calls[0]
    expect(request.to).toBe(OTHER)
    expect(request.data).toBe("0x1234")
    expect(request.value).toBe(5n)
    expect(request.account.address).toBe(HOISTED)
    expect(request.gas).toBe(21000n)
    expect(request.maxFeePerGas).toBe(7n)
    expect(logger.mock.calls[0][0]).toContain("to, account")
  })
})
