# Migrating to the version 17 stream client

In `@opensea/sdk` 17, `OpenSeaStreamClient` from `@opensea/sdk/stream` is the client for the Stream
API's `/subscribe` endpoint. It replaces two older clients:

- The Phoenix (v1) client, which version 16 also called `OpenSeaStreamClient` and which
  `@opensea/stream-js` published before that. It used one `on*` method per event type.
- `OpenSeaStreamV2Client`, added in 16.3.0. Version 17 renamed it and its types, and its behavior
  did not change.

The server keeps serving the Phoenix protocol until February 18, 2027, then starts closing those
connections with close code 4009. A project still on `@opensea/sdk` 16 or `@opensea/stream-js` keeps
working until then.

## From OpenSeaStreamV2Client (16.3.0 to 16.x)

Rename the imports. Nothing else changes.

| 16.x | 17 |
|---|---|
| `OpenSeaStreamV2Client` | `OpenSeaStreamClient` |
| `STREAM_V2_ENDPOINT` | `STREAM_ENDPOINT` |
| `StreamV2ClientConfig` | `StreamClientConfig` |
| `StreamV2SubscribeOptions` | `StreamSubscribeOptions` |
| `StreamV2Subscription` | `StreamSubscription` |
| `StreamV2Event`, `StreamV2EventMap` | `StreamEvent`, `StreamEventMap` |
| `StreamV2Gap` | `StreamGap` |
| `StreamV2GapError` | `StreamGapError` |
| `StreamV2ConnectionError` | `StreamConnectionError` |
| `StreamV2WebSocket`, `StreamV2WebSocketConstructor` | `StreamWebSocket`, `StreamWebSocketConstructor` |

## From the Phoenix client

The class keeps its name, so a version 16 call site still compiles up to the first `on*` call,
which TypeScript then rejects. Each event carries the same object a v1 handler received, so most
handler bodies only change `event.payload` to `event.message.payload`.

```diff
-import { OpenSeaStreamClient } from "@opensea/stream-js"
 import { EventType, OpenSeaStreamClient } from "@opensea/sdk/stream"

 const client = new OpenSeaStreamClient({ apiKey: "YOUR_API_KEY" })

-client.onItemSold("doodles-official", event => {
-  console.log(event.payload.sale_price)
-})
+client.subscribe(
+  { collections: ["doodles-official"], events: [EventType.ITEM_SOLD] },
+  event => console.log(event.message.payload.sale_price),
+)
```

### What the new client adds

- A socket dropped for up to about 5 minutes reconnects and resumes where it stopped, without losing
  or repeating events. A longer outage is reported as a `StreamGapError`. The Phoenix client dropped
  whatever was sent while it was disconnected.
- `subscribe` takes a `since` stream ID and replays events after it, as far back as the server keeps
  (about 5 minutes). A process can save the last `seq` it handled and pick up from there after a
  restart.
- When resuming is impossible, `onError` receives a `StreamGapError` instead of the events going
  missing silently.
- Up to 50 collections share one socket.
- The API key travels in the `X-API-KEY` header, or in browsers as an `os.key.<key>` WebSocket
  subprotocol entry, never in the URL.

### Subscriptions

Each `on*` method becomes a `subscribe` call that names the collections and event types:

| Phoenix client | Version 17 |
|---|---|
| `client.onItemSold(slug, handler)` | `client.subscribe({ collections: [slug], events: [EventType.ITEM_SOLD] }, handler)` |
| `client.onItemSold("*", handler)` | `client.subscribe({ events: [EventType.ITEM_SOLD] }, handler)` |
| `client.onEvents(slug, [a, b], handler)` | `client.subscribe({ collections: [slug], events: [a, b] }, handler)` |
| One `on*` call per collection | One `subscribe` call with every slug in `collections` |
| The function an `on*` method returns | `subscription.unsubscribe()` |
| `client.disconnect()` | `client.disconnect()` |

Leave out `collections` to receive every collection, and `events` to receive every event type.
`subscribe` throws for an event type that isn't an `EventType`.

The `on*` methods map to these event types: `onItemListed` to `ITEM_LISTED`, `onItemSold` to
`ITEM_SOLD`, `onItemTransferred` to `ITEM_TRANSFERRED`, `onItemMetadataUpdated` to
`ITEM_METADATA_UPDATED`, `onItemCancelled` to `ITEM_CANCELLED`, `onItemReceivedBid` to
`ITEM_RECEIVED_BID`, `onCollectionOffer` to `COLLECTION_OFFER`, `onTraitOffer` to `TRAIT_OFFER`,
`onOrderInvalidate` to `ORDER_INVALIDATE`, and `onOrderRevalidate` to `ORDER_REVALIDATE`.

### Handlers

A handler receives `{ type, seq, message }`. `message` is the object a Phoenix handler received,
with `event_type` and `payload`. `type` narrows `message`, so one handler can serve several event
types:

```typescript
import { EventType, OpenSeaStreamClient } from "@opensea/sdk/stream"

const client = new OpenSeaStreamClient({ apiKey: "YOUR_API_KEY" })

const subscription = client.subscribe(
  {
    collections: ["doodles-official", "pudgypenguins"],
    events: [EventType.ITEM_SOLD, EventType.ITEM_LISTED],
  },
  event => {
    if (event.type === EventType.ITEM_SOLD) {
      console.log(event.seq, event.message.payload.sale_price)
    } else {
      console.log(event.seq, event.message.payload.base_price)
    }
  },
)

subscription.unsubscribe()
```

`seq` is the event's stream ID. Store the last one you handled if you want to resume after a
restart.

### Resuming and gaps

The client resumes on its own after a dropped socket. To resume after your process restarts, pass
the last `seq` you handled as `since`:

```typescript
import {
  EventType,
  OpenSeaStreamClient,
  StreamConnectionError,
  StreamGapError,
} from "@opensea/sdk/stream"

let lastSeq: string | undefined = process.env.LAST_SEQ

const client = new OpenSeaStreamClient({
  apiKey: "YOUR_API_KEY",
  onError: error => {
    if (error instanceof StreamGapError) {
      // Backfill error.gap.after to error.gap.to from the REST events
      // endpoints, then resubscribe with error.since to continue after the gap.
      console.error("backfill", error.gap.after, "to", error.gap.to)
    } else if (error instanceof StreamConnectionError) {
      // Resubscribe with error.since, the last event delivered. If that is older
      // than the server keeps, the new socket reports a StreamGapError.
      console.error("resubscribe with since:", error.since)
    }
  },
})

client.subscribe(
  { events: [EventType.ITEM_SOLD], ...(lastSeq ? { since: lastSeq } : {}) },
  event => {
    lastSeq = event.seq
  },
)
```

A `StreamGapError` means the server no longer had some of the events you missed. Its `gap` names
the lost range, and its `since` is the last lost event: fetch the range from the REST events
endpoints, then resubscribe with `since` to continue after it. A `StreamConnectionError` means
`maxFailedConnects` attempts in a row failed, or the server refused the request (close codes 4400 to
4499), which is not retried. Its `since` is the last event delivered; if that is older than the server
keeps, the resubscribed socket reports a `StreamGapError`. Both stop
the socket.

### Configuration

| Phoenix client option | Version 17 |
|---|---|
| `apiKey` (`token` in `@opensea/stream-js`) | `apiKey` (required) |
| `network`, `apiUrl` | `endpoint`, default `wss://stream-api.opensea.io`. A host other than OpenSea's or loopback also needs `allowNonOpenSeaEndpoint: true`, since the key is sent to it. |
| `connectOptions.transport` | `webSocket`, a `WebSocket` constructor for runtimes without a global one. Node 22 and browsers need none, so drop `ws` and `node-localstorage`. |
| `connectOptions.reconnectAfterMs` | `reconnectAfterMs` |
| `connectOptions.heartbeatIntervalMs`, `timeout` | None. The client sends a keepalive every 30 seconds. |
| `onError` | `onError`, which also receives `StreamGapError` and `StreamConnectionError` |
| `logLevel` | `logger`, a function that receives each log line |
| `onEvent` | None. Filter inside the `subscribe` handler. |
| None | `maxCollectionsPerSocket` (default 50), `maxFailedConnects` (default 30) |

The exports `ClientConfig`, `StreamConnectOptions`, `OnClientEvent`, `Network`, `LogLevel` and
`Callback` were only used by the Phoenix client and are gone. `EventType` and the event payload
types are unchanged.

## Writing your own client

If you don't use the SDK, the [Stream API reference](https://docs.opensea.io/reference/stream-api)
documents the wire protocol: the `/subscribe` query parameters, the `os.v2.jsonl` message format,
`since` and `gap` records, and the 30-second keepalive.
