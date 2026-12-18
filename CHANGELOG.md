# @opensea/sdk

## 17.0.0

### Major Changes

- c9825ea: `OpenSeaStreamClient` in `@opensea/sdk/stream` is now the client for the Stream API's `/subscribe` endpoint, and the Phoenix (v1) client it replaces is removed.

  - Coming from `OpenSeaStreamV2Client` (16.3.0 and later): rename the imports. `OpenSeaStreamV2Client` is now `OpenSeaStreamClient`, `STREAM_V2_ENDPOINT` is `STREAM_ENDPOINT`, and every `StreamV2*` type and error drops the `V2` (`StreamGapError`, `StreamConnectionError`, `StreamClientConfig`, `StreamSubscribeOptions`, `StreamSubscription`, `StreamEvent`, `StreamGap`, `StreamWebSocket`). Behavior is unchanged.
  - Coming from the Phoenix client: replace each `on*` call with `subscribe({ collections, events }, handler)`, and read the event from `event.message`. The new client resumes after a disconnect of up to about 5 minutes without losing or repeating events (a longer outage is reported as a `StreamGapError`), packs up to 50 collections onto each socket, and keeps the API key out of URLs. The Phoenix-only exports `ClientConfig`, `StreamConnectOptions`, `OnClientEvent`, `Network`, `LogLevel` and `Callback` are removed. `EventType` and the event payload types are unchanged.

  The server keeps serving the Phoenix protocol until February 18, 2027, so projects on 16.x keep working until then. See [the migration guide](https://github.com/ProjectOpenSea/opensea-sdk/blob/main/developerDocs/stream-migration.md).

## 16.6.0

### Minor Changes

- eab1a72: Correct collection and contract NFT list response types to match the API. List items use the generated list NFT shape, and the next cursor can be null or omitted. Callers that relied on detailed item fields or a required cursor must handle those cases.

## 16.5.0

### Minor Changes

- 00ad99b: Add account pack rip history with outcome, category, and cursor filters.
- cede758: Correct the drop list response to use the generated schema. The `next` cursor may be null, so consumers may need to handle null when paginating.
- f1ab1dc: Derive search query arguments from the API schema. The `chains` type now accepts only documented chain identifiers rather than arbitrary strings, which may require callers to narrow their types.
- 22a04db: Expose collection modification, metadata, visibility, and image upload methods on the programmatic CLI client. Correct collection list and ranking response types: list entries use the base collection schema, not the detailed schema, and cursors can be null. This type correction may require consumer changes.
- daf0de9: Correct event response types to match the generated API schema. This can require consumer changes: cursors can be null, and event fields and variants now follow the spec rather than older SDK-specific declarations.
- 389cc74: Send collection, drop, and account list filters as repeated query parameters and omit empty arrays. CLI flags still take comma-separated values.

  The SDK's `getPortfolioHistory` accepts only `timeframe`; use `getPortfolioStats` to filter by chain. The programmatic CLI's profile offers, received offers, listings, and favorites responses now declare nullable `next` cursors. Favorites return summary NFTs, so use an NFT detail lookup when you need fields such as `owners`.

### Patch Changes

- 6dd18af: Clarify account lookup identifiers and the no-cache requirement for wallet-expanded responses.
- dbc5645: Serialize account offer and listing filter arrays as repeated query parameters.
- 8dc1f45: Fix CLI account token chain filter serialization and derive account token query types from the API spec. The CLI `TokenBalanceSortBy` type now uses lowercase API values instead of uppercase values. SDK `GetAccountTokensArgs` now restricts chain and sort values to the spec enums. These type changes can require updates for TypeScript consumers.
- cdd13b2: Serialize portfolio chain filters as a comma-separated list, as required by the API.
- ce05f84: Align collection editing and analytics with the REST API. Use `profile_picture` or `banner_image` when requesting a collection image upload; the SDK now types those two supported values explicitly. The CLI validates collection analytics filters and includes offer aggregates in server-formatted TOON output.
- a5c8c81: Allow `opensea offers traits` to discover all offers in a category with `--mode` alone, and correct SDK documentation for offer pagination, creation actions, and responses.
- d4b1f4c: Send fulfillment quantities as JSON integers and reject values that cannot be represented safely.
- 6c02648: Restrict CLI listing and offer fulfillment to the requested action type, reject NFT operator approvals disguised as payment approvals, preserve cross-chain gas limits and hex transaction values, and clarify that building asset transfer actions never signs or submits them. Add a build-only `opensea listings cross-chain-fulfill --body <path>` mode for full API requests.
- f9a19ac: Correct NFT metadata refresh response types and return the response from the programmatic CLI.
- 7bebd41: Serialize numeric Seaport order parameters in the API's expected JSON format when posting listings and offers.
- 2bf853c: Correct SDK and programmatic CLI offer and listing response cursor types to allow null, as returned by the API. Consumers must handle null before using a cursor for the next page.
- acdb25c: Preserve built criteria when submitting collection and trait offers and reject blank Seaport consideration counts.
- 9420c5e: Clarify that order duration limits are selection bounds, not exact order-creation rejection thresholds.
- 345c927: Clarify that batch token lookup omits tokens not found by the API.
- 0796cf2: Derive the token details response directly from the generated API schema.
- ecb9ffb: Use operation-derived query types for token price history and OHLCV, and omit the OHLCV-only fill option from price-history requests.
- c241f98: Validate account token activity page limits and derive token query types from the API contract.
- Updated dependencies [b88cfa6]
  - @opensea/api-types@0.21.0

## 16.4.0

### Minor Changes

- d50ec00: Add `api.orders.getDurationLimits(orderType)` for `GET /api/v2/orders/duration_limits`: the minimum, maximum and preset durations in seconds for an `item_offer`, `collection_offer`, `trait_offer` or `listing`. Exports the `OrderDurationLimitsResponse` and `OrderDurationLimitsOrderType` types.
- d50ec00: `OpenSeaApiError` gains `codes`: the error body's stable upper-case codes, one per message in `errors` and in the same order (for example `NOT_FOUND`, `RATE_LIMITED` or `BASIC_ITEM_OFFER_MIN_OUTBID_INCREMENT`). Callers can branch on them without reading `responseBody`, which is unchanged. `codes` is undefined when the body has no `codes` array.

### Patch Changes

- db19561: Describe `api.orders.getDurationLimits` results as bounds to choose an expiration from rather than exact rejection thresholds, and move the `getOrderByHash` return type back under its own section in the API reference.
- Updated dependencies [db19561]
- Updated dependencies [d50ec00]
  - @opensea/api-types@0.20.8

## 16.3.0

### Minor Changes

- c28ff8d: Add `OpenSeaStreamV2Client` to `@opensea/sdk/stream` for Stream API v2.

  - `subscribe({ collections?, events?, since? }, handler)` delivers `{ type, seq, message }`, where `seq` is the event's stream ID. Omit `collections` for every collection and `events` for every type. `since` replays events after a stream ID, as far back as the server keeps (about 5 minutes).
  - Connects to `wss://stream-api.opensea.io` by default (v2 is served under `/subscribe`); `stream-api-v2.opensea.io` is also accepted.
  - Subscriptions share sockets: up to 50 collections per socket (`maxCollectionsPerSocket`), with every-collection subscriptions on one more.
  - A dropped socket reconnects and resumes without losing or repeating events. If it can't (the server no longer has the missed events, or `maxFailedConnects` attempts in a row fail), the socket stops and `onError` receives a `StreamV2GapError` or `StreamV2ConnectionError`. Both carry `since`, the stream ID to pass to `subscribe` to resume: the last one delivered, or for a gap the last one lost.
  - Each socket sends `{"type":"ping"}` every 30 seconds once subscribed. The server closes a client that sends nothing for two minutes, so a client that vanished without closing its socket stops holding a server session. It does not answer the server's pings.
  - `subscribe` throws for an event type that isn't an `EventType`. A request the server refuses (close codes 4400-4499, e.g. a `since` in the future) stops the socket at once and reports a `StreamV2ConnectionError` with the server's reason, without retrying.

  **Deprecated:** `OpenSeaStreamClient` (Stream API v1) is marked `@deprecated` in favor of `OpenSeaStreamV2Client`.

  **API keys are now sent in the `X-API-KEY` header, not the URL.** Both clients now keep the key out of URLs and logs:

  - Node and Bun send it in the `X-API-KEY` header.
  - Browsers, whose WebSocket cannot set headers, send it as an `os.key.<key>` WebSocket subprotocol entry. The server never echoes that entry back.
  - A custom `connectOptions.transport` (e.g. `ws`) gets both.
  - `OpenSeaStreamClient` previously sent the key as the `token` URL parameter.

## 16.2.0

### Minor Changes

- 8421f2f: Add read methods and commands for recent public pack pulls and API key information.

### Patch Changes

- f0fe2ff: Sync the account pack rip history OpenAPI types and recognize the `read:packs` wallet auth scope.
- 5651b44: Update the standalone examples to pnpm 12.26.0 without changing their project dependencies or allowing additional build scripts. Keep viem types compatible between development builds of the SDKs and wallet adapters.
- Updated dependencies [020310e]
- Updated dependencies [f0fe2ff]
  - @opensea/api-types@0.20.7

## 16.1.0

### Minor Changes

- e2d217e: Add an optional `contractAddress` argument to `api.offers.getBestOffer`, `api.offers.getOffersByNFT` and `api.listings.getBestListing`. It is sent as `contract_address` and picks which contract the token belongs to in a collection that spans several contracts, where the same token ID can exist on more than one of them.
- e34e32f: Add `collection` to `GetNFTsByAccountOptions`, so `api.nfts.getNFTsByAccount` can return only the account's NFTs in one collection, and an optional `ignoreCachedItemUrls` argument to `api.nfts.refreshNFTMetadata`, sent the same way `validateMetadata` sends it.

## 16.0.0

### Major Changes

- 46693da: `GetSwapQuoteArgs` no longer accepts the deprecated percentage-point `slippage`, and `SwapExecuteRequest` no longer accepts `slippageTolerance`. Use `slippageBps` (basis points, 0 to 5000, 50 = 0.5%). The API still returns the deprecated `slippageTolerance` and `recommendedSlippage` on quotes; read `slippageBps` and `recommendedSlippageBps` instead.

## 15.1.0

### Minor Changes

- c8a64d5: `SaleEvent` has `marketplace`, the venue the sale happened on (`opensea`, `blur`, `magiceden`, and others), or `null` when the sale has no marketplace attribution. `getEventsByAccount` takes `GetEventsByAccountArgs`, which adds a `collection` slug filter; an unknown slug returns a 404.
- 7cbb989: Stream: type the `marketplace` field on `item_sold` payloads (`ItemSoldEventPayload.marketplace`). It names the marketplace the sale happened on, such as `"opensea"`, `"blur"` or `"tensor"`, and is `null` when the sale has no marketplace attribution. It is optional because events from servers that predate the field omit it.

### Patch Changes

- Updated dependencies [c8a64d5]
  - @opensea/api-types@0.20.6

## 15.0.0

### Major Changes

- 18a9ca5: Type `getNFTsByAccount` results as `ListAccountNFTsResponse`, whose `nfts` are the new `AccountNFT` type built from the API's `AccountNft` schema. Each item now exposes `quantity` and `quantityString`, the units the account holds, so ERC-1155 balances are visible in TypeScript. `quantity` is capped at 2147483647; `quantityString` is exact.

  This is breaking at compile time only. The method used to return `ListNFTsResponse`, whose `NFT` items declare fields the account endpoint never sends (`creator`, `owners`, `rarity`, `animationUrl`, `isSuspicious`, `agentBinding`, `agentMetadata`, `subscription`), and those were always `undefined` at runtime. Code that read them now fails to compile; fetch the item with `getNFT` for that detail. `next` is also typed as optional and nullable, matching the response. `getNFTsByCollection` and `getNFTsByContract` still return `ListNFTsResponse`.

- d105ae1: Run on `@opensea/seaport-js` 6, which is built on viem instead of ethers. ethers is now optional, and the viem entry point no longer installs or loads it.

  If you use the ethers entry point (`@opensea/sdk`), your code does not change. `new OpenSeaSDK(signerOrProvider, config)` takes the same ethers `Signer` or `JsonRpcProvider`, and every SDK method keeps its arguments and return values. Two things change in what you install:

  - `viem` (`^2.24.0`) is now a peer dependency, because seaport-js runs on it. npm 7 and later and pnpm install it for you. The SDK builds viem clients over your ethers signer or provider and sends every RPC request, transaction and signature through it, so your node, wallet and signer see the same calls as before.
  - `ethers` moved from `dependencies` to an optional peer dependency (`^6`). If your project imported ethers without listing it, because the SDK used to install it, add it: `npm install ethers`.

  A browser bundle that imports the root `@opensea/sdk` without ethers installed can fail at build time, because some bundlers try to resolve the ethers adapter's `require("ethers")` even though it only runs when an ethers-backed `OpenSeaSDK` is constructed. Import from `@opensea/sdk/viem` in that case.

  If you use the viem entry point (`@opensea/sdk/viem`), ethers is gone from your dependency tree. The SDK hands your `publicClient` and `walletClient` to seaport-js as they are, so any viem transport works, including WebSocket and `custom(window.ethereum)`. A `walletClient` created without an `account` now works too (14.x required one): the SDK acts for the `accountAddress` each call names, as long as the wallet exposes it, and a client with an `account` behaves as before. The ethers bridge that needed an HTTP RPC URL is removed, along with its `rpcUrl` option on the constructor's first argument; delete it if you passed it.

  Other changes:

  - `sdk.seaport` is now a seaport-js 6 `Seaport`. If you call it directly, follow the seaport-js 6 release notes: amounts and identifiers are `bigint`, options take `account` instead of an address argument, `transact()` resolves to the transaction hash, `simulate()` replaces `staticCall()`, and `seaport.seaportAddress` replaces `seaport.contract`.
  - Orders keep the shape the OpenSea API uses. `ProtocolData`, `OrderV2.protocolData` and the orders the SDK posts and returns still carry amounts, identifiers and times as decimal strings, with the salt of an order the SDK creates as 0x-prefixed 32 byte hex, as before. `cancelOrders` and `validateOrderOnchain` still take `OrderComponents` in that shape. The SDK now defines these types itself instead of importing them from seaport-js, and exports `OrderComponents`, `OrderWithCounter`, `OfferItem`, `ConsiderationItem` and `OrderNumberish`.
  - Transactions that go through seaport-js (private-listing fills, `approveOrder`, `validateOrderOnchain`, the onchain cancels) are gas-estimated before they are sent, so one that would revert throws with the decoded Seaport error instead of being mined. Their `overrides` take `gas` or `gasLimit`, `gasPrice`, `maxFeePerGas`, `maxPriorityFeePerGas`, `nonce`, `value` and `authorizationList`, with `gasLimit` mapped to seaport-js's `gas`. seaport-js has no field for other ethers keys such as `accessList`, `type`, `chainId` or `customData`, so the SDK ignores them and says so through its logger. `fulfillOrder` still sends through your signer, and its `overrides` are unchanged.
  - Nothing is signed or sent on the wrong chain. Through seaport-js (creating orders, private-listing fills, `approveOrder`, `validateOrderOnchain`, the onchain cancels), a viem `walletClient` on a different chain from the `publicClient` throws a `SeaportError` with code `CHAIN_MISMATCH`; the ethers entry point builds both clients over one signer or provider, so they always agree. The SDK's own sends and signatures (`fulfillOrder`, `transfer`, `bulkTransfer`, `batchApproveAssets`, `wrapNative`, `unwrapNative`, the offchain-cancel signature) also check that the wallet and the public client (viem) or the provider (ethers) are on the chain the SDK was created for, and throw an error naming both chains if not.
  - `transfer` now checks that `fromAddress` is available through the wallet, as the other send methods do. A viem wallet client created with an `account` refuses a call that names a different address, and the ethers adapter refuses a write for an account other than its signer's, so nothing is sent from an account other than the one named.
  - API orders whose `signature` is `null` work in `isOrderFulfillable` and `approveOrder`.
  - Orders read from the API are validated as they are handed to seaport-js. A malformed address, byte string or number throws a `SeaportError` with code `INVALID_ORDER_JSON` instead of failing onchain.
  - seaport-js waits up to 30 minutes for each approval transaction's receipt (viem's default is three minutes). 14.x waited on ethers' `tx.wait()` with no timeout.
  - `isOrderFulfillable` returns `false` when the simulated `validate` reverts, as it did for an ethers `CALL_EXCEPTION`.
  - Typed data sent to an ethers signer has its addresses checksummed. viem lowercases them, and the SDK restores the checksum; the signature is the same either way.
  - `wrapEth`, `unwrapWeth`, `EventType.WrapEth` and `EventType.UnwrapWeth`, deprecated in 14.6.0, are removed. Call `wrapNative({ amount, accountAddress })` and `unwrapNative({ amount, accountAddress })`, and listen for `EventType.WrapNative` and `EventType.UnwrapNative`. Their string values are still `"WrapEth"` and `"UnwrapWeth"`, so a listener registered by string keeps firing.
  - Node.js 22.12.0 or newer is required, as in 14.x. Node 22 is the oldest supported LTS line.

### Minor Changes

- 5863c4f: The root entry's type declarations no longer reference ethers. `EthersSignerOrProvider`, `EthersSignerLike`, `EthersProviderLike` and `EthersJsonRpcProviderLike` are now structural interfaces that name no ethers types, so a TypeScript project without ethers type-checks `@opensea/sdk` with `skipLibCheck` off. ethers v6 `Wallet`, `JsonRpcSigner`, `JsonRpcProvider` and `BrowserProvider`, from either the CommonJS or the ESM build, are accepted as before.

  The viem entry point accepts a `walletClient` created without an `account`, such as `createWalletClient({ transport: custom(window.ethereum) })`. The SDK acts for the `accountAddress` each call names, provided the wallet exposes it through `eth_accounts`; any other address is rejected as before. A wallet client with an `account` behaves as it did. `offchainCancelOrder` takes an optional trailing `accountAddress`, the order's offerer, which signs the `OrderHash` when `useSignerToDeriveOffererSignature` is set; it defaults to the wallet's account, or the first address an account-less wallet client exposes. `ContractCaller.writeContract` and `OpenSeaSigner.signTypedData` take an optional `from` for adapters whose wallet holds several accounts, and the ethers adapter refuses a `from` that is not its signer's address.

### Patch Changes

- 88c1ee2: The README, developer docs and examples lead with the viem entry point, `@opensea/sdk/viem`, and show the ethers entry point as the option for projects already on ethers. The wallet-adapter example signs through the `@opensea/wallet-adapters` viem bridge, which needs wallet-adapters 2.1.0 or later.
- Updated dependencies [88c1ee2]
  - @opensea/api-types@0.20.5

## 14.6.0

### Minor Changes

- 9dc01c5: Add `wrapNative` and `unwrapNative`, which wrap and unwrap the chain's native token (ETH to WETH, POL to WPOL, AVAX to WAVAX, and so on) and take `amount` instead of `amountInEth`. Add `EventType.WrapNative` and `EventType.UnwrapNative`. `wrapEth`, `unwrapWeth`, `EventType.WrapEth` and `EventType.UnwrapWeth` still work and are deprecated. The event string values are unchanged, so existing listeners keep firing.

## 14.5.1

### Patch Changes

- f45c5bb: Move README code examples into `examples/` files that the package type-check covers, so a renamed method or parameter fails CI instead of leaving a stale README. The type-check found three README examples that did not compile against the current API, now fixed: the CLI client's `apiKey` from an unchecked env var, `toCloudflareHandler` taking the handler config rather than a built handler, and `signX402Payment` taking `signer` rather than `account`.
- 9606355: `transfer`, `wrapEth` and `unwrapWeth` now reject when their transaction fails, after dispatching `TransactionDenied`, instead of logging the error and resolving. That covers a wallet that refuses to send, a failed send or gas estimate, and a transaction that is mined but reverts. `bulkTransfer`, `batchApproveAssets`, `fulfillOrder` and the cancel methods already rejected.
- 3c54cd0: Depend on `@opensea/seaport-js` 5.0.0 instead of 4.x. Seaport 1.6 revert errors such as `InsufficientNativeTokensSupplied` now decode by name, and the installed seaport-js package drops from 11.8 MB to 1.0 MB. The SDK's public API is unchanged.
- Updated dependencies [f45c5bb]
  - @opensea/api-types@0.20.4

## 14.5.0

### Minor Changes

- 351f2f5: Add read methods and CLI commands for public OpenSea token trader rankings and wallet-authenticated NFT position history.
- 5175d71: Expose compute budget and Jito tip controls for unsigned Solana swap quotes and transaction preparation. Add the option to require Jupiter for a one-to-one, same-chain Solana swap.

### Patch Changes

- 3b83c1d: Add `--slippage-bps` to `opensea swaps quote` and `opensea swaps execute`, plus `slippageBps` to the CLI SDK's swap methods, for slippage tolerance in basis points (0 to 5000, 50 = 0.5%). `--slippage` and `slippage` are deprecated: they take percentage points (0.15 = 0.15%). Saved quote summaries show slippage in basis points. The OpenSea SDK docs show `slippageBps` for `getSwapQuote`.
- 5e8f09c: Raise `engines.node` from `>=22.0.0` to `>=22.12.0` to match the unflagged `require(esm)` support needed to load `@noble/hashes` from the CommonJS entry point, align the Node.js requirement in documentation, and add a consumer CJS/ESM import check run at Node 22.12.0 in CI.
- 46d2c20: Reject transactions that are mined but revert instead of reporting them as confirmed. Both wallet adapters' `waitForTransaction` now throw on a reverted receipt, so `fulfillOrder`, cancels, transfers, approvals and WETH wrapping emit `TransactionFailed` and reject. The viem adapter's `sendTransaction().wait()` and `writeContract().wait()` also throw on a reverted receipt, matching ethers. A stream `onError` handler that throws no longer skips sibling subscribers or the channel rejoin after `phx_error`.
- Updated dependencies [5175d71]
- Updated dependencies [c035470]
- Updated dependencies [69e833d]
- Updated dependencies [9b905ae]
  - @opensea/api-types@0.20.3

## 14.4.0

### Minor Changes

- 03673ea: Expose swap quote controls for single transactions and serialized Solana output. Preserve exact raw quantities and fee metadata from the API. Saved CLI quotes include selected controls in their existing MAC. CLI transaction execution remains EVM-only.

## 14.3.0

### Minor Changes

- a48a7ec: Expose opt-in collection volume history and standardized card catalog identities on existing SDK methods and CLI commands after the backend features deploy. Preserve default requests and public catalog launch gating.

## 14.2.0

### Minor Changes

- a3973a8: Add optional filters and analytics to existing collection NFT, offer aggregate, and account methods and CLI commands. Preserve default requests and expose generated collection P&L types. The SDK collection NFT method retains its positional arguments and accepts new filters in a trailing options object.

This release also synchronizes `write:posts` with the deployed scope catalog. OAuth requests that omit an explicit scope list include it.

The generated response types now require `ProfileCollectionResponse.cost_basis_coverage`, `ProfileCollectionResponse.known_basis_quantity`, `SvmTransactionDetailsResponse.requires_jito_bundle`, and `SwapQuoteDetails.routes`. Update typed response fixtures that construct these objects. Existing request arguments remain compatible.

## 14.1.1

### Patch Changes

- a93a5b8: Keep `OPENSEA_SCOPES` and default OAuth authorization requests synchronized with the deployed `write:posts` scope. Update generated response types; typed response fixtures may need the newly required collection basis coverage, known basis quantity, Solana bundle indicator, and swap route fields.
- Updated dependencies [a93a5b8]
  - @opensea/api-types@0.20.1

## 14.1.0

### Minor Changes

- 7e26522: Add creator rarity settings. `api.walletAuth` gains `getCollectionRaritySettings`, `setCollectionRaritySetting` and `revertCollectionRaritySetting`. The CLI adds `opensea collections rarity-settings`, `set-rarity-setting` and `revert-rarity-setting`, and `OpenSeaCLI.collections` gains `raritySettings`, `setRaritySetting` and `revertRaritySetting`. All three need a wallet token with `write:collections`.

### Patch Changes

- f563cba: ERC-1155 drop mints and this week's drop fields.

  CLI: `opensea drops mint` and `opensea drops cross-chain-mint` take `--token-id <id>`, required for an ERC-1155 drop and omitted for an ERC-721 drop. It must be a non-negative decimal integer and is sent unchanged, so IDs above 2^53 keep every digit. The programmatic `DropsAPI.mint` takes `tokenId`. `drops get` now returns each stage's `max_token_supply_for_stage`, and `drops eligibility` returns `mints_remaining` per stage. API errors that carry a `code` print it in the error output, and `STAGE_FEE_BELOW_FLOOR` adds a hint that only the drop's creator can fix it.

  SDK: `buildMintTransaction` and `buildCrossChainMintTransactions` document `tokenId`; the camelized drop types gain `tokenId`, `maxTokenSupplyForStage` and `mintsRemaining` from `@opensea/api-types`.

- Updated dependencies [f563cba]
- Updated dependencies [ec54092]
  - @opensea/api-types@0.20.0

## 14.0.1

### Patch Changes

- 29a3849: `fulfillPrivateOrder` now works with a private listing read from the OpenSea API. The API returns orders with a null `protocolData.signature`, which made the `matchOrders` call fail with `TypeError: Cannot read properties of null (reading 'then')`. When the signature is missing, the SDK now fetches it from the fulfillment data endpoint as the fulfilling account before matching. It also refuses, before asking the API, to fulfill a private listing for any account other than its taker, and rejects fulfillment data that does not describe the requested order (same offerer and salt) instead of submitting a transaction that would revert.

## 14.0.0

### Major Changes

- aac5e9c: Remove the deprecated API surface. Each removed item has a replacement that already shipped in 13.x:

  - The 88 flat `OpenSeaAPI` methods are gone. Call the same method on its namespace with the same arguments, for example `api.getCollection(slug)` becomes `api.collections.getCollection(slug)`. Four were renamed: `api.buildDropMintTransaction` is `api.drops.buildMintTransaction`, `api.buildCrossChainDropMintTransactions` is `api.drops.buildCrossChainMintTransactions`, `api.getDeployContractReceipt` is `api.drops.getDeployReceipt`, and `api.validateNFTMetadata` is `api.nfts.validateMetadata`. The full method-to-namespace table is in the [API reference](https://github.com/ProjectOpenSea/opensea-sdk/blob/main/developerDocs/api-reference.md#calling-the-api). `api.search(args)` is unchanged.
  - Stream: `onItemReceivedOffer`, `EventType.ITEM_RECEIVED_OFFER`, `ItemReceivedOfferEvent` and `ItemReceivedOfferEventPayload` are removed. The Stream API never emitted that event; use `onItemReceivedBid`, `EventType.ITEM_RECEIVED_BID`, `ItemReceivedBidEvent` and `ItemReceivedBidEventPayload`.
  - Stream: the `token` option on `ClientConfig` is removed. Pass `apiKey`. A config with only `token` now throws "An OpenSea API key is required".
  - Auth: `OpenSeaAuthConfig.authBaseUrl` and `LinkWalletWithSiwxOptions.authBaseUrl` are removed; use `apiBaseUrl`. `LinkWalletWithSiwxOptions.statement`, which was already ignored, is removed: the API issues the statement with the wallet-link nonce. The `AuthTokenResponse` type is removed; `OpenSeaAuth` returns `AuthToken`, built from the scoped-token and exchange responses.
  - `OpenSeaRateLimitError` is removed. It was an alias of `OpenSeaApiError`, which carries `statusCode` (429 or 599 on a rate limit), `retryAfter` and `responseBody`.
  - `GetTokensArgs.next` is removed, along with its translation to `cursor`. Pass the previous response's `next` as `cursor` to `api.tokens.getTrendingTokens` and `api.tokens.getTopTokens`.
  - `GetTopPfpCollectionsArgs.chain` is removed, and `api.collections.getTopPfpCollections` no longer sends a `chain` query parameter, which the API deprecated. Pass `chains: [chain]`.

## 13.0.6

### Patch Changes

- e9f01bf: `Camelize` maps template literal pattern keys again, as it did in 13.0.2. A key typed `` `trait_${string}` `` or `` `slot_${number}` `` camelizes to a type that `traitFoo` and `slot1` fit, matching what `camelizeKeysDeep` returns at runtime. Literal keys keep the 13.0.3 rule (`foo__bar` stays `foo_Bar`). Reported in [opensea-sdk#2038](https://github.com/ProjectOpenSea/opensea-sdk/issues/2038).

## 13.0.5

### Patch Changes

- 11c50f9: `new OpenSeaSDK(signer)` and `walletAdapterToEthersSigner(adapter, provider)` now type-check whichever ethers build the value comes from. ethers 6 ships separate ESM and CommonJS declarations whose classes TypeScript treats as unrelated, so an ESM project (`moduleResolution: nodenext`, or `bundler` on TypeScript 5.6 or later) could not pass its own `new JsonRpcProvider(url)` to `new OpenSeaSDK(...)`, and on current TypeScript no project could pass it `walletAdapterToEthersSigner(...)` ([opensea-sdk#2039](https://github.com/ProjectOpenSea/opensea-sdk/issues/2039)). Runtime behavior is unchanged.

  `@opensea/sdk`: the constructor takes `EthersSignerOrProvider`, which adds structural `EthersSignerLike` and `EthersJsonRpcProviderLike` alternatives to the CommonJS `Signer | JsonRpcProvider`. All four types are exported. A `BrowserProvider` is now accepted directly as well.

  `@opensea/wallet-adapters`: the ethers bridge's `provider` parameter, and `connect()`, also take the new exported `EthersProviderLike`, which a CommonJS project's provider satisfies.

- c7dc630: Document that the API refuses `offchainCancelOrder` for a recently created order ("Orders created recently must be cancelled onchain"), and point to `cancelOrder` for the onchain cancel. When `sdk.offchainCancelOrder` gets that error, the thrown message now also names `sdk.cancelOrder(...)`; the error object, its `statusCode` and its `responseBody` are unchanged.

## 13.0.4

### Patch Changes

- a0571fb: Document using a `@opensea/wallet-adapters` wallet as the SDK's signer through its ethers bridge, and test it end to end: listing, offer, fulfillment, onchain cancel and offchain cancel all run through the real SDK and seaport-js against a mocked adapter.

## 13.0.3

### Patch Changes

- 5a42c0a: `Camelize<T>` now keeps the same underscores `camelizeKeysDeep()` keeps at runtime. Only an underscore followed by a lowercase letter or digit is removed, so `{ foo__bar: 1 }` types as `{ foo_Bar: number }` instead of the nonexistent `fooBar`. No OpenSea API field is affected: none of the 733 field and parameter names in the spec camelizes differently. Contributed by @omerbek in [opensea-sdk#2036](https://github.com/ProjectOpenSea/opensea-sdk/pull/2036).

## 13.0.2

### Patch Changes

- f338b0b: Fix `bulkTransfer`, which reverted on every call. It now encodes Seaport's TransferHelper `bulkTransfer(TransferHelperItemsWithRecipient[], bytes32)` (selector `0x32389b71`) with one entry per recipient, instead of a flat item list the contract does not expose. ERC721 items keep `transfer()`'s semantics (no receiver check). `bulkTransfer`'s approval preflight and `batchApproveAssets` now compare each ERC20's allowance with the total across all of its entries, so two transfers of 60 against an allowance of 100 are caught before the transaction instead of reverting onchain. Reported in [opensea-sdk#2035](https://github.com/ProjectOpenSea/opensea-sdk/issues/2035) by @erkancamli.

## 13.0.1

### Patch Changes

- dff0bee: Build with TypeScript 7.0.2. api-types, cli, tool-sdk and wallet-adapters now bundle with tsdown instead of tsup, which does not support TypeScript 7. The published entry points, exports and declared types are unchanged; bundled declarations now ship with `.d.ts.map` files. Projects scaffolded with `tool-sdk init` (cloudflare, express and vercel templates) now start on TypeScript 7.0.2.
- Updated dependencies [dff0bee]
  - @opensea/api-types@0.18.1

## 13.0.0

### Major Changes

- 0335395: **Breaking:** removes the drop item media save by media token.

  SDK: `WalletAuthAPI.saveDropItemMedia` is gone. CLI: `opensea drops save-item-media` is gone.

  The endpoint they called, `POST /api/v2/drops/{slug}/items/media/save`, no longer exists. os2-core deprecated it in ProjectOpenSea/os2-core#60956 and removed it in ProjectOpenSea/os2-core#67914. Its last successful save was on 2026-10-02. Keeping these would mean shipping calls that 404.

  Migration: upload the files under one upload batch id and save them by filename. In the SDK, pass `uploadBatchId` to `createDropItemMediaUpload`, then call `saveDropItemMediaBatch(slug, { upload_batch_id, filenames })`. In the CLI, `opensea drops upload-items <slug> <dir>` does both steps for a folder, and `save-item-media-batch` saves a batch that is already uploaded.

### Minor Changes

- 09ca01f: Add OpenSea signals.

  SDK: `api.signals.getSignal(signalId)` and `api.signals.listSignals(args)` read public signals with an API key. `api.walletAuth.createSignal(body)` and `api.walletAuth.deleteSignal(signalId)` post and delete them with a wallet token holding the `write:posts` scope. New types: `ListSignalsArgs`, `GetSignalResponse` and `ListSignalsResponse`.

  CLI: `opensea signals get`, `list`, `create` and `delete`, and `OpenSeaCLI.signals` with `get`, `list`, `create` and `delete`. Sign in with `opensea auth login --private-key --scopes write:posts` to post or delete; `write:posts` is a preview scope, so browser OAuth login does not offer it yet.

  `list` subjects are `chain` and `contract` for a currency, plus `tokenId` (`--token-id`) for an NFT, or `collection` alone. A page can be empty while `next` is set, so keep paging until `next` is null. Creating a signal is not idempotent.

### Patch Changes

- f07f3d6: `batchApproveAssets` sends each approval from `fromAddress` instead of batching two or more through Multicall3. A token grants an approval to `msg.sender`, so the batched transaction approved Multicall3 and left the owner's assets unapproved. Each contract that needs approval is now its own transaction, and the method returns the last hash. Reported in ProjectOpenSea/opensea-sdk#2033.

  `OpenSeaOAuth` keeps its `timeoutMs` deadline running while it reads a response body. Before, the timer stopped once headers arrived, so a server that sent headers and then stalled the body left discovery, token, device authorization and device polling waiting forever. Reported in ProjectOpenSea/opensea-sdk#2032.

  The rate-limit retry wrapper rethrows a `null` or `undefined` rejection unchanged instead of replacing it with a `TypeError`. From ProjectOpenSea/opensea-sdk#2034.

- Updated dependencies [c0ee307]
- Updated dependencies [355bb4d]
  - @opensea/api-types@0.18.0

## 12.15.0

### Minor Changes

- d3b4487: API parity: expose every query param the spec defines on existing operations.

  - SDK: `getAllOffers` and `getAllListings` take `maker`; `getNFTsByCollection` takes `hasAgentBinding`; `getTraitOffers` accepts `undefined` `type`/`value` plus a `TraitOffersFilters` argument (`mode`, `minValue`, `maxValue`, multi-trait `traits`). The deprecated `OpenSeaAPI` forwarders match.
  - CLI: `tokens trending`/`top` add `--sort-by`/`--sort-direction`; `listings all`/`best`/`best-for-nft` add `--include-private-listings`; `nfts list-by-collection` adds `--has-agent-binding`; `collections top-pfp` adds `--categories`, `--min-floor-price-usd`, `--max-floor-price-usd`; `offers traits` makes `--type`/`--value` optional and adds `--mode`, `--float-value`, `--int-value`, `--min-value`, `--max-value`, `--traits`; `tools search` adds `--source`, `--collection`, `--include-details`; `tools list` adds `--source`. The programmatic `OpenSeaCLI` methods take the same options.

- c8d196b: Add `walletAuth.getWalletLinkNonce()` for `POST /api/v2/accounts/wallets/siwx/nonce`, and type `requestWalletLinkNonce`'s result from `@opensea/api-types` (`get_wallet_link_nonce`). Requires `@opensea/api-types` 0.17.2.

## 12.14.0

### Minor Changes

- 97a9b4f: `linkWalletWithSiwx` now requests its nonce from `POST /api/v2/accounts/wallets/siwx/nonce`, authenticated with the same `authToken` and API key as the link call, and signs the statement that endpoint returns. Previously it used a sign-in nonce from `POST /api/v2/auth/siwe/nonce` and the sign-in statement, so a sign-in signature could be replayed to link a wallet. The new nonce is single-use, valid for 10 minutes, and bound to the token's account. The API keeps accepting the old flow for now and will reject it once clients have migrated, so upgrade before then.

  The new `requestWalletLinkNonce({ authToken, apiBaseUrl?, apiKey?, fetch? })` export returns `{ nonce, statement }` for callers that build the SIWX message themselves; sign the statement verbatim. `requestSiwxNonce` is unchanged and remains the sign-in nonce.

  `LinkWalletWithSiwxOptions.statement` is deprecated and ignored, because the server-issued statement must be signed as-is. `opensea auth link-wallet --statement` is likewise accepted but ignored.

## 12.13.3

### Patch Changes

- ec94228: Stream: calling `disconnect()` from `onError` after a heartbeat timeout, or from an unsubscribe callback settled by that teardown, now leaves the client stopped instead of reconnecting. A `disconnect()` followed by `connect()` in the handler keeps the new socket.

## 12.13.2

### Patch Changes

- c06c3a6: Collection offers made with `traitType` and `traitValue` now send them as a one-element `criteria.traits` array instead of the deprecated single `criteria.trait` field, on both `POST /api/v2/offers/build` and `POST /api/v2/offers`. The API treats the two shapes the same, so the offer is unchanged. The `traitType` and `traitValue` arguments keep working.
- 09ed4ac: `opensea collections top-pfp --chain <chain>` and `OpenSeaCLI.collections.topPfp({ chain })` now send the chain as `chains`, because `GET /api/v2/pfp/top-collections` deprecated its `chain` parameter in favor of `chains`. The ranking is the same. The `getTopPfpCollections` doc comment now points to `args.chains`.
- Updated dependencies [002e5ae]
  - @opensea/api-types@0.17.1

## 12.13.1

### Patch Changes

- 58234c4: Update the README banner to the new OpenSea brand, and use the new brand blue on the CLI's login result page.

## 12.13.0

### Minor Changes

- 77cf7e5: Add collection management and PFP endpoints. The SDK gains `api.collections.getCreatorFeeEnforcement(slug)`, `api.collections.getCollectionPfpProfiles(slug, args?)` and `api.collections.getTopPfpCollections(args)`, plus wallet-authenticated `api.walletAuth.getCollectionMetadata`, `createCollectionPageMediaUpload`, `setCollectionPricingCurrency`, `buildCreatorFeeEnforcementTransactions` and `refreshCollectionMetadata`. The CLI gains `opensea collections trait-floors`, `collections pfp-profiles`, `collections top-pfp`, `tokens payment-token` and `profile shelves`, with `collections.traitFloors`, `collections.pfpProfiles`, `collections.topPfp` and `tokens.paymentToken` on the programmatic client.
- fd907e9: Add `walletAuth.listDropItems(slug, { limit?, next? })` for `GET /api/v2/drops/{slug}/items`, which returns a page of the items saved to a drop, including a draft drop that is not published yet. It needs a wallet token with `write:drops` from the collection owner or an editor, and returns camelized `DropItemsPaginatedResponse` items with a `next` cursor.
- bcf689a: Add `api.walletAuth.getProfileShelves(address)` for `GET /api/v2/profile/shelves`, which returns the shelves a wallet shows on its public profile. It needs only an API key and sends the wallet token as well when the client has one, alongside the existing create, reorder, update and delete shelf helpers.
- 36df83d: Add `api.tools` for the beta tool endpoints: `listTools`, `searchTools`, `getTool`, `getToolActivity` and `reportToolUsage`. `getTool` camelizes the response but returns the tool's `inputs` and `outputs` JSON Schemas with their keys as sent. Saved tools stay on `api.walletAuth`.
- 1edbc0e: Add `uploadToContext(context, file, options?)`, `selectUploadContext(value, index?)` and `UploadContextError` for finishing the upload flows that `walletAuth.createProfileImageUpload`, `createCollectionImageUpload`, `createDropAllowlistUpload`, `createDropCollectionManifestUpload` and `createDropItemMediaUpload` start. `uploadToContext` sends a `Blob`, `ArrayBuffer` or `Uint8Array` to the context's HTTPS storage URL with the global `fetch` (multipart for POST contexts, raw body for PUT), refuses redirects, sends no OpenSea API key or wallet token, and resolves to the `{ token }` for the follow-up call. `UploadContext` is re-exported from `@opensea/api-types`.

### Patch Changes

- Updated dependencies [df922bd]
  - @opensea/api-types@0.17.0

## 12.12.1

### Patch Changes

- 208e051: Stream transport: a caller that removes its handler inside its own join callback no longer causes the next caller on the same topic to miss the join result, and a caller that subscribes from inside a join callback is told once instead of twice. `OpenSeaStreamClient` only logs from these callbacks, so its behavior is unchanged.

## 12.12.0

### Minor Changes

- 92926ec: Add the collection group NFT search and facets endpoints (`GET /api/v2/nfts/group/{group}` and `GET /api/v2/nfts/group/{group}/facets`), which search NFTs across every collection in a group, such as `trading_cards`, by normalized attributes (franchise, grader, grade, subject, year, set, language, edition, product type).

  In the SDK, `api.nfts.getNFTsByGroup(group, args?)` and `api.nfts.getNFTGroupFacets(group, args?)` take `GetNFTsByGroupArgs` and `GetNFTGroupFacetsArgs` and return `GetNFTsByGroupResponse` and `GetNFTGroupFacetsResponse`. Attribute filters are string arrays sent as repeated query parameters, since a comma-joined value is matched as one literal.

  In the CLI, `opensea nfts list-by-group <group>` and `opensea nfts group-facets <group>` take repeatable attribute flags (`--grader PSA --grader CGC`), and the programmatic client gains `nfts.listByGroup` and `nfts.groupFacets`. The CLI HTTP client now sends an array query value as repeated parameters instead of `String(array)`. No existing command passed an array; they join comma-separated values themselves.

## 12.11.4

### Patch Changes

- 8adc30e: Sign-in with Ethereum messages now accept the "Platform Terms of Service" instead of the "OpenSea Terms of Service". The linked URLs are unchanged.
- Updated dependencies [8daac26]
  - @opensea/api-types@0.16.1

## 12.11.3

### Patch Changes

- e83546e: Docs: `_createRateLimitError` carries its own JSDoc again (it had been left above `_createApiError`), the Avalanche case of `getListingPaymentToken` labels its address WAVAX instead of WETH, and the quick start, overview and contributing guides state Node 22 as the minimum, matching `engines.node`.
- 86b3bcd: Stream: removing a listener now also drops that caller's `onSubscribed` and `onSubscribeError` callbacks once it has no handlers left on the topic. Before, a caller that unsubscribed from a topic another listener kept alive was still notified on every rejoin, and repeated add and remove cycles kept growing the topic's callback list.
- Updated dependencies [e83546e]
- Updated dependencies [6b30bd0]
  - @opensea/api-types@0.16.0

## 12.11.2

### Patch Changes

- 731e93d: Docs: the package entry `@example` now passes `apiKey`, and the `snakeizeKeysDeep` JSDoc gives the real output for `URL` (`u_r_l`).
- 75baa66: Stream: a late subscriber to an already-joined topic can no longer stop the server-side filter from widening. Its `onSubscribed` now runs after the widen, fires once when the widened join is accepted rather than before, and a throw from it goes to `onError` instead of escaping `subscribe()`.

## 12.11.1

### Patch Changes

- 5ed79af: `hasErrorCode` returns `false` for `null` and `undefined` instead of throwing a `TypeError`.
- 5ed79af: `Snakeize<T>` no longer puts an underscore before digits or doubles an existing underscore, so it matches what `snakeizeKeysDeep` writes at runtime (`chain2Id` is `chain2_id`, `order_hash` stays `order_hash`).
- 5ed79af: Stream transport: a join reply that arrives after the join was replaced (filter widen, rejoin) or after the topic was unsubscribed no longer fires `onSubscribed` or `onSubscribeError` again.

## 12.11.0

### Minor Changes

- 07d0bdc: Add `walletAuth.saveDropItemMediaBatch(slug, { uploadBatchId, filenames })`, which saves a drop's items from one upload batch by filename (up to 15,000). Pass the same `uploadBatchId`, a UUID you generate once per set of files, to every `walletAuth.createDropItemMediaUpload` call for that set. `walletAuth.saveDropItemMedia`, which saves by media token, is deprecated and keeps working.

### Patch Changes

- Updated dependencies [bab8feb]
- Updated dependencies [07d0bdc]
  - @opensea/api-types@0.15.0

## 12.10.2

### Patch Changes

- a1e4356: Fix the published declarations failing a consumer typecheck with `skipLibCheck: false`. `lib/utils/chain.d.ts` declared `usesNativeStablecoinOffers(chain: Chain): chain is "stablechain" | "arc"`, and TypeScript rejects a predicate whose type is not assignable to its parameter (TS2677). The predicate is now `chain is Chain.Arc | Chain.StableChain`. Runtime behavior is unchanged.
- f5676f0: Document the holder distribution on `api.tokens.getTokenHolders()`: `distribution` carries `totalHolders`, `topHoldersCount`, `topHoldersConcentration`, `healthScore` and `healthLabel`, and is null for tokens the API has not measured. `topOnePercentConcentration` is deprecated in favor of `topHoldersConcentration`. The two new fields are typed through `@opensea/api-types` 0.14.2.
- Updated dependencies [6ffe0c9]
- Updated dependencies [e7882a8]
  - @opensea/api-types@0.14.2

## 12.10.1

### Patch Changes

- Updated dependencies [3f93447]
  - @opensea/api-types@0.14.0

## 12.10.0

### Minor Changes

- fce0d1d: Add `walletAuth` helpers for the drop publish flow: `buildDropPublishTransaction(slug)`, `buildDropUnpublishTransaction(slug)`, `uploadDropMetadataToIpfs(slug)`, `getDropMetadataIpfsProgress(slug, workflowExecutionId)` and `createDropCollectionManifestUpload(slug)`. The manifest helper returns an `UploadContext` whose `fields` are left un-camelized, like the other upload helpers, so they can be submitted unchanged.

## 12.9.2

### Patch Changes

- 7d51b1f: `appendCalldataSuffix` accepts a `null` suffix, which the API returns when a fulfillment has no attribution suffix. Behavior is unchanged: a missing suffix leaves the calldata as is.
- Updated dependencies [7d51b1f]
  - @opensea/api-types@0.13.0

## 12.9.1

### Patch Changes

- 2457887: Price Arc and Stable Chain offers with the six decimals of their USDC / USDT0 default offer currencies instead of 18, in both the ethers and viem entrypoints. Default offer-currency decimals now come from a single per-chain table (`getOfferPaymentTokenDecimals`, `getDefaultPaymentTokenDecimals`, `usesNativeStablecoinOffers`) so further chains with native-stablecoin offer mirrors opt in by adding one entry.

## 12.9.0

### Minor Changes

- cd6e615: Support Arc: offers use the 6-decimal USDC native mirror (0x3600…0000), listings use native USDC, approvals use the OS Ledger conduit. Native (0x0) offer currencies advertised by the API are normalized to the mirror.
- 0c24b3e: Support Stable Chain for offers and listings: offers use the 6-decimal USDT0 native mirror (0x779d…3736), listings use native gUSDT0, approvals use the OS Ledger conduit. Native (0x0) offer currencies advertised by the API are normalized to the mirror.

### Patch Changes

- Stop forwarding `chain` on `getEventsByCollection` and `getEventsByNFT`; only the account events endpoint documents that filter, and the NFT endpoint already carries the chain in its path. Thanks @Osraka ([opensea-sdk#2011](https://github.com/ProjectOpenSea/opensea-sdk/pull/2011), fixes [opensea-sdk#2010](https://github.com/ProjectOpenSea/opensea-sdk/issues/2010)).
- cd6e615: Sync OpenAPI spec: add `arc` chain identifier; agent relationships gain `ConfirmAgentRelationshipRequestBody` and optional `counterparty_account_id` addressing, `AgentRelationshipResponse` drops `initiator_address`/`counterparty_address`/`initiated_by`. `revokeAgentRelationship` serializes whichever counterparty identifier is provided (`counterpartyAccountId` or `counterpartyAddress`).
- Updated dependencies [fbbbea4]
- Updated dependencies [cd6e615]
  - @opensea/api-types@0.12.0

## 12.8.0

### Minor Changes

- 06dcdc3: Type `camelizeResponse: false` accurately on the raw `api.get`, `api.post` and `api.request` escape hatch.

  The option turns off the snake_case to camelCase rewrite for one call, but the declared return type stayed `Camelize<T>` either way. Passing a snake_case `T` therefore produced a type claiming camelCase properties the response did not have, and reading one compiled and returned `undefined`.

  Each of the three methods now carries two signatures. Writing the literal `false` selects the one that returns the raw `T`; every other spelling returns `Camelize<T>` exactly as before. That covers `{ camelizeResponse: false }` written at the call site, an options object declared `as const`, and a spread that keeps the literal.

  Two spellings get `Camelize<T>` back regardless of the value: a `boolean` variable the compiler cannot see the value of, and an options object from a plain `const` declaration, which widens the property to `boolean`. That type is right when the value turns out to be `true` and wrong when it is `false`, which is the original mismatch. Both compile as they did before, so nothing that works today stops working. The README says which spellings land where.

  Potentially breaking for type-checking. A call passing a literal `false` with a snake_case `T` now returns that snake_case type, so code reading a camelCase property off it stops compiling. That code was already reading `undefined` at runtime. Nothing in the SDK's own typed methods changes: `getTraits` is the package's user of the option, and `Camelize<T>` passes index signatures through untouched, so its raw and camelized types are the same.

## 12.7.0

### Minor Changes

- 13db5ef: Expose `include_auto_hidden` on the NFTs-by-account endpoint.

  `GET /api/v2/chain/{chain}/account/{address}/nfts` leaves out NFTs the system hid on its own, which is how airdropped and unsolicited items stay out of a wallet's default view. The spec documents `include_auto_hidden` for callers that want them back, and until now neither package could send it.

  In the SDK, `nfts.getNFTsByAccount` takes a trailing options object: `getNFTsByAccount(address, limit?, next?, chain?, { includeAutoHidden })`. The four positional arguments are unchanged, so existing calls compile and behave as before, and the next filter this endpoint gains goes in the same object instead of becoming a sixth positional argument. The fetcher rewrites the key to `include_auto_hidden`, and a caller who sets nothing sends nothing, which leaves the server default of false in place. The deprecated `api.getNFTsByAccount` passthrough forwards the options too.

  In the CLI, `opensea nfts list-by-account` gains `--include-auto-hidden`, and the programmatic `nfts.listByAccount` gains a matching `includeAutoHidden` option.

  The flag moves only the automatic hiding. NFTs the account holder hid themselves are still not returned, and it does not surface NFTs removed for policy violations.

- e1f390c: Sync the OpenAPI spec and expose the token ranking sort.

  `GET /api/v2/tokens/top` and `GET /api/v2/tokens/trending` now document `sort_by` and `sort_direction`, so `GetTokensArgs` gains `sortBy` and `sortDirection`. Both endpoints previously hardcoded their ordering, one-day volume for top and the trending score for trending, and those remain the defaults when a caller sends neither, so nothing changes for existing callers.

  `sortBy` is typed as `TokenRankingSortBy`, derived from the spec rather than written out, so a key added or removed upstream reaches the union in the same regeneration instead of drifting.

  The sync also documents `include_auto_hidden` on `GET /api/v2/chain/{chain}/account/{address}/nfts`, which includes NFTs hidden automatically because a third party minted or sent them. The SDK and CLI expose it in this same release, so see that entry for the shape.

### Patch Changes

- a2e2cfa: Re-sync the spec after the sort enum casing fix upstream.

  os2-core#56756 changed the published `sort_by` enum on `/tokens/top`, `/tokens/trending` and `/account/{address}/tokens` from `MARKET_CAP` to `market_cap`, so the values match the examples those parameters already carried. The previous sync captured the spec before that landed, so `TokenRankingSortBy` was a union of uppercase values the published spec no longer lists.

  Both spellings work against the API either way. The parameter is parsed through a converter that uppercases before `valueOf`, so casing has never affected the request; what was wrong was the SDK type and the spec disagreeing with each other.

  No consumer is affected: `TokenRankingSortBy` was added in the previous sync and has not been released.

- 8783ee4: `OpenSeaSDK.requestInstantApiKey` now takes the same `options` argument as the `OpenSeaAPI` static it delegates to, so an injected `fetch` reaches the request. It applies to both the ethers and viem entrypoints, and the zero- and one-argument calls are unchanged.

  12.6.0 added the transport option to `OpenSeaAPI.requestInstantApiKey` but not to the SDK wrapper, which forwarded only `apiBaseUrl`. A consumer routing every request through its own transport had to drop the entrypoint the README documents and call the lower-level helper instead, and passing the option to the SDK method failed to compile with `TS2554: Expected 0-1 arguments, but got 2`. Reported in [opensea-sdk#2009](https://github.com/ProjectOpenSea/opensea-sdk/issues/2009).

- Updated dependencies [a2e2cfa]
- Updated dependencies [e1f390c]
  - @opensea/api-types@0.11.1

## 12.6.0

### Minor Changes

- 12f1376: Add `tryDecodeJwtPayload(token)`, the non-throwing form of `decodeJwtPayload`, which returns `null` for a token that is not a readable JWT. `extractLinkedWallets` and `extractOpenSeaScopes` now use it internally; their behavior is unchanged.

  It also gives callers a way to tell an unreadable token apart from one carrying no claims. Both extractors return `[]` for either case, so a caller holding an opaque or corrupted token would otherwise read "no linked wallets" and silently under-report a portfolio. Check `tryDecodeJwtPayload(token) === null` before treating an empty result as complete.

- 3271b5b: Extend the `fetch` transport seam to the rest of the SDK's HTTP. `OpenSeaAuthConfig`, `OpenSeaOAuthConfig` and `LinkWalletWithSiwxOptions` each take an optional `fetch`, and `requestSiwxNonce` and the static `OpenSeaAPI.requestInstantApiKey` take one as an options argument. All default to the global `fetch`, so nothing changes for existing callers.

  `OpenSeaAPIConfig.fetch` covered the API client only, which left a consumer routing every request through a cache, a rate limiter or instrumentation with the login flow and the instant-key request still going straight to the global `fetch`. One transport now covers both, and a test can assert on the requests the auth flow builds without reassigning `globalThis.fetch`.

  The transport type is exported as `FetchImpl`, matching `@opensea/wallet-adapters`. Every call site invokes it with `globalThis` as the receiver, so passing native fetch unbound (`fetch: globalThis.fetch`) works in browsers; a transport the caller bound deliberately keeps its own receiver. Browsers accept a `null` or `undefined` receiver for native fetch and reject any other object with "Illegal invocation", so the explicit `globalThis` is what stops that from depending on how each call site is written.

  A transport installed on the auth helpers sees session cookies, scoped tokens, PKCE verifiers and exchanged JWTs. Treat anything it logs or caches as a credential, and note that none of those responses is cacheable: every one mints, exchanges or revokes a token.

- 77206d0: Export `Camelize`, `Snakeize`, `camelizeKeysDeep` and `snakeizeKeysDeep` from the package root, and document the response-casing contract in the README under "Response casing".

  The SDK rewrites response keys to camelCase, while `@opensea/api-types` describes the snake_case wire. Both are correct on their own, and pairing them is the mistake: a raw wire type used to annotate an SDK return value describes renamed fields that do not exist at runtime. TypeScript rejects that pairing only where the wire type has a required snake_case key somewhere in its tree, so plenty of shapes compile and then hand the reader a value whose renamed fields are all `undefined`. Single-word keys such as `address` have no underscore to rewrite, so they survive and the value looks partly right. One client concluded the API had switched to camelCase and filed it as an API bug.

  `Camelize<T>` was already the return type of every fetcher method but was not exported, so a response with no dedicated alias in this package had no camelized type a caller could write down, and the raw one was the only thing to reach for. `Camelize<SomeWireType>` is now that type.

### Patch Changes

- 71e1597: Fix the salt on single orders. `createListing`, `createOffer`, `createCollectionOffer` and the two `*AndValidateOnchain` wrappers passed `BigInt(salt ?? 0).toString()` to seaport-js, so an omitted salt became the literal string `"0"`.

  seaport-js only generates a salt when the field is `undefined`, and that generated salt carries the domain tag in its first four bytes (`generateRandomSalt(domain)` in `lib/utils/order`). A defined `"0"` suppressed both, which had two consequences. The `domain` argument was inert on every one of those methods, since salt generation is the only place seaport-js reads it during order creation, so onchain attribution never reached the order. And salt is part of the EIP-712 `OrderComponents` hash, so two orders that agreed on every other field, including an explicitly supplied `listingTime` and `expirationTime`, produced the same order hash. Seaport keeps cancellation and fill state per order hash, so re-creating such an order after a cancel or a fill produced an order that could not be filled.

  These methods now leave an omitted salt undefined and let seaport-js generate it, which is what their documentation already claimed. An explicit salt is still honored unchanged.

  `createBulkListings` and `createBulkOffers` already left an omitted salt undefined and are unaffected there, but they tested the salt for truthiness, so an explicit salt of `0` or `0n` was silently replaced with a random one. Both paths now share one helper that keys on `undefined`, so an explicit zero survives as `"0"` everywhere.

  Orders you create without passing `salt` will now have a random salt rather than `0`. Nothing in the SDK derives an order hash ahead of time, so this only affects callers who relied on that value being predictable.

- 8ea9187: `decodeJwtPayload` now rejects a JWT whose payload decodes to something other than an object. `JSON.parse` returns numbers, strings, booleans, arrays and `null` happily, and the function asserted those to `Record<string, unknown>`, so the mistake only surfaced as `undefined` at the claim read.

  This makes `tryDecodeJwtPayload(token) === null` the complete "unreadable token" signal that `extractLinkedWallets` documents. Previously such a token read as decodable and every claim came back empty, which is the silent under-report that guidance exists to prevent.

- Updated dependencies [3a2ff37]
- Updated dependencies [77206d0]
  - @opensea/api-types@0.11.0

## 12.5.0

### Minor Changes

- 4c8b9ab: Add `extractLinkedWallets(accessToken)`, which reads the `linked_wallets` claim so a caller can see every wallet the token's account has registered rather than only the primary `wallet` claim. The claim already contains the token's own wallet, so the result is the complete set and must not be combined with `extractWalletAddress`.

### Patch Changes

- Updated dependencies [3bca418]
  - @opensea/api-types@0.10.0

## 12.4.1

### Patch Changes

- 3920735: Fix documented examples that do not compile, and type-check every doc example in CI.

  The README and developer docs showed snake_case fields on responses the SDK camelizes
  (`asset_events`, `usd_price`, `floor_price`, `contract_standard`, `asset_types`,
  `event_timestamp`), so those reads were `undefined` at runtime. Three stream-migration examples
  called subscription methods on a `client` no snippet ever created. Two cancellation examples fed
  `cancelOrder`/`cancelOrders` the v2 `Listing`/`Offer` shape, which is not the `OrderV2` they take.

  `scripts/verify-doc-examples.mjs` now extracts every TypeScript fence from `README.md` and
  `developerDocs/` and type-checks it against the package's built declarations, so an example naming
  a method or field the package does not ship fails CI instead of reaching a reader.

## 12.4.0

### Minor Changes

- a2d06b9: Expose the per-domain sub-clients on `OpenSeaAPI`, and deprecate the 88 flat methods.

  `api.collections.getCollectionTraitFloors(slug)` now works, along with `api.tokens`, `api.nfts`,
  `api.orders`, `api.offers`, `api.listings`, `api.accounts`, `api.events`, `api.drops`, `api.chains`,
  `api.transactions` and `api.assets`. `api.walletAuth` was already public and is unchanged.

  This is the shape the 12.2.0 release notes assumed and the shape `@opensea/cli` already has. Until
  now `OpenSeaAPI` held each sub-client privately and re-exposed it as a flat method, so adding an
  endpoint took two edits and only one of them was enforced. Skipping the second is what shipped
  `getCollectionTraitFloors` with no way to call it
  ([opensea-sdk#2007](https://github.com/ProjectOpenSea/opensea-sdk/issues/2007)). A method added to a
  sub-client is now reachable as soon as it exists, so that class of bug is gone rather than guarded.

  Nothing breaks. All 88 flat methods keep working and are marked `@deprecated` with the namespaced
  call to use instead, resolved through the four cases where the flat name differs: the note on
  `buildDropMintTransaction` points at `api.drops.buildMintTransaction()`. They are removed in the
  next major.

  `search` has no namespace. `SearchAPI`'s only method is also called `search`, so the property and
  the existing `api.search()` method want the same name and adding it would have to displace a
  working call. `api.search(args)` stays the way to call it. Whether the next major renames it to
  `api.search.query()` is open.

  The tests that guarded the forwarder layer now guard what actually needs it. A compile-time `Pick`
  catches a namespace marked `private`, which is invisible at runtime and would silently remove the
  property from the published type. A frozen list catches a deprecated flat method disappearing
  before the major, which nothing else would notice once the namespaces work. The old assertion, that
  every sub-client method has a forwarder, was removed because it now demands a deprecated forwarder
  for every new method.

- a278c53: Expose `getCollectionTraitFloors` on `OpenSeaAPI`, and fail the build when a sub-client method has no forwarder.

  `getCollectionTraitFloors` shipped in 12.2.0 on `CollectionsAPI`, which `OpenSeaAPI` holds in a
  private field. Nothing forwarded to it, so there was no way to call it: `api.collections` is
  undefined and `api.getCollectionTraitFloors` did not exist. The 12.2.0 release example
  (`sdk.api.collections.getCollectionTraitFloors(slug)`) threw a TypeError before making a request.
  Reported in [opensea-sdk#2007](https://github.com/ProjectOpenSea/opensea-sdk/issues/2007). Call it
  as `sdk.api.collections.getCollectionTraitFloors(slug)`: the namespaces landed in this same
  release, so the shape the 12.2.0 notes advertised now works. The flat
  `sdk.api.getCollectionTraitFloors(slug)` this entry originally pointed at also works and is
  deprecated.

  `subclientReachability.spec.ts` now asserts every sub-client method is reachable on `OpenSeaAPI`,
  so the next one added without a forwarder fails here rather than in a release example. It reads the
  sub-clients off a live instance rather than a list in the test, since a list reintroduces the same
  gap one level up. Four methods are deliberately public under a different name
  (`buildDropMintTransaction`, `buildCrossChainDropMintTransactions`, `getDeployContractReceipt`,
  `validateNFTMetadata`); those are recorded in a `FORWARDED_AS` map that a second assertion checks
  for stale entries, so the map cannot be used to silence a real gap.

  The existing trait-floor tests construct `CollectionsAPI` directly and kept passing throughout, so
  the two added to `api.spec.ts` drive the method from `OpenSeaAPI` with a stubbed transport and
  assert the request URL and the camelized response.

### Patch Changes

- a35490c: Update the docs to the namespaced API, and fix four documented methods that do not exist.

  `api.collections.getCollection(slug)` is the supported call after #691, so the 68 flat call sites
  across `README.md` and `developerDocs/` now use their namespace. The rewrite was driven by the
  `@deprecated` tags in `api.ts`, which were themselves generated from each forwarder's delegation
  target, so the docs cannot name a pairing the code does not have. `README.md` and the API reference
  gained a short section on the namespaces, the `search` exception, and the four methods whose name
  changes as well as their shape.

  Separately, four methods the docs called have never been on `OpenSeaAPI`, so those examples threw
  before making a request. Renaming them was not enough: they also pass a contract address where the
  real methods take a collection slug.

  - `getNFTOffers` is `offers.getOffersByNFT(collectionSlug, identifier, limit, next)`.
  - `getNFTListings` was removed in #276 and has no replacement, because no per-NFT all-listings
    endpoint exists. Its reference section now says so and points at `listings.getBestListing` for one
    NFT and `listings.getAllListings` for a collection.
  - The pagination example called `getOrders({ side, next })`, a shape from before the v2 API. It now
    pages `listings.getAllListings`.
  - The error-handling example called `getOrder({ side, assetContractAddress, tokenIds })`, likewise.
    It now uses `listings.getBestListing`.

  The "check if an NFT has listings" recipe used to test `listings.length`. The best-listing endpoint
  returns 404 when nothing is listed, which the SDK raises rather than returning an empty array, so it
  is now a `try`/`catch` with that stated.

  Three fenced blocks describing event payload shapes were labelled `typescript` while containing a
  bare object literal, and one used `new OpenSeaSDK(...)` with a literal ellipsis. They are now a
  `type` declaration and a `declare const`, so the blocks parse.

  Fenced examples that referenced an SDK export without importing it now import it. `Listing` in the
  rewritten pagination example was one; the other 20 were already there, using `Chain`,
  `AssetEventType`, `CollectionOrderByOption`, `OrderSide` and `NFT`. Two in `stream-migration.md`
  are left alone: `EventType` exists on both the root and the `@opensea/sdk/stream` subpath with
  different shapes, so which one those examples mean is a question for whoever fixes that file.

- e77bf9b: Enforce that an `OpenSeaAPI` forwarder keeps the signature of the method it forwards to.

  Exposing `getCollectionTraitFloors` closed the case where a sub-client method has no forwarder at
  all ([opensea-sdk#2007](https://github.com/ProjectOpenSea/opensea-sdk/issues/2007)). The same design
  has a quieter failure that the reachability test cannot see: a forwarder that exists but no longer
  accepts what the method accepts. A parameter a forwarder omits is not missing from the SDK, only
  from the way anyone can call it, so `getAllListings` dropping `includePrivateListings` would leave
  every caller unable to ask for private listings with the method still present and every existing
  test still green.

  `test/api/forwarderSignatures.spec.ts` compares each forwarder's parameter tuple and return type
  against the method it delegates to, for all 89 pairs. `tsconfig.check.json` includes `test`, so a
  mismatch fails `check-types`. There is no drift today; this keeps it that way. The comparison is
  mutual, so a widened return type fails as well as a narrowed one, and it rejects `any` on either
  side, including under a `Promise`, because `any` is mutually assignable with everything and would
  otherwise satisfy the check it is meant to fail. An assertion ties the hand-written sub-client list
  to the live enumeration the reachability test uses, so a sub-client added and forgotten cannot skip
  the check.

  Both tests now read their exceptions and their sub-client enumeration from
  `test/utils/forwarderContract.ts`, so the four deliberate renames live in one list rather than two
  that drift. No runtime code changes.

## 12.3.0

### Minor Changes

- d9df0e2: Accept an optional `fetch` in `OpenSeaAPIConfig`, used as the transport for every instance request. This is the seam for a cache, a shared rate limiter, retries or request-level instrumentation. Previously the only way to wrap requests was to subclass `OpenSeaAPI` and override a public method, which ties the wrapper to that method's signature and cannot carry extra per-request context. Defaults to the global `fetch`, so existing behavior is unchanged. The transport receives the fully built URL and init, including the API key and auth headers, so treat anything it logs or caches as sensitive.
- 3075f59: Fix two query parameters the API silently ignored, and expose the documented ones that were missing.

  `getTrendingTokens` and `getTopTokens` took a `next` cursor, but those endpoints read `cursor`. The response field is `next` and the request parameter is `cursor`, so feeding the cursor straight back returned the first page every time with no error. `GetTokensArgs.cursor` is the parameter now; `next` is deprecated and forwarded to `cursor`, so existing callers start paginating instead of looping.

  `getEvents` sent a `chain` filter that `GET /api/v2/events` does not document and does not apply, so requests came back unfiltered. It is no longer sent. `getEventsByAccount` is unaffected: its endpoint does document `chain` and does filter.

  Adds documented parameters that were unreachable: `chains` on `GetTokensArgs` and `PortfolioArgs`, and array values for `GetEventsArgs.eventType`, which the spec models as repeatable.

  Adds a drift check that compares each args interface against its operation's documented query parameters in both directions, so a parameter added to the spec or one the server would ignore fails a test rather than shipping.

## 12.2.0

### Minor Changes

- aaff086: Add `collections.getCollectionTraitFloors(slug)`, covering `GET /api/v2/traits/{slug}/floors`. Returns the floor price per trait value for a collection, one entry per text trait value and payment currency that has at least one active listing. Numeric traits are not enumerated there; use `getTraits` for their min/max range. Every floor is denominated on the collection's own chain, identified by the response's `chain` plus each entry's `paymentTokenSymbol`.

## 12.1.1

### Patch Changes

- 5c47045: Percent-encode caller-supplied values in every API path builder. `apiPaths.ts` interpolated slugs, addresses, token ids and transaction hashes into URL paths as bare template literals, so a value containing `/` or `..` re-targeted the request at a different endpoint once the URL was normalized, and a consumer caching by path collided with the endpoint it landed on. The `segment()` helper that `walletAuth.ts` already applied is now shared and applied across all 100 interpolation sites. `getAgentProfileRelationships` no longer encodes at the call site, which would otherwise double-encode.

  `segment()` throws a `RangeError` for a value of exactly `.` or `..`. Encoding cannot neutralize those: the WHATWG URL parser decodes percent-escapes before it removes dot segments, so `%2E%2E` collapses the same way `..` does. No slug, address, token id or transaction hash is `.` or `..`, so the only caller that reaches it is passing unvalidated input.

- 59b7337: Attach `statusCode` to every error thrown for a non-OK API response, not just rate limits. Previously only `_createRateLimitError` set it, so a caller could not tell a 401 from a 404 or a retryable 503 from a permanent 400 without parsing a message built from the response body. Clients that scrub remote error text before surfacing it had no way to recover the status at all, which left them with no honest retry ladder. `OpenSeaApiError` is the type for this; `OpenSeaRateLimitError` remains as an alias with the identical shape.
- Updated dependencies [59b7337]
- Updated dependencies [9baf162]
  - @opensea/api-types@0.9.2

## 12.1.0

### Minor Changes

- b68b01e: Add typed order-action APIs for creating offers, fulfilling listings and offers, and cancelling orders across EVM chains and Solana.

## 12.0.2

### Patch Changes

- b2b07f2: Cancel the rate-limit retry delay when the caller's `AbortSignal` fires

  `RequestOptions.signal` reached each fetch attempt but not the wait between
  them, so aborting during a 429/599 backoff left the promise pending for the
  full `Retry-After` (capped at five minutes) and then started another attempt.
  `get` and `request` now pass the signal into the retry layer, which rejects
  with the existing `Request aborted` error and does not retry.

- b2b07f2: Preserve signed multipart field names in wallet-auth upload contexts

  The four helpers that return an `UploadContext` (`createProfileImageUpload`,
  `createCollectionImageUpload`, `createDropAllowlistUpload`,
  `createDropItemMediaUpload`) no longer camelize their response. `fields` is an
  opaque signed field map that the caller must submit unchanged, so a legitimate
  S3 policy field such as `success_action_status` was being returned as
  `successActionStatus` and the resulting form no longer matched the signed
  policy.

- Updated dependencies [ed91bb6]
  - @opensea/api-types@0.8.11

## 12.0.1

### Patch Changes

- bbbbfea: Pin the wire shape of the agent handshake bodies.

  `proposeAgentRelationship` and `confirmAgentRelationship` take camelCase, like every other default-path write, and `Fetcher.request` converts to the snake_case the API requires. That was already the behavior, but nothing tested it end to end: the existing specs stub the fetcher, so they show the body being handed straight to `request` and never show the conversion. Reading the method alone, a caller can reasonably conclude they must supply `{counterparty_address, caller_role}` themselves, and the API answers a camelCase body with 400 "Missing required field 'counterparty_address'", which does not name the real problem.

  The new test drives the real fetcher and asserts the exact bytes. No behavior change.

- 34d3a50: `cancelOrders` no longer rejects a batch whose orders name the same Seaport protocol address in different letter cases. The addresses were grouped in a `Set` keyed on the raw string, so one protocol counted as several. Thanks to @Mabolla (ProjectOpenSea/opensea-sdk#1999).
- 34d3a50: Providers: infer the EIP-712 primary type as the root of the type graph instead of taking the first key in `types`. Both the viem adapter and the seaport bridge signed the wrong struct when a dependency was declared before the root, and neither refused an ambiguous or circular type set. Both now share one helper and throw rather than guess, matching what ethers does with the same input. Thanks to @Mabolla (ProjectOpenSea/opensea-sdk#1998, #2000).
- 3cc8640: The wire-shape guard added in #646 observes which `input_data` keys the ERC20
  preflight reads by handing it a recording Proxy. That Proxy only had a `get`
  trap, so a refactor to `Object.keys(inputData)` or an `in` test would have
  reached a key without the guard seeing it. It now traps `ownKeys` and `has` too.

  Tests only, no behaviour change.

- ea967e2: The ERC20 fulfillment preflight is now tested against captured
  `POST /api/v2/listings/fulfillment_data` responses rather than a hand-written
  guess at their shape. Four response bodies are committed verbatim, covering both
  call shapes a single-listing fulfillment can return and both an ERC20-priced and
  a native-priced form of each, and the expected payment total comes from the
  listing price a separate endpoint reports.

  A new `erc20FulfillmentWireShape` suite checks every top-level `input_data` key
  the preflight reads against the `input_data` variants declared in the OpenAPI
  spec, so a name the API does not send has to be justified as a deliberate alias
  instead of silently disabling the guard, which is what shipped in #638.

  No behaviour change and no change to the public API. The keys the check inspects
  are observed at runtime through a recording Proxy rather than read out of the
  source text, so a rename or an extracted helper cannot quietly narrow what gets
  checked.

## 12.0.0

### Major Changes

- 75aa2c2: **Breaking:** removes the retired wallet-level agent designation.

  SDK: `WalletAuthAPI.markWalletAsAgent` and `WalletAuthAPI.removeWalletAgentDesignation` are gone. CLI: `opensea accounts mark-agent` and `opensea accounts remove-agent`, along with `client.accounts.markAgent` and `client.accounts.removeAgent` on `OpenSeaCLI`.

  The endpoints they called, `PUT` and `DELETE /api/v2/accounts/wallets/{wallet}/agent`, no longer exist. os2-core removed them in ProjectOpenSea/os2-core#52946: over the 7 days before that, every `PUT` was rejected with 403 by a kill switch and no wallet's agent flag changed at all. Keeping the methods would mean shipping calls that 404.

  An agent is an account, not a flag on a wallet. Use `declareAgentAccount`, `withdrawAgentAccountDeclaration`, and the `proposeAgentRelationship` / `confirmAgentRelationship` / `revokeAgentRelationship` handshake, or the `opensea agent` command group. Both are unchanged by this release.

  `WalletAgentStatusResponse` is no longer re-exported from the CLI's `types/api`, since the schema goes away with the next spec sync.

### Minor Changes

- 6c0ee99: Add SDK and CLI support for agent accounts, so an agent can declare itself and complete the ownership handshake without hand-rolling HTTP.

  An agent is an account, not a flag on a wallet. Ownership is a relationship between two accounts, mutually confirmed. It is a declaration, not an authorization: naming an account as your agent grants it no ability to act for you. It is self-reported and OpenSea does not verify it. An agent can have no owner at all, and at most one confirmed owner. Either side may withdraw or revoke at any time, which deletes the relationship. Only confirmed relationships are public.

  SDK, on `WalletAuthAPI`: `declareAgentAccount`, `withdrawAgentAccountDeclaration`, `proposeAgentRelationship`, `confirmAgentRelationship`, `revokeAgentRelationship`, and `listOwnAgentRelationships`. `AccountsAPI.getAgentProfileRelationships` already covered the public read.

  CLI, a new `agent` group: `declare`, `withdraw`, `propose`, `confirm`, `revoke`, `list`, and `profile`, plus a matching `client.agent` namespace on `OpenSeaCLI`.

  The scopes differ, which is easy to get wrong. Every write takes `write:wallets` but listing your own relationships takes `read:wallets`, so a client driving the whole handshake must request both or the list call returns 403. `read:wallets` is now in `OPENSEA_SCOPES`, so the default OAuth grant carries it.

  The OpenAPI snapshot is refreshed to generate all of this. That also picks up `read:wallets` in `AuthScope`, which was already live in the scope registry but missing from the committed snapshot, so `scripts/check-auth-scope-drift.mjs` was failing on main beforehand.

  `AgentProfileRelationshipsResponse` no longer surfaces `agent_owner_profile` or `public_agent_wallets`. Both read the retired wallet-level designation, are permanently null and empty, and are removed by os2-core AGE-51. Read `agentOwner` and `agents` instead.

  `markWalletAsAgent` and `removeWalletAgentDesignation` are deprecated. They set a flag on a wallet rather than declaring an account, and the server now rejects new designations; only the removal still works, so an account that set the old flag can clear it.

### Patch Changes

- ddadb41: Replace five hand-rolled API types with the generated ones from `@opensea/api-types`.

  `packages/cli/AGENTS.md` and `packages/api-types/AGENTS.md` both say never to hand-roll API request or response types, but these five predate the rule and duplicated schemas the spec already covered.

  In the SDK: `GetChainsResponse` becomes `Camelize<ChainListResponse>`, `DropMintRequest` and `DropMintResponse` become `Camelize<>` of the identically named generated schemas, `ResolveAccountResponse` becomes `Camelize<AccountResolveResponse>`, and `ValidateMetadataResponse` becomes `Camelize<>` of the generated schema, which decomposes into `ValidateMetadataAssetIdentifier`, `ValidateMetadataDetails`, `ValidateMetadataAttribute` and `MetadataIngestionError`. In the CLI: `ValidateMetadataResponse` becomes a `Schemas[...]` re-export, the one declared violation in a file that is otherwise all re-exports.

  No shape change. Each replacement was diffed field by field against the spec, including required and optional, and they match exactly, so this is types-only with no runtime or behavioral effect. Four of the five were already correct re-exports in the CLI and hand-rolled only in the SDK, so the two packages had disagreed about the same names.

- cfbb465: `onItemReceivedOffer` is now a no-op. The Stream API does not emit `item_received_offer` and never has, so the method only ever registered a handler that could not fire. Confirmed against production: four minutes on `collection:*` delivered 736k events across ten event names and this was not among them, while every other type appeared within 1.8s.

  Item-level offers arrive as `item_received_bid`, which carries an identical payload. Use `onItemReceivedBid`.

  The method stays callable so existing code compiles and runs unchanged, and it no longer opens a connection for a topic that yields nothing. `EventType.ITEM_RECEIVED_OFFER`, `ItemReceivedOfferEvent`, and `ItemReceivedOfferEventPayload` are kept for source compatibility but marked deprecated and hidden from the generated docs.

- 6e77b5e: `fulfillOrder` now appends the attribution suffix the fulfillment endpoints return, so fills built by the SDK are attributed to OpenSea onchain. They were not before: the API returns `calldata_suffix` (the first four bytes of `keccak256("api.opensea.io")`) and carries it as trailing calldata on its own transactions, but the SDK re-encodes the call from `input_data` and signed that instead, which dropped it. Seaport reads its arguments from offsets and ignores trailing bytes, so the suffix does not affect execution. A missing or malformed suffix is ignored rather than raised.

  Private listings are unaffected. They are fulfilled locally through seaport-js and never receive API calldata, so there is no suffix to re-attach. `fulfillPrivateOrder` already takes a `domain` for that purpose; `fulfillOrder` neither accepts nor forwards one, so private fills through it stay unattributed.

  `FulfillmentDataResponse` is now derived from `@opensea/api-types` instead of hand-rolled. It had drifted: no `calldataSuffix`, no `valueHex`, four `inputData` members against the spec's seven, and a basic-order member named `basicOrderParameters` where the API sends `parameters`, so that branch never matched and the fallback built the arguments instead. Same result for a single-field struct, so no behavior change there.

- f74c0be: Deduplicate Stream API payload types and logging internals without changing the public API.
- Updated dependencies [5fdac00]
  - @opensea/api-types@0.8.10

## 11.9.0

### Minor Changes

- d355093: Three fixes from community reports on the public mirror, each of which changes behavior for input that previously produced a wrong answer or an unhelpful crash.

  **`getTraits` no longer camelizes its response.** The fetcher rewrites every response's keys from snake_case to camelCase, which is right for the spec-derived endpoints and wrong for this one: its keys are the collection's own trait names and trait values. A `fur_color` trait was reported as `furColor`, and a collection with both `dark_brown` and `darkBrown` values had them merged into one entry whose count was wrong, with nothing in the response to indicate it. `RequestOptions` gains a `camelizeResponse` opt-out, honored by both reads and writes, and `getTraits` is the only caller that sets it. If you have been reading camelized trait keys since 11.0.0, they now come back as the collection authored them. (ProjectOpenSea/opensea-js#1989)

  **`parseUnits` accepts scientific notation from strings.** It only stripped exponent notation when the value was a `number`, so `parseUnits("1e-8", 18)` reached `BigInt` intact and threw `Cannot convert 1e-8000000000000000000 to a BigInt`. Any caller that stringifies an amount first hit this, including the SDK's own `wrapEth`, `unwrapWeth`, and listing/offer price paths, which all call `amount.toString()`. Expansion is now done with string math rather than `Number.prototype.toFixed`, so large values stay exact (`toFixed` corrupts above 2^53 and returns exponential notation again at or above 1e21) and a value below the token's precision throws `Too many decimal places` rather than silently truncating to zero. Malformed input now throws `Invalid decimal value` instead of a raw `SyntaxError` from `BigInt`, and an empty string throws rather than parsing as `0`. (ProjectOpenSea/opensea-js#1990)

  **Private listings reject payment items in different tokens.** `constructPrivateListingCounterOrder` checked that every payment item shared an `itemType` but not that they shared a token, then summed them into a single offer item denominated in the first item's token: 100 TOKEN_A plus 20 TOKEN_B became 120 TOKEN_A. Seaport rejected the resulting match, so the failure surfaced as an onchain revert instead of an SDK error. Token comparison is case-insensitive, so the same address in checksummed and lowercase form is still one currency. (ProjectOpenSea/opensea-js#1991)

- 8527112: Add the OpenSea Stream API client at the `@opensea/sdk/stream` subpath, replacing the standalone `@opensea/stream-js` package.

  The client speaks the Phoenix Channels wire protocol directly instead of depending on `phoenix`, so the subpath resolves to six local files and no third-party runtime code. Importing it pulls in neither ethers nor seaport. The transport sits behind an internal interface so a future Stream API v2, which will not use Phoenix framing, can be added without a breaking change.

  Migrating from `@opensea/stream-js` is mostly an import change. See `developerDocs/stream-migration.md`.

  - Node users no longer need `ws` or `node-localstorage`. Node 22+ and browsers supply a global `WebSocket`, and `sessionStorage` was only read by an unused long-poll fallback.
  - `apiKey` replaces `token` in `ClientConfig`. `token` still works and is deprecated.
  - `connectOptions` is now `StreamConnectOptions` rather than `Partial<SocketConnectOption>` from `@types/phoenix`. Options that only fed the long-poll fallback and binary serializer are gone.
  - Unsubscribing now removes a single handler instead of leaving the whole collection channel. Previously, two subscriptions on one collection meant unsubscribing from one silently stopped the other.
  - `engines.node` is raised to `>=22.0.0`. Node 20 reached end of life in April 2026.

### Patch Changes

- 8715ac2: Point the package metadata at the renamed public repo, `ProjectOpenSea/opensea-sdk`. `repository.url` and `bugs.url` both moved, so the npm page links to the right place rather than relying on GitHub's rename redirect. The npm package name is unchanged.

  Also drops the TypeDoc setup that fed the GitHub Pages site at `projectopensea.github.io/opensea-js`. Nothing published it: no workflow built the `gh-pages` branch, so the site had been serving v8.0.20 docs against a shipped 11.8.0 for months. The `docs-build` and `docs-build-md` scripts, the `typedoc` and `typedoc-plugin-markdown` devDependencies, and `.config/typedoc.json` are gone, along with the dead Coveralls badge (that project returns 403 and no CI job has uploaded coverage in a long time). Method-level reference docs live in `developerDocs/api-reference.md`.

## 11.8.0

### Minor Changes

- 59f9799: Check the payment token before fulfilling an ERC20-denominated listing. `fulfillOrder` now reads the buyer's balance and their allowance for the address Seaport pulls the payment through (the conduit registered for the fulfiller conduit key, or Seaport itself when that key is `bytes32(0)`), and throws an error naming the spender and the exact `approve` amount instead of letting the transaction revert with a bare "execution reverted". Native-priced listings and offer fulfillments are unaffected, and an unreadable response shape or a failed RPC read skips the check rather than blocking the purchase.

### Patch Changes

- c5e2906: `createListingAndValidateOnchain()`, `createOfferAndValidateOnchain()`, `buildListingOrderComponents()` and `buildOfferOrderComponents()` no longer request an EIP-712 signature. They built the order by running seaport-js `executeAllActions()`, which signs, and then discarded the signature before validating the order onchain. Callers got a wallet signature prompt for nothing, and contract accounts that cannot produce an offchain signature could not use the onchain path at all, which is the case it exists for. Token approvals still run, and each is confirmed before the order is validated.

  `validateOrderOnchain()` takes an optional third `protocolAddress` argument and rejects a protocol OpenSea does not support, matching `approveOrder()` and the fulfillment methods.

  Requires `@opensea/seaport-js` 4.2.0, which adds the `executeApprovals()` and `orderComponents` APIs this relies on.

## 11.7.3

### Patch Changes

- 4dd7c67: `cancelOrder()` now returns the cancellation transaction hash, matching `cancelOrders()`. The hash was computed internally and discarded, so callers had no way to track a single-order cancellation. Thanks to @Sertug17 for the fix (opensea-js#1982).
- 280acf2: Fix `WalletAuthAPI.linkWallet()` sending a snake_cased request body. `link_wallet_with_siwx` is camelCase on the wire and `chainArch` is required, so the default conversion renamed it to `chain_arch` and the call failed validation every time. The nested SIWX `message` keys were being renamed too, which the server needs intact to rebuild the message the wallet signed. Thanks to @crazywriter1 for the fix (opensea-js#1988).
- Updated dependencies [d88963f]
  - @opensea/api-types@0.8.8

## 11.7.2

### Patch Changes

- 23a3772: Fix the wallet-auth casing test failing on the public `opensea-js` mirror

  The spec-derived tripwire added in 11.7.1 located `opensea-api.json` at `packages/api-types/opensea-api.json`, which only exists inside the devtools monorepo. On the public mirror the SDK is synced standalone and `@opensea/api-types` is an ordinary npm dependency, so the lookup threw and failed `npm test` during the publish workflow — blocking the 11.7.1 npm release.

  It now resolves `node_modules/@opensea/api-types/opensea-api.json` first, the one path present in both layouts (a workspace symlink in the monorepo, the installed package on the mirror), keeping the monorepo paths as a fallback. No change to what the test asserts.

## 11.7.1

### Patch Changes

- 0031eed: Add SDK and CLI support for wallet visibility and agent profile relationships

  - `@opensea/sdk`: add `WalletAuthAPI.makeWalletPrivate`, `WalletAuthAPI.makeWalletPublic`, and `WalletAuthAPI.getAgentProfileRelationships`.
  - `@opensea/sdk`: export `WalletVisibilityResponse`, `AgentProfileRelationshipsResponse`, `SvmInstructionAccountResponse`, `SvmInstructionResponse`, and `SvmTransactionDetailsResponse` types.
  - `@opensea/cli`: add `accounts make-private`, `accounts make-public`, and `accounts agent-relationships` commands.
  - `@opensea/cli`: export the new wallet visibility, agent relationship, and SVM transaction detail types.

- 7d2dbef: Sync OpenAPI spec: add `stablechain` to `ChainIdentifier`, add `Chain.StableChain` (chain id 988) to the SDK and generated chain maps
- f67fbc6: Fix wallet-auth writes corrupting camelCase request bodies

  `Fetcher.request` snake_cases every body by default, but four wallet-auth endpoints declare **camelCase** properties in their OpenAPI schemas. Those calls were being sent with keys the server doesn't recognise:

  - `setProfileNftPfp` — `contractAddress` and `tokenId` are required, so the call **always failed validation**. It could never succeed.
  - `createProfileImageUpload` — `imageType` and `contentType` are required, so this **always failed** too.
  - `updateProfileSettings` — all fields optional, so the request returned 200 while silently discarding `displayName`, `externalUrl`, `profileImageToken`, and `bannerImageToken`. Only `bio` worked, because it's a single word with no casing to mangle.
  - `cancelOrder` — `offererSignature` was silently dropped, turning a signed cancel into an unsigned one.

  All four now send the body verbatim via `snakeizeBody: false`, the same opt-out the Seaport order and offer helpers already use. Endpoints whose wire format really is snake_case are unchanged.

- Updated dependencies [7d2dbef]
- Updated dependencies [8b7ddd2]
- Updated dependencies [0031eed]
  - @opensea/api-types@0.8.7

## 11.7.0

### Minor Changes

- a093a89: Add first-class SDK and CLI access to materialized token activity stats, with typed window selection and response models.

### Patch Changes

- 954d547: Add typed account agent status fields and helpers to mark or clear registered
  agent wallets from the SDK and CLI.
- Updated dependencies [954d547]
  - @opensea/api-types@0.8.6

## 11.6.0

### Minor Changes

- cba26dd: Add typed SDK and CLI support for building cross-chain drop mint transactions and polling the returned receipt request.

### Patch Changes

- Updated dependencies [cba26dd]
  - @opensea/api-types@0.8.4

## 11.5.1

### Patch Changes

- 8df1f43: Require the collection image MIME type in `walletAuth.createCollectionImageUpload` and allow body-less `walletAuth.cancelOrder` calls when no offerer signature is needed.
- 14fcba5: Add `walletAuth.setProfileNftPfp` and `walletAuth.clearProfileNftPfp` helpers for the new `POST`/`DELETE /api/v2/profile/nft-pfp` endpoints, letting an authenticated wallet set or clear an owned NFT as its profile picture.

## 11.5.0

### Minor Changes

- bf5874d: Add `getAccountTokenActivity` to `TokensAPI` and `OpenSeaAPI` for `GET /api/v2/account/{address}/token-activity`. Derive `Contract`, `TokenBalance`, `GetTrendingTokensResponse`, `GetTopTokensResponse`, `GetAccountTokensResponse`, `CollectionSearchResult`, `TokenSearchResult`, `NftSearchResult`, `AccountSearchResult`, `SearchResult`, and `SearchResponse` from `@opensea/api-types` schemas with nullable-field overrides where the live API returns `null` for optional fields.
- bf5874d: Update `Token` and `GetTokenResponse` to derive from the OpenAPI `TokenResponse` and `TokenDetailedResponse` schemas, exposing new fields including `usdPrice`, `isVerified`, `marketCapUsd`, `volume24h`, `priceChange24h`, `holdersCount`, `createdAt`, `genesisDate`, `description`, `stats`, `socials`, and `status`.

### Patch Changes

- 9bc9708: Require explicit scopes for private-key CLI login, and add typed SDK helpers for the wallet-authenticated social and saved-tools REST endpoints.

## 11.4.9

### Patch Changes

- 06e96e1: Use the current SIWE session, scoped-token creation, token-exchange, session refresh, and session-only revocation endpoints in the SDK and CLI.
- feb1446: Sync OpenAPI spec: add `/api/v2/saved-tools` (GET/POST/DELETE) beta endpoints and `read:tools`/`write:tools` auth scopes, new saved-tool schemas, and additive token fields (`is_verified`, `holders_count`, `created_at`, `genesis_date`, `description_source`, `subreddit_identifier`). Adds `OPENSEA_SCOPES.READ_TOOLS`/`WRITE_TOOLS` to the SDK.
- Updated dependencies [feb1446]
  - @opensea/api-types@0.8.2

## 11.4.8

### Patch Changes

- fa2a24e: Add the canonical `read:social` and `write:social` wallet-auth scopes.
- Updated dependencies [66396b6]
- Updated dependencies [fa2a24e]
- Updated dependencies [333104e]
- Updated dependencies [d7a44df]
  - @opensea/api-types@0.8.1

## 11.4.7

### Patch Changes

- b6abc18: Reject explicit empty OAuth scope lists to prevent the authorization server from expanding them to every account role.

## 11.4.6

### Patch Changes

- a410930: Request Zitadel's role-specific scopes so OAuth tokens are limited to the OpenSea scopes the client asked for.

## 11.4.5

### Patch Changes

- d10626b: Add an `opensea whoami` command that displays the current wallet identity,
  scope source, and expiry, with unverified JWT diagnostics available through an
  explicit flag. Expose whether OAuth scopes came from the authorization-server
  response or a JWT fallback.

## 11.4.4

### Patch Changes

- d846160: Use the current OpenSea API endpoints for SIWE login, scoped-token exchange, refresh, revocation, and wallet-link nonces.

## 11.4.3

### Patch Changes

- b64a4d5: Require complete OAuth wallet sessions, retain refresh tokens during rotation, validate the CLI auth store, and preserve case-sensitive wallet addresses.

## 11.4.2

### Patch Changes

- 5966017: Keep the default SDK test suite offline by blocking unmocked network requests and running live API and RPC checks through the integration suite.

## 11.4.1

### Patch Changes

- 71ae9ee: Keep OAuth scope status aligned with the OpenAPI scope catalog when the token endpoint omits its `scope` field.

## 11.4.0

### Minor Changes

- df2b152: Add SIWX wallet-link helpers for nonce, message, and link flows.
- 4bef9a5: Add typed `api.walletAuth` helpers for all 29 scoped wallet operations.

### Patch Changes

- 2459068: Align wallet-auth scope metadata with the production OpenAPI specification.
- 0df96eb: Enable Seaport support for Robinhood chain. Canonical Seaport 1.6 is deployed on Robinhood (chain id 4663) and configured in the marketplace backend, so the payment-token helpers no longer throw for it: offers use WETH `0x0bd7d308f8e1639fab988df18a8011f41eacad73`, listings use native ETH, and the chain uses the same default conduit as Abstract, HyperEVM, and Monad.
- Updated dependencies [df2b152]
- Updated dependencies [2459068]
- Updated dependencies [4bef9a5]
  - @opensea/api-types@0.8.0

## 11.3.0

### Minor Changes

- df2b152: Add public SIWX wallet-link support for agents: export nonce generation, message signing, and wallet-link verification helpers (`generateSiwxNonce`, `generateSiwxMessage`, and `verifyWalletLink` functions) from `src/auth/siwx.ts` for integrating keyless wallet-link flows in autonomous agent environments.

### Patch Changes

- 0df96eb: Enable Seaport support for Robinhood chain (4663): canonical Seaport 1.6 is now configured for Robinhood, enabling payment-token helpers and offer/listing generation. Robinhood uses WETH `0x0bd7d308f8e1639fab988df18a8011f41eacad73` for offers, native ETH for listings, and the same default conduit as Abstract, HyperEVM, and Monad.
- ba30caf: Fix `parseUnits` to correctly handle string inputs with scientific notation (e.g., `"1e-8"`, `"1E6"`). Previously only number-type values were normalized, causing SyntaxError for string scientific notation. Fixes ProjectOpenSea/opensea-js#1978.
- Updated dependencies [df2b152]
  - @opensea/api-types@0.7.0

## 11.2.0

### Minor Changes

- ef89be8: Add SIWE authentication helpers: `OpenSeaAuth` class with authenticate, getValidToken, and revoke methods. Support `authToken` and `authBaseUrl` in `OpenSeaAPIConfig` for wallet-authenticated endpoints.
- e61a57c: Add `OpenSeaOAuth` OAuth 2.1 helper (authorization-code + PKCE, device authorization grant, refresh, and revoke) for keyless login against the OpenSea authorization server. Exposes `OpenSeaOAuthConfig`, `OAuthToken`, and related types, plus a `decodeJwtPayload` utility for reading token claims.
- ef89be8: Add `OPENSEA_SCOPES`, `OpenSeaScope`, and `ALL_SCOPES` exports — scope constants derived from the OpenAPI spec's `AuthScope` schema (via `@opensea/api-types`), with compile-time assertions that fail the build if they drift from the spec.
- c460fc1: Add wallet trading P&L methods to `OpenSeaAPI`: `getWalletPnl`,
  `getWalletClosedPositions`, and `getWalletTokenTransfers`, with camelized
  `WalletPnlResponse`, `ClosedPositionsResponse`, and
  `PositionTokenTransfersResponse` types plus `WalletClosedPositionsArgs` /
  `WalletTokenTransfersArgs` query args.

### Patch Changes

- b816727: Add missing chain payment-token mappings for Soneium and AnimeChain, and make Solana/Hyperliquid fail fast with clear unsupported-chain errors for OpenSea Seaport offer/listing helpers. This fixes the chain helper drift tracked in ProjectOpenSea/opensea-js#1975.
- c9d8cb1: Recreate the community fixes from ProjectOpenSea/opensea-js#1974 and ProjectOpenSea/opensea-js#1976: validate `amount` before `parseUnits` in `_getPriceParameters`, and reject `cancelOrders` batches that mix protocol addresses. Also add a runtime chain-helper exhaustiveness guard so new `Chain` values are consciously categorized.
- e59df7f: Sync OpenAPI spec: add tool activity endpoint, `robinhood` chain, `source`/`collection` search filters, `calldata_suffix` on fulfillment, SIWX wallet-link endpoint (`POST /api/v2/accounts/wallets/siwx` with `LinkWalletSiwxRequest`/`WalletLinkResponse`), re-published `GET /api/v2/account/{address}/favorites`, and the new `write:wallets` auth scope (also added to the SDK's `OPENSEA_SCOPES`)
- Updated dependencies [e59df7f]
- Updated dependencies [c460fc1]
- Updated dependencies [ef89be8]
  - @opensea/api-types@0.6.0

## 11.1.2

### Patch Changes

- Updated dependencies
  - @opensea/api-types@0.5.0

## 11.1.1

### Patch Changes

- fix: correct `GetSwapQuoteArgs` to match the swap quote endpoint. `getSwapQuote` now takes `{ fromChain, fromAddress, toChain, toAddress, quantity, address, slippage?, recipient? }`, matching `GET /api/v2/swap/quote` (the previous `{ tokenIn, tokenOut, amount, chain }` shape did not map to the endpoint's query params).

## 11.1.0

### Minor Changes

- 8fa9fb5: Expose the new `token/{chain}/{address}/holders` and `token/{chain}/{address}/liquidity-pools` endpoints across SDK, CLI, and skill.

  ## SDK (`@opensea/sdk`)

  - `OpenSeaAPI.getTokenHolders(chain, address, args?)` → `TokenHoldersResponse` — paginated holders (`limit`, `cursor`, `sortBy: "QUANTITY"`, `sortDirection`) plus aggregate distribution health (`STRONG | HEALTHY | CONCERNING | BAD`).
  - `OpenSeaAPI.getTokenLiquidityPools(chain, address, args?)` → `TokenLiquidityPoolsResponse` — pools with pool type, USD reserves, bonding-curve progress, graduation flag.
  - New type exports: `TokenHoldersResponse`, `TokenHoldersArgs`, `TokenLiquidityPoolsResponse`, `TokenLiquidityPoolsArgs`.
  - New path helpers in `apiPaths.ts`: `getTokenHoldersPath`, `getTokenLiquidityPoolsPath`.

  ## CLI (`@opensea/cli`)

  - `opensea tokens holders <chain> <address> [--limit] [--next] [--sort-by] [--sort-direction]`
  - `opensea tokens liquidity-pools <chain> <address> [--limit]`
  - SDK class additions: `OpenSeaCLI.tokens.holders(...)`, `OpenSeaCLI.tokens.liquidityPools(...)`.
  - New type re-exports: `TokenHoldersResponse`, `TokenLiquidityPoolsResponse`.

  ## Skill (`@opensea/skill`)

  - `tokens/opensea-token-holders.sh <chain> <address> [limit] [cursor] [sort_by] [sort_direction]`
  - `tokens/opensea-token-liquidity-pools.sh <chain> <address> [limit]`
  - Documentation: added rows to `SKILL.md` (Investigation Scripts) and `references/rest-api.md` (Tokens).

  Bumps consume `@opensea/api-types` 0.4.3 (released alongside, see the spec-sync PR for full schema details).

### Patch Changes

- Updated dependencies [96928f4]
- Updated dependencies [90702a7]
  - @opensea/api-types@0.4.3

## 11.0.0

### Major Changes

- e7deba3: Rebuild the SDK's type layer on `@opensea/api-types` with automatic case translation at the fetcher boundary. Consumer API stays camelCase; underneath, the fetcher snakeizes outgoing query params and POST bodies and camelizes responses, so the SDK no longer ships hand-rolled response shapes.

  ## What changed

  ### Types are sourced from `@opensea/api-types`

  The Order family, NFT/Trait, Drop family, Collection, Account, Payment, Chain, Token, and event response shapes now derive directly from the generated OpenAPI types via a generic `Camelize<T>` mapper. When the API spec gains a field, the SDK type picks it up automatically — no per-endpoint converter to keep in sync. The old `utils/converters.ts` is gone.

  ### Case translation at the fetcher boundary

  `utils/case.ts` ships two utilities:

  - `camelizeKeysDeep<T>` / `Camelize<T>` — walks the API response and rewrites snake_case keys to camelCase.
  - `snakeizeKeysDeep<T>` / `Snakeize<T>` — the inverse, applied to query params and POST bodies on the way out.

  Consumers always see camelCase; the API always sees snake_case. No converter drift, no field-name typos.

  ### Narrowing intersections preserved

  Where the OpenAPI spec is too loose, the SDK still narrows:

  - `Listing.type` is the `OrderType` enum (spec ships plain `string`).
  - `Listing.status` / `Offer.status` are the `OrderStatus` enum.
  - `Order` / `Offer` / `Listing` `.protocolData` is the seaport-js `OrderWithCounter` (the SDK passes it directly to Seaport).

  ### Shape changes consumers should know about

  These come from aligning with what the API actually returns:

  - `Order.protocolData` and `Order.protocolAddress` are **optional**. They're populated on every endpoint except the profile listings/offers endpoints, where the API intentionally returns null for performance. Code that reads them unconditionally needs a guard.
  - `Order` base type no longer carries `price` — only `Offer` and `Listing` do (matching the API).
  - `Offer` and `Listing` gain `remainingQuantity` (required), `orderCreatedAt`, and `asset?: OrderAsset` (the field added in ProjectOpenSea/os2-core#42022 for profile endpoints).
  - `NFT` is now `NftDetailed` — gains `displayImageUrl`, `displayAnimationUrl`, `originalImageUrl`, `originalAnimationUrl`, `animationUrl`, `isSuspicious`, `subscription`, `owner.quantityString`. Drops stale `rarity.{score,calculatedAt,maxRank,tokensScored,rankingFeatures}` that weren't actually in the spec.
  - `TokenBalance` gains optional `status`, `baseTokenLiquidityUsd`, `quoteTokenLiquidityUsd`.
  - `RarityStrategy` is now `Camelize<Rarity>` from api-types — `{ strategyId, strategyVersion, rank? }`. The previous extra fields (`calculatedAt`, `maxRank`, `tokensScored`) were spec-incomplete patches.
  - `GetCollectionResponse` is now an alias for `OpenSeaCollection` — the previous `{ collection: OpenSeaCollection }` wrapper never matched the actual API response.
  - Acronym casing follows generic snake→camel rules: `is_nsfw` → `isNsfw` (not `isNSFW`).
  - `PaymentToken.image` (was `imageUrl`) — the spec uses `image`; the previous converter renamed it. Code reading `paymentToken.imageUrl` should switch to `paymentToken.image`.

  ### Removed

  - `utils/converters.ts` (`collectionFromJSON`, `accountFromJSON`, `paymentTokenFromJSON`, `feeFromJSON`, `rarityFromJSON`, `pricingCurrenciesFromJSON`) and the corresponding test file.

  ### Surfaces the new `Order.asset` field

  Profile endpoints (`/account/{address}/listings`, `/offers`, `/offers_received`) now expose `asset: { identifier?: string; contract: string }`, so consumers no longer have to parse Seaport `protocolData.parameters.offer[0]` to identify the NFT.

### Patch Changes

- fb03c09: Source `EventPayment`, `EventAsset`, `GetNFTResponse`, `BuildOfferResponse`, and `CancelOrderResponse` from `@opensea/api-types` instead of hand-rolling them. Same shapes consumers see today (after camelize at the fetcher), now auto-tracking the OpenAPI spec.

  - `EventPayment` → `Camelize<Payment>`
  - `EventAsset` → `Camelize<Nft>` (gains `original_image_url`, `original_animation_url`, and `traits` fields the API also returns)
  - `GetNFTResponse` → `Camelize<NftResponse>`
  - `BuildOfferResponse` → `Camelize<BuildOfferResponse>` (api-types ships this with camelCase keys natively)
  - `CancelOrderResponse` → `Camelize<CancelResponse>`

  The narrow event types (`ListingEvent`, `OfferEvent`, `TraitOfferEvent`, `CollectionOfferEvent`, `OrderEvent`, `MintEvent`, `SaleEvent`, `TransferEvent`) and `AssetEvent` union keep their existing SDK definitions — they're refinements that narrow `eventType` to specific enum values, which the api-types `OrderEvent`/`SaleEvent`/`TransferEvent` schemas don't model.

- 68b07cb: Fix critical bugs introduced by the api-types migration where unconditional body snakeize corrupted Seaport-shaped POST payloads.

  ## What was broken

  The OpenSea OpenAPI spec is **mixed-casing**: outer envelope keys are snake_case (`protocol_address`, `protocol_data`, `order_hash`) but inner Seaport struct keys are camelCase to mirror the on-chain struct (`parameters.startTime`, `parameters.endTime`, `parameters.orderType`, `parameters.zoneHash`, `parameters.conduitKey`, `parameters.totalOriginalConsiderationItems`, `parameters.offer[].itemType`, `parameters.offer[].identifierOrCriteria`, etc.). A few top-level request fields are also camelCase per spec: `CancelRequest.offererSignature`, `CriteriaObject.numericTraits`.

  The blanket `snakeizeKeysDeep(body)` at the fetcher boundary recursively rewrote every inner key to snake_case, breaking:

  - `postListing` / `postOffer` — Seaport `parameters` sent with snake_case keys the API rejected (or that no longer matched the EIP-712 signature digest).
  - `offchainCancelOrder` — `offererSignature` shipped as `offerer_signature`, silently dropping the cancel signature.
  - `buildOffer` / `postCollectionOffer` — `criteria.numericTraits` shipped as `numeric_traits`, broadening trait offers to the whole collection.

  ## Fix

  Added `snakeizeBody?: boolean` (default `true`) to the public `Fetcher.post()` method. Internal callsites whose wire bodies contain camelCase keys now pass `snakeizeBody: false` and emit bodies in exact wire shape:

  - `OrdersAPI.postListing`, `OrdersAPI.postOffer` — outer `protocol_address` snake_case; inner `parameters` preserved camelCase via spread of the Seaport `OrderWithCounter`.
  - `OrdersAPI.offchainCancelOrder` — body `{ offererSignature }` preserved.
  - `OffersAPI.buildOffer`, `OffersAPI.postCollectionOffer` — outer `protocol_address` / `protocol_data` / `offer_protection_enabled` snake_case; `criteria.numericTraits` preserved camelCase.

  The default behavior (snakeize-all) is unchanged for any caller of `api.post()` that doesn't hit a mixed-casing endpoint.

  ## Other related fixes

  - `OpenSeaAPI.requestInstantApiKey` (and the `OpenSeaSDK` passthrough) now camelizes its response — previously it called `fetch()` directly and returned snake_case despite the typed surface promising `{ apiKey, expiresAt, ... }`. JSDoc examples on both methods corrected.
  - `OpenSeaRateLimitError.responseBody` is now camelized to match the rest of the boundary contract.
  - `_fetch` error envelope is camelized before reading `.errors`, so nested snake_case keys no longer leak into thrown Error messages.
  - `camelToSnake` no longer emits a leading underscore for PascalCase / acronym keys (`URL` → `u_r_l`, `MyKey` → `my_key`). The corresponding `Snakeize<T>` type was updated to match the runtime.
  - `OpenSeaAccount.socialMediaAccounts` defends against the wire returning `null` (the previous hand-rolled converter did `?? []`; the new pipeline did not).
  - Dead-code OrderV2/Order casts dropped in `fulfillment.ts` — both branches read the same camelCase property after the migration.

  ## Tests

  Added 11 unit tests covering `snakeizeKeysDeep` (flat + nested objects, array walking, multi-segment, primitives, null/undefined, Date passthrough, top-level `offererSignature`/`protocolAddress` rewrite, position-0 guard). The previous test file imported only `camelizeKeysDeep` — the entire outbound translator had zero unit coverage, which is how these bugs slipped through.

  A new CI workflow (`.github/workflows/sdk-integration.yml`) runs the SDK integration suite nightly and on PRs labeled `run-integration`, so future fetcher-boundary regressions are caught against the live API.

- Updated dependencies [fb03c09]
  - @opensea/api-types@0.4.2

## 10.5.0

### Minor Changes

- 051b558: Surface 22 new endpoints added in `@opensea/api-types` 0.4.0 as SDK methods and CLI commands.

  **`@opensea/sdk`** — new methods on `OpenSeaAPI` (and the underlying domain clients):

  - `getTokensBatch`, `getNFTsBatch`, `getCollectionsBatch` — batch lookups
  - `createListingActions` — ordered approval + Seaport-sign actions for new listings
  - `deployDropContract`, `getDeployContractReceipt` — drop contract deployment
  - `transferAssets` — build transactions to transfer NFTs or tokens
  - `getCollectionOfferAggregates`, `getCollectionHolders`, `getCollectionFloorPrices` — collection analytics
  - `getTokenPriceHistory`, `getTokenOhlcv`, `getTokenActivity` — token analytics
  - `getNFTOwners`, `getNFTAnalytics` — NFT analytics
  - `getPortfolioStats`, `getPortfolioHistory`, `getProfileOffers`, `getProfileOffersReceived`, `getProfileListings`, `getProfileFavorites`, `getProfileCollections` — account profile

  New internal `AssetsAPI` client; new request/response types re-exported through `@opensea/sdk` (from `@opensea/api-types`).

  **`@opensea/cli`** — new commands on the existing `accounts`, `collections`, `nfts`, `tokens`, `listings`, `drops` subcommands, plus a new `assets transfer` subcommand. SDK class methods mirroring the same surface added to `OpenSeaCLI`.

  No removed endpoints; pure additive release.

## 10.4.0

### Minor Changes

- 94dbf08: Sync downstream packages to the API surface introduced in `@opensea/api-types` 0.3.0 (os2-core#40171 + #40190): drop methods backed by removed endpoints, fix POST shapes, and surface the four new endpoints (`/listings/sweep`, `/offers/collection/{slug}/nfts/{identifier}`, `/swap/execute`, `/transactions/receipt`).

  ### `@opensea/sdk` — breaking

  **Removed methods** (the underlying GET endpoints were deleted; they would return 404 against the new API):

  - `OpenSeaAPI.getOrder` / `OrdersAPI.getOrder` — was already `@deprecated`. Use `getBestOffer` / `getBestListing` for "best" or `getAllOffers` / `getAllListings` for collection-wide results.
  - `OpenSeaAPI.getOrders` / `OrdersAPI.getOrders` — was already `@deprecated`. Use `getAllOffers` / `getAllListings`.
  - `OpenSeaAPI.postOrder` / `OrdersAPI.postOrder` — was already `@deprecated`. Use `postListing` / `postOffer`.
  - `OpenSeaAPI.getNFTOffers` / `OffersAPI.getNFTOffers` — replaced by `getOffersByNFT(slug, tokenId)` (new endpoint takes a collection slug, not contract address).
  - `OpenSeaAPI.getNFTListings` / `ListingsAPI.getNFTListings` — no per-NFT all-listings endpoint exists. Use `getBestListing(slug, tokenId)` for the best, or `getAllListings(slug)` and filter client-side.
  - Helpers `getOrdersAPIPath`, `serializeOrdersQueryOptions`, `deserializeOrder` — orphaned with the methods above.
  - Types `OrderAPIOptions`, `OrdersQueryOptions`, `OrdersQueryResponse`, `OrdersPostQueryResponse`, `ListingPostQueryResponse`, `OfferPostQueryResponse`, `SerializedOrderV2`, `GetOrdersResponse` — unused after the deletions.
  - Stats fields `IntervalStat.{volume_diff, volume_change, sales_diff, average_price}` and `Stats.{market_cap, average_price}` — server stopped returning them (always `0` previously).

  **Behavior changes:**

  - `OrdersAPI.postListing` and `OrdersAPI.postOffer` now read the bare `Listing` / `Offer` response (the upstream API dropped the legacy `order` wrapper field).
  - `OpenSeaSDK.createOffer` returns `Promise<Offer>` (was `Promise<OrderV2>`).
  - `OpenSeaSDK.createListing` returns `Promise<Listing>` (was `Promise<OrderV2>`).
  - `OpenSeaSDK.createBulkListings` returns `Promise<BulkOrderResult<Listing>>`; `createBulkOffers` returns `Promise<BulkOrderResult<Offer>>`. `BulkOrderResult` is now generic in the success type.

  **New methods:**

  - `OpenSeaAPI.getOffersByNFT(slug, identifier, limit?, next?)` — all offers for one NFT.
  - `OpenSeaAPI.sweepCollection(request)` — bulk-buy items from a collection, any payment token (incl. cross-chain).
  - `OpenSeaAPI.executeSwap(request)` — multi-asset swap; companion to `getSwapQuote`.
  - `OpenSeaAPI.getTransactionReceipt(request)` — fetch transaction status (sweep, swap, fulfillment).
  - New `TransactionsAPI` sub-client.

  ### `@opensea/cli` — additive (with one type re-export removed)

  - `OrdersResponse`, `SimpleAccount` re-exports removed from `src/types/api.ts` (schemas no longer exist).
  - `offers all` and `listings all` now accept `--maker <address>` to filter by order maker.
  - New commands:
    - `listings sweep` — bulk-buy items from a collection with any payment token.
    - `offers by-nft <collection> <token-id>` — all offers for a specific NFT.
    - `transactions receipt --request <file>` — fetch transaction receipt/status (request body via JSON file).
  - New SDK helpers: `OpenSeaCLI.transactions.receipt`, `SwapsAPI.executeMulti` (POST `/swap/execute`).

  ### `@opensea/skill` — docs refresh

  - `opensea-api/references/rest-api.md` — endpoint tables refreshed: removed deleted GET rows, added `?maker=` annotations, added `listings/sweep`, per-NFT offers, `swap/execute`, and `transactions/receipt` rows.
  - `opensea-marketplace/references/marketplace-api.md` — replaced "Get listings/offers for specific NFT" sections (which curled the removed endpoints) with the slug-based replacements.

### Patch Changes

- Updated dependencies [7a51fd0]
  - @opensea/api-types@0.3.0

## 10.3.1

### Patch Changes

- 961f2c5: fix(api): consume cross-chain fulfillment types from `@opensea/api-types`

  The cross-chain fulfillment types added in the previous release were hand-rolled in `packages/sdk/src/api/types.ts` and `packages/cli/src/types/api.ts` rather than generated from the OpenAPI spec. This release pulls them from `@opensea/api-types` (the source of truth) so future spec changes flow through automatically.

  **`@opensea/api-types`**: Adds named exports for `CrossChainFulfillmentRequest`, `CrossChainFulfillmentResponse`, `CrossChainPaymentToken`, `FulfillerObject`, and `ListingObject` schemas (regenerated from the production OpenAPI spec).

  **`@opensea/sdk`** _(type rename — minimal-impact since the prior release shipped <1 day ago)_:

  - `CrossChainListing` → `ListingObject`
  - `CrossChainFulfillmentDataRequest` → `CrossChainFulfillmentRequest`
  - `CrossChainFulfillmentDataResponse` → `CrossChainFulfillmentResponse`
  - `CrossChainTransaction` → `SwapTransactionResponse`

  The runtime call signature on `BaseOpenSeaSDK.getCrossChainFulfillmentData()` is unchanged.

  **`@opensea/cli`** _(type rename — same minimal impact)_:

  - `CrossChainFulfillmentTransaction` → `SwapTransactionResponse`
  - `CrossChainFulfillmentDataResponse` → `CrossChainFulfillmentResponse`

  Adds a new blocking CI check (`pnpm check-api-paths`) that fails when an `/api/v2/...` URL referenced in SDK or CLI source is not present in `packages/api-types/opensea-api.json`. AGENTS docs updated to make the api-types-first flow explicit for new endpoints.

- Updated dependencies [961f2c5]
  - @opensea/api-types@0.2.3

## 10.3.0

### Minor Changes

- fc44d9f: feat: add cross-chain fulfillment support

  Add support for the new `POST /api/v2/listings/cross_chain_fulfillment_data` endpoint across SDK, CLI, and skill packages.

  **SDK**: New `getCrossChainFulfillmentData()` method on both the API client and the base SDK class. Accepts listings, fulfiller, payment token (chain + address), and optional recipient. Returns ordered transactions to sign and submit.

  **CLI**: New `listings cross-chain-fulfill` subcommand with `--hashes`, `--listing-chain`, `--protocol-address`, `--fulfiller`, `--payment-chain`, `--payment-token`, and optional `--recipient` flags. Supports sweeping multiple listings via comma-separated hashes.

  **Skill**: New `opensea-cross-chain-fulfill.sh` script and updated SKILL.md with cross-chain buying workflow documentation.

## 10.2.1

### Patch Changes

- 4a76bc1: Add server-side trait filtering on three collection-scoped read methods. `getNFTsByCollection`, `getBestListings`, and `getEventsByCollection` now accept an optional `traits` argument (a `TraitFilter[]`); multiple entries are AND-combined server-side. The SDK JSON-encodes the array for the request — callers pass a structured `[{ traitType, value }]`. New exports: `TraitFilter`, `GetEventsByCollectionArgs`, `encodeTraitsParam`. Requires `@opensea/api-types@^0.2.2`.

## 10.2.0

### Minor Changes

- bc9c6ce: Add token-groups and instant API key endpoints.

  **SDK**:

  - `sdk.api.getTokenGroups({ limit?, cursor? })` and `sdk.api.getTokenGroup(slug)` for the new `/api/v2/token-groups` endpoints.
  - `OpenSeaSDK.requestInstantApiKey()` and `OpenSeaAPI.requestInstantApiKey()` — static methods that call `POST /api/v2/auth/keys` without authentication and return a free-tier key you can pass into the SDK constructor. Rate limited to 3 keys/hour per IP; keys expire after 30 days.
  - `OpenSeaAPI` class is now exported from the package root (`@opensea/sdk` and `@opensea/sdk/viem`).

  **CLI**:

  - New `opensea token-groups list` and `opensea token-groups get <slug>` commands.
  - New `opensea auth request-key` command — works without `--api-key` / `OPENSEA_API_KEY` since the endpoint is unauthenticated.

### Patch Changes

- a57c63d: Update @opensea/seaport-js from ^4.0.7 to ^4.1.1
- Updated dependencies [5b6ba13]
  - @opensea/api-types@0.2.1

## 10.1.0

### Minor Changes

- 497b636: Add missing API wrapper methods for full OpenAPI spec coverage:
  - `getNFTCollection()` — get the collection an NFT belongs to
  - `getNFTMetadata()` — get raw NFT metadata (name, description, image, traits)
  - Expose `fulfillPrivateOrder()` as a public method on `OpenSeaSDK`

## 10.0.0

### Major Changes

- bc5b7b6: Add viem support via provider abstraction layer.

  Breaking changes:

  - `OrderSide.LISTING` value changed from `"ask"` to `"listing"`
  - `OrderSide.OFFER` value changed from `"bid"` to `"offer"`
  - `BigNumberish` type replaced with `Amount` (`string | number | bigint`)
  - `Overrides` type replaced with `Record<string, unknown>`
  - `provider` public property removed from `OpenSeaSDK` class
  - `estimateGas` utility function removed
  - TypeChain dependency removed (replaced with inline ABIs)
  - `ethers.FetchRequest` replaced with native `fetch()`

  New features:

  - `@opensea/sdk/viem` subpath export with native viem `PublicClient`/`WalletClient` support
  - Provider abstraction types: `OpenSeaSigner`, `OpenSeaProvider`, `ContractCaller`, `OpenSeaWallet`
  - `ZERO_ADDRESS` and `MAX_UINT256` exported from constants
  - `checksumAddress` utility using `@noble/hashes`
  - `parseUnits` and `parseEther` standalone utilities

## 9.0.0

### Major Changes

- Rename package from `opensea-js` to `@opensea/sdk`

  The old `opensea-js` package has been deprecated with a stub that directs users to install `@opensea/sdk` instead.

## 8.1.0

### Minor Changes

- b3a5e84: Add drops endpoints, trending/top collections, and account resolve

  - api-types: Sync OpenAPI spec with 6 new endpoints and 8 new schemas (drops, trending/top collections, account resolve)
  - SDK: New DropsAPI class, extended CollectionsAPI and AccountsAPI with new methods
  - CLI: New `drops` command, `collections trending/top` subcommands, `accounts resolve` subcommand

### Patch Changes

- f82c035: Replace hardcoded chain ID maps with codegen from OpenSea REST API

  - SDK: Fix Blast chain ID from 238 (testnet) to 81457 (mainnet)
  - CLI: Add chains previously only in SDK (b3, flow, ronin, etc.)
  - CLI: Remove `bsc`, `sepolia`, `base_sepolia`, `monad_testnet` from `CHAIN_IDS` — these are not in the OpenSea API
  - Add `pnpm sync-chains` codegen script (fetches GET /api/v2/chains as source of truth)

- Updated dependencies [b3a5e84]
  - @opensea/api-types@0.2.0
