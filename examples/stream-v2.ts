import {
  EventType,
  OpenSeaStreamV2Client,
  StreamV2ConnectionError,
  StreamV2GapError,
} from "@opensea/sdk/stream"

// Stream API v2. Subscriptions share sockets: the client packs up to 50
// collections onto each one. A dropped socket reconnects and resumes where it
// left off without losing or repeating events. When it can't, the socket stops
// and `onError` receives a `StreamV2GapError` or `StreamV2ConnectionError`.
// Either carries `since`, the stream ID to resubscribe from.
const client = new OpenSeaStreamV2Client({
  apiKey: "YOUR_API_KEY",
  onError: error => {
    console.error(error)
    if (
      error instanceof StreamV2GapError ||
      error instanceof StreamV2ConnectionError
    ) {
      console.log("resubscribe with since:", error.since)
    }
  },
})

// Sales and listings for a few collections. `event.type` narrows `event.message`.
client.subscribe(
  {
    collections: ["doodles-official", "pudgypenguins", "azuki"],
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

// Every collection, resuming after the last event a previous run handled
// (the server keeps about 5 minutes).
const lastSeq = process.env.LAST_SEQ
client.subscribe(
  { events: [EventType.ITEM_SOLD], ...(lastSeq ? { since: lastSeq } : {}) },
  event => console.log(event.seq, event.message.payload.collection.slug),
)

process.on("SIGINT", () => client.disconnect())
