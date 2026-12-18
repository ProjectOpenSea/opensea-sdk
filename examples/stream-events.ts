import {
  EventType,
  OpenSeaStreamClient,
  StreamConnectionError,
  StreamGapError,
} from "@opensea/sdk/stream"

// The Stream API. Subscriptions share sockets: the client packs up to 50
// collections onto each one. A socket dropped for up to about 5 minutes
// reconnects and resumes where it left off without losing or repeating events.
// When it can't, the socket stops and `onError` receives an error.
const client = new OpenSeaStreamClient({
  apiKey: "YOUR_API_KEY",
  onError: error => {
    if (error instanceof StreamGapError) {
      // The server no longer has these events: backfill error.gap.after to
      // error.gap.to from the REST events endpoints, then resubscribe with
      // error.since (the last lost event) to continue after the gap.
      console.error("backfill", error.gap.after, "to", error.gap.to)
    } else if (error instanceof StreamConnectionError) {
      // Resubscribe with error.since, the last event delivered. If that is older
      // than the server keeps, the new socket reports a StreamGapError.
      console.error("resubscribe with since:", error.since)
    } else {
      console.error(error)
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
