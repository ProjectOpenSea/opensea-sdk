import { ethers } from "ethers"
import { describe, expect, test, vi } from "vitest"
import {
  createEthersContractCaller,
  createEthersWallet,
} from "../../src/provider/ethers-adapter"

const DOMAIN = {
  chainId: 1,
  name: "Seaport",
  version: "1.6",
  verifyingContract: "0x0000000000000068F116a894984e2DB1123eB395",
}
const TYPES = { OrderHash: [{ name: "orderHash", type: "bytes32" }] }
const VALUE = { orderHash: `0x${"12".repeat(32)}` }

const setup = () => {
  const wallet = ethers.Wallet.createRandom(
    new ethers.JsonRpcProvider("http://127.0.0.1:1", 1, {
      staticNetwork: true,
    }),
  )
  const signTypedData = vi.spyOn(wallet, "signTypedData")
  const adapter = createEthersWallet(wallet)
  if (!("signer" in adapter)) throw new Error("expected a signer")
  return { wallet, signer: adapter.signer, signTypedData }
}

describe("ethers adapter: signTypedData with an account", () => {
  test("signs when the account is the signer's, in any case", async () => {
    const { wallet, signer, signTypedData } = setup()

    const signature = await signer.signTypedData(
      DOMAIN,
      TYPES,
      VALUE,
      wallet.address.toLowerCase(),
    )

    expect(signTypedData).toHaveBeenCalledWith(DOMAIN, TYPES, VALUE)
    expect(ethers.verifyTypedData(DOMAIN, TYPES, VALUE, signature)).toBe(
      wallet.address,
    )
  })

  test("signs as the signer when no account is named", async () => {
    const { signer, signTypedData } = setup()
    await signer.signTypedData(DOMAIN, TYPES, VALUE)
    expect(signTypedData).toHaveBeenCalledTimes(1)
  })

  test("refuses another account instead of signing as the signer", async () => {
    const { signer, signTypedData } = setup()
    const other = "0x9999999999999999999999999999999999999999"

    await expect(
      signer.signTypedData(DOMAIN, TYPES, VALUE, other),
    ).rejects.toThrow(`cannot act for ${other}`)
    expect(signTypedData).not.toHaveBeenCalled()
  })
})

describe("ethers adapter: chain and account guards", () => {
  const TO = "0x2222222222222222222222222222222222222222"

  const setupOn = (providerChainId: number) => {
    const provider = new ethers.JsonRpcProvider(
      "http://127.0.0.1:1",
      providerChainId,
      { staticNetwork: true },
    )
    const wallet = ethers.Wallet.createRandom(provider)
    const sendTransaction = vi
      .spyOn(wallet, "sendTransaction")
      .mockResolvedValue({ hash: `0x${"ab".repeat(32)}` } as never)
    const signTypedData = vi.spyOn(wallet, "signTypedData")
    return { wallet, sendTransaction, signTypedData }
  }

  test("refuses to send or sign when the provider is on another chain than the SDK", async () => {
    const { wallet, sendTransaction, signTypedData } = setupOn(1)
    const adapter = createEthersWallet(wallet, { chainId: 8453 })
    if (!("signer" in adapter)) throw new Error("expected a signer")

    await expect(adapter.signer.sendTransaction({ to: TO })).rejects.toThrow(
      "the SDK is configured for chain 8453, but the ethers provider is on chain 1",
    )
    await expect(
      adapter.signer.signTypedData(DOMAIN, TYPES, VALUE),
    ).rejects.toThrow("Chain mismatch")
    expect(sendTransaction).not.toHaveBeenCalled()
    expect(signTypedData).not.toHaveBeenCalled()
  })

  test("refuses a contract write on another chain, or for another account", async () => {
    const { wallet } = setupOn(1)
    const onBase = createEthersContractCaller(wallet, { chainId: 8453 })
    const write = {
      address: TO,
      abi: ["function deposit() payable"],
      functionName: "deposit",
      args: [],
    }

    await expect(onBase.writeContract(write)).rejects.toThrow("Chain mismatch")

    const onMainnet = createEthersContractCaller(wallet, { chainId: 1 })
    await expect(
      onMainnet.writeContract({ ...write, from: TO }),
    ).rejects.toThrow(`cannot act for ${TO}`)
  })

  test("sends when the chains match", async () => {
    const { wallet, sendTransaction } = setupOn(8453)
    const adapter = createEthersWallet(wallet, { chainId: 8453 })
    if (!("signer" in adapter)) throw new Error("expected a signer")

    await adapter.signer.sendTransaction({ to: TO, value: 1n })

    expect(sendTransaction).toHaveBeenCalledTimes(1)
  })
})

describe("ethers adapter: chain binding without trusting the provider", () => {
  const connected = () =>
    ethers.Wallet.createRandom(
      new ethers.JsonRpcProvider("http://127.0.0.1:1", 8453, {
        staticNetwork: true,
      }),
    )

  test("puts the SDK's chain id on every transaction, after the overrides", async () => {
    const wallet = connected()
    const sendTransaction = vi
      .spyOn(wallet, "sendTransaction")
      .mockResolvedValue({ hash: "0xabc", wait: async () => null } as never)
    const adapter = createEthersWallet(wallet, { chainId: 8453 })
    if (!("signer" in adapter)) throw new Error("expected a signer")

    await adapter.signer.sendTransaction({
      to: "0x0000000000000000000000000000000000000001",
      data: "0x",
      value: 0n,
      overrides: { chainId: 1 },
    })

    expect(sendTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ chainId: 8453 }),
    )
  })

  test("refuses to send or sign when the signer has lost its provider", async () => {
    const wallet = connected()
    const adapter = createEthersWallet(wallet, { chainId: 8453 })
    if (!("signer" in adapter)) throw new Error("expected a signer")
    const sendTransaction = vi.spyOn(wallet, "sendTransaction")
    const signTypedData = vi.spyOn(wallet, "signTypedData")
    Object.defineProperty(wallet, "provider", { value: null })

    await expect(
      adapter.signer.sendTransaction({
        to: "0x0000000000000000000000000000000000000001",
      }),
    ).rejects.toThrow("Cannot check the chain")
    await expect(
      adapter.signer.signTypedData(DOMAIN, TYPES, VALUE),
    ).rejects.toThrow("Cannot check the chain")
    expect(sendTransaction).not.toHaveBeenCalled()
    expect(signTypedData).not.toHaveBeenCalled()
  })

  test("refuses a signer with no provider when the SDK is built", () => {
    expect(() =>
      createEthersWallet(ethers.Wallet.createRandom(), { chainId: 8453 }),
    ).toThrow("Signer must be connected to a provider")
  })
})
