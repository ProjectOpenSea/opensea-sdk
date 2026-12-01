---
title: Frequently Asked Questions
category: 64cbb5277b5f3c0065d96616
slug: opensea-sdk-faq
parentDocSlug: opensea-sdk
order: 4
hidden: false
---

- [How do I access the source code?](#how-do-i-access-the-source-code)
- [What chains are supported?](#what-chains-are-supported)
- [Why is there no SDK method for the API request I am trying to call?](#why-is-there-no-sdk-method-for-the-api-request-i-am-trying-to-call)
- [Does the SDK support viem?](#does-the-sdk-support-viem)
- [What changed in v10?](#what-changed-in-v10)

## How do I access the source code?

It's on [GitHub](https://github.com/ProjectOpenSea/opensea-sdk).

## What chains are supported?

See the `Chain` enum in [`src/types.ts`](https://github.com/ProjectOpenSea/opensea-sdk/blob/main/src/types.ts).

## Why is there no SDK method for the API request I am trying to call?

Check the [API reference](api-reference.md) first. The SDK covers most OpenSea API v2 endpoints.

For anything it doesn't cover, call the generic `get` and `post` methods on `OpenSeaAPI` ([`src/api/api.ts`](https://github.com/ProjectOpenSea/opensea-sdk/blob/main/src/api/api.ts)). Pull requests are welcome.

## Does the SDK support viem?

Yes, since v10. Import from `@opensea/sdk/viem` and pass `{ publicClient }` for read-only use or `{ publicClient, walletClient }` to send transactions. The [quick start](quick-start.md) has full examples.

Since v15 the viem entry point does not need ethers at all. `@opensea/seaport-js` 6 is built on viem, so the SDK hands your clients to it as they are, whatever their transport. ethers is an optional peer dependency that only the ethers entry point (`@opensea/sdk`) uses, and you can leave it out of `node_modules`. In a browser bundle, import from `@opensea/sdk/viem` rather than the root entry: some bundlers try to resolve the ethers adapter's `require("ethers")` at build time even though it only runs for an ethers-backed `OpenSeaSDK`.

Any viem transport works, including WebSocket and `custom(window.ethereum)`. The `walletClient` can be created without an `account`, as `createWalletClient({ transport: custom(window.ethereum) })` usually is: the SDK then acts for the `accountAddress` each call names, if the wallet exposes it.

## Do ethers users need viem?

Yes, as an installed package. `@opensea/seaport-js` runs on viem, so `viem` is a peer dependency of both entry points (npm 7 and later and pnpm install peers for you). Your code does not change: the ethers entry point still takes an ethers `Signer` or `JsonRpcProvider`, and sends every request through it.

## What changed in v10?

- New `@opensea/sdk/viem` entry point that takes `{ publicClient, walletClient }` instead of an ethers `Signer | JsonRpcProvider`.
- `OrderSide` values changed from `"ask"`/`"bid"` to `"listing"`/`"offer"`.
- `BigNumberish` is replaced by `Amount` (`string | number | bigint`).
- `Overrides` is replaced by `Record<string, unknown>`.
- TypeChain is gone. Contract ABIs are used directly.
- HTTP calls use native `fetch()` instead of `ethers.FetchRequest`.
- `OpenSeaSigner`, `OpenSeaProvider`, `ContractCaller`, and `OpenSeaWallet` are exported for custom provider integrations.
- The public `sdk.provider` property is removed. Use the provider you passed to the constructor for direct RPC access. `sdk.api` is unchanged.
- The ethers-specific `estimateGas` utility is removed. Use your provider's gas estimation.
