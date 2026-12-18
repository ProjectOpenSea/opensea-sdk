<p align="center">
  <img src="https://raw2.seadn.io/app_logos/repo-banners/opensea-repo-banner-2026.png" alt="OpenSea" />
</p>

[![Version][version-badge]][version-link]
[![npm][npm-badge]][npm-link]
[![Test CI][ci-badge]][ci-link]
[![License][license-badge]][license-link]
[![Docs][docs-badge]][docs-link]
[![Discussions][discussions-badge]][discussions-link]

# @opensea/sdk <!-- omit in toc -->

TypeScript SDK for [OpenSea](https://opensea.io). Read and filter the orderbook, create and fulfill listings and offers, swap tokens across chains, and subscribe to marketplace events.

## Install

```bash
npm install @opensea/sdk viem
```

Requires Node.js 22.12.0 or newer. `viem` is a peer dependency of both entry points, since
[`@opensea/seaport-js`](https://github.com/ProjectOpenSea/seaport-js) is built on it. New code should
use the viem entry point, `@opensea/sdk/viem`, which never loads ethers. For a project already on
ethers v6, `ethers` is an optional peer dependency: install it (`npm install ethers`) and import from
the ethers entry point, `@opensea/sdk`.

## Get an API key

For quick experiments, request a free-tier key. It needs no signup and expires after 7 days. In code, call `OpenSeaSDK.requestInstantApiKey()` ([example](examples/instant-api-key.ts)), or from the shell:

```bash
curl -s -X POST https://api.opensea.io/api/v2/auth/keys | jq -r '.api_key'
```

For production, create a permanent key at [opensea.io/settings/developer](https://opensea.io/settings/developer). These keys don't expire, get higher rate limits, and can be rotated. See the [API key docs](https://docs.opensea.io/reference/api-keys).

## Quick start

Do not ship your API key in frontend code. See [Security warning](#security-warning).

```typescript
import { createPublicClient, http } from "viem";
import { mainnet } from "viem/chains";
import { OpenSeaSDK, Chain } from "@opensea/sdk/viem";

const publicClient = createPublicClient({
  chain: mainnet,
  transport: http("https://eth-mainnet.g.alchemy.com/v2/YOUR_ALCHEMY_API_KEY"),
});
const sdk = new OpenSeaSDK({ publicClient }, { chain: Chain.Mainnet, apiKey: "YOUR_API_KEY" });
```

To sign, also pass a `walletClient` ([example](examples/viem.ts)). Any viem transport works,
including WebSocket and injected (`custom(window.ethereum)`) ones. A `walletClient` created without
an `account` works too: the SDK acts for the `accountAddress` each call names, if the wallet exposes
it.

With ethers v6, import `OpenSeaSDK` from `@opensea/sdk` and pass a `JsonRpcProvider` or `Signer` in
place of the clients: `new OpenSeaSDK(provider, { chain: Chain.Mainnet, apiKey })`.

In a browser bundle without ethers installed, import from `@opensea/sdk/viem`. The root entry's
ethers adapter calls `require("ethers")` only when an ethers-backed `OpenSeaSDK` is constructed,
but some bundlers try to resolve it at build time.

Neither entry point's type declarations reference ethers types, so a TypeScript project without
ethers type-checks either one, `skipLibCheck` or not.

To sign with a managed wallet (Privy, Turnkey, Fireblocks, Bankr) or a raw private key, wrap a
[`@opensea/wallet-adapters`](https://github.com/ProjectOpenSea/wallet-adapters) adapter in its
viem bridge (wallet-adapters 2.1.0 or later) and pass the result as the `walletClient`
([example](examples/wallet-adapter-listing.ts)). Its ethers bridge does the same for the ethers
entry point. Orders are signed with the adapter's `signTypedData`. Fulfillments, approvals and
onchain cancels go through its `sendTransaction`. The public client handles reads and receipts only. Creating listings
and offers requires an adapter that supports typed-data signing
(`wallet.capabilities.signTypedData`).

## Calling the API

`sdk.api` groups methods by domain: `accounts`, `assets`, `chains`, `collections`, `drops`,
`events`, `keyInfo`, `listings`, `nfts`, `offers`, `orders`, `signals`, `tokens`, `tools` (beta), `transactions` and
`walletAuth`. For example, `sdk.api.collections.getCollection(slug)` or
`sdk.api.offers.getAllOffers(...)`. Search is the one flat method: `sdk.api.search(args)`.

Version 14 removed the older flat methods such as `sdk.api.getCollection(slug)`. Each one maps to
the namespaced method of the same name, except four that were renamed; see the
[API reference](developerDocs/api-reference.md#calling-the-api).

### Pack pulls and API key information

```ts
const pulls = await sdk.api.nfts.getPackPulls({ window: "week", limit: 10 })
const next = pulls.next // pass as cursor with the same filters for the next page
const keyInfo = await sdk.api.keyInfo.getApiKeyInfo()
```

### Optional discovery data

Existing methods accept opt-in data without changing their defaults. `api.collections.getCollectionStats(slug, { volumeTimeframe: "seven_days" })` adds volume history; `api.collections.getCollectionOfferAggregates(slug, { includeDepth: true })` adds capped two-sided depth. `api.nfts.getNFTsByGroup(group, { includeCatalog: true })` requests optional catalog identities. The response omits them before unrestricted public launch or when no identity is available; this option does not bypass lab gating. `api.accounts.getAccount(address, { include: ["wallets"] })` expands public registered wallets.

Use `api.tokens.getTraderLeaderboard({ timeframe: "seven_days", limit: 20 })` for public rankings based on OpenSea token trades. Feed the response's `next` value back as `cursor`, even if the page is short or empty.

Use `api.accounts.getNftPositions(address, { state: "OPEN", limit: 10 })` with an API key and a wallet identity token configured on the client. This reads public history for the requested wallet in verified collections. Money values are decimal strings when available. `limit` caps returned rows, and filters and sorts apply within the most recent 1,000 episodes for the requested state.

Volume history is oldest first. Each bucket has a numeric Unix-seconds `time`, decimal-string `usd`, and `native` currency amount. Missing buckets are omitted, and the current bucket can be incomplete.

`api.nfts.getNFTsByCollection` keeps its first five positional arguments and accepts listing, price, rarity, numeric-trait and ordering filters as a sixth argument. See [the collection NFT parameters](developerDocs/api-reference.md#get-nfts-by-collection). Keep filters and ordering unchanged across cursor pages.

## Swap quotes for agents

`api.tokens.getSwapQuote` accepts `singleTransactionOnly` and `transactionFormat`.
`api.tokens.executeSwap` accepts both options and prepares transaction data for external signing
and submission.

For self-funded Solana v0 swaps, both methods also accept `computeUnitLimit`,
`computeUnitPriceMicroLamports`, and `jitoTipLamports`. Use decimal integer strings for compute
prices and tips. A price of `"0"` disables the priority fee. A tip of `"0"` requests a
route that can run without a canonical tip or bundle. For a positive tip, submit the
signed transaction through a Jito bundle and omit `singleTransactionOnly`.
For one-to-one, same-chain Solana swaps, set `swapProvider: "jupiter"` to require the Jupiter router.
Jupiter still selects its downstream venues and programs. If Jupiter cannot build the route, the
API returns an error.

The SDK returns camelCase response fields. `quote.routes` exposes `fromQuantity`, `toQuantity`,
and nullable `minToQuantity` as raw token-unit strings. The provider reports the minimum when available.
Verify the onchain floor independently. Solana transaction details can include unsigned
`serializedTransaction`, `blockhash`, `lastValidBlockHeight`, `requiresJitoBundle`, and nullable
`marketplaceFeeTransfer`. That field describes the reported OpenSea marketplace fee transfer.

Use an external Solana signer for serialized output, preserve the message bytes, and request a
new quote after its block-height expiry.

## Response casing

The API uses snake_case. The SDK converts response keys to camelCase, and converts camelCase
request bodies and query params to snake_case. You read `collection.bannerImageUrl`; the wire
carries `banner_image_url`.

`@opensea/api-types` describes the wire format, so its types are snake_case. Don't use them to
annotate a value an SDK method returned. TypeScript only rejects that when the wire type has a
required snake_case key somewhere in its tree, so `const account: AccountResolveResponse =
await sdk.api.accounts.resolveAccount(...)` compiles and every snake_case field reads `undefined`
at runtime. Use the SDK's own response type (`ResolveAccountResponse`), or wrap the wire type in
`Camelize<T>`.

Pass `camelizeResponse: false` to skip the conversion for one call. Use it when response keys are
data rather than field names. `getTraits`, for example, is keyed by trait names the collection
chose, so conversion would turn a `dark_brown` trait into `darkBrown` and merge two traits that
differ only in casing. Write it as the literal `false` inline at the call site, or declare the
options object `as const`: `api.get`, `api.post` and `api.request` have an overload for that
literal that returns the raw `T`. A `boolean` variable, or a `const` object that widens `false` to
`boolean`, still skips the conversion at runtime but leaves the declared type as `Camelize<T>`.

[examples/response-casing.ts](examples/response-casing.ts) shows each case, and the type-check
proves which ones compile.

## Examples

Each example is a standalone script that CI type-checks against the current source.

| Example | What it shows |
| --- | --- |
| [instant-api-key.ts](examples/instant-api-key.ts) | Request a free-tier API key and read a collection |
| [viem.ts](examples/viem.ts) | Construct the SDK from viem public and wallet clients |
| [wallet-adapter-listing.ts](examples/wallet-adapter-listing.ts) | Create a listing signed through a `@opensea/wallet-adapters` adapter |
| [wallet-auth.ts](examples/wallet-auth.ts) | Sign in with SIWE, get a scoped token, call wallet-authenticated endpoints, and revoke |
| [cross-chain-mint.ts](examples/cross-chain-mint.ts) | Build the transactions to pay on one chain and mint a drop on another |
| [order-actions.ts](examples/order-actions.ts) | Get the ordered steps to fulfill a listing on EVM or Solana |
| [token-activity-stats.ts](examples/token-activity-stats.ts) | Read precomputed trade count and USD volume for a token |
| [stream-events.ts](examples/stream-events.ts) | Subscribe to marketplace events over WebSocket, and resume after a restart |
| [response-casing.ts](examples/response-casing.ts) | Type SDK responses correctly, and skip the camelCase conversion |

`OpenSeaAuth` holds the SIWE session, so keep the same instance until you revoke. See the
[wallet-auth guide](https://docs.opensea.io/reference/auth).

`OpenSeaStreamClient` (`@opensea/sdk/stream`) subscribes to real-time marketplace events over
the Stream API (`wss://stream-api.opensea.io/subscribe`). It runs in Node 22+ and browsers with no
extra dependencies, and stream events don't count toward your API rate limits.

```typescript
import { EventType, OpenSeaStreamClient } from "@opensea/sdk/stream"

const client = new OpenSeaStreamClient({ apiKey: "YOUR_API_KEY" })

client.subscribe(
  { collections: ["doodles-official"], events: [EventType.ITEM_SOLD] },
  event => console.log(event.seq, event.message.payload.sale_price),
)
```

Leave out `collections` to receive every collection, and `events` to receive every event type. The
client packs up to 50 collections onto each socket, and a socket dropped for up to about 5 minutes reconnects and resumes
without losing or repeating events. Each socket sends a small keepalive every 30 seconds, as the
server closes clients that send nothing for two minutes. If the server can no longer replay what was
missed, the socket stops and `onError` receives a `StreamGapError`: backfill its `gap` range from the
REST events endpoints, then pass its `since` (the last lost event) to `subscribe` to continue after
the gap. A `StreamConnectionError`, when the socket gives up reconnecting, carries `since` as the last
event delivered. The API key never goes in a URL: it is sent in the
`X-API-KEY` header, or, in browsers, which can't set WebSocket headers, in the WebSocket subprotocol
list.

Each new socket checks your API key against its REST read quota, so subscribe to many collections
from one client rather than opening a client per collection. Version 17 replaced the Phoenix (v1)
client and renamed `OpenSeaStreamV2Client` to `OpenSeaStreamClient`. See the
[migration guide](developerDocs/stream-migration.md).

When fulfilling on Solana, run `actions.steps` in order and submit a partially signed transaction
or Jito bundle exactly as the response directs. Don't rebuild it or broadcast it through a public
RPC.

## Documentation

- [Quick start guide](developerDocs/quick-start.md)
- [Getting started guide](developerDocs/getting-started.md)
- [API reference](developerDocs/api-reference.md)
- [Stream migration to version 17](developerDocs/stream-migration.md)
- [Advanced use cases](developerDocs/advanced-use-cases.md)
- [FAQ](developerDocs/faq.md)
- [Contributing](CONTRIBUTING.md)

## Security warning

Don't use this SDK in frontend code. It needs your API key, and anyone can extract a key embedded
in a browser or mobile app, then abuse it or burn through your rate limit.

For a frontend app:

1. Run your own backend that stores the API key.
2. Call `@opensea/sdk` from that backend.
3. Return what the frontend needs, such as transaction parameters.
4. Have users sign transactions in the browser with their own wallet (for example, MetaMask).

## Changelog

- @opensea/sdk: https://github.com/ProjectOpenSea/opensea-sdk/releases
- OpenSea API: https://docs.opensea.io/changelog

## Contributing

Read-only mirror of a private monorepo, updated on each release. Pull requests are welcome, and we bring accepted changes into the monorepo.

## Security

Found a vulnerability? Report it through OpenSea's Bugcrowd program at https://bugcrowd.com/engagements/opensea rather than opening a public issue. See [SECURITY.md](SECURITY.md).

[version-badge]: https://img.shields.io/github/package-json/v/ProjectOpenSea/opensea-sdk
[version-link]: https://github.com/ProjectOpenSea/opensea-sdk/releases
[npm-badge]: https://img.shields.io/npm/v/@opensea/sdk?color=red
[npm-link]: https://www.npmjs.com/package/@opensea/sdk
[ci-badge]: https://github.com/ProjectOpenSea/opensea-sdk/actions/workflows/ci.yml/badge.svg
[ci-link]: https://github.com/ProjectOpenSea/opensea-sdk/actions/workflows/ci.yml
[license-badge]: https://img.shields.io/github/license/ProjectOpenSea/opensea-sdk
[license-link]: https://github.com/ProjectOpenSea/opensea-sdk/blob/main/LICENSE
[docs-badge]: https://img.shields.io/badge/@opensea/sdk-documentation-informational
[docs-link]: https://github.com/ProjectOpenSea/opensea-sdk#documentation
[discussions-badge]: https://img.shields.io/badge/@opensea/sdk-discussions-blueviolet
[discussions-link]: https://github.com/ProjectOpenSea/opensea-sdk/discussions
