import { EventType, OpenSeaStreamClient } from "@opensea/sdk/stream"

// Marketplace events over WebSocket. Stream events don't count toward your API
// rate limits. After a dropped connection, the client reconnects with backoff
// and re-subscribes to every topic it was watching.
const client = new OpenSeaStreamClient({ apiKey: "YOUR_API_KEY" })

// Listings for one collection, by slug
const unsubscribe = client.onItemListed("doodles-official", event => {
  console.log(event.payload.item.nft_id, event.payload.base_price)
})

// Sales across every collection
client.onItemSold("*", event => {
  // marketplace is null when the sale has no marketplace attribution
  console.log(event.payload.sale_price, event.payload.marketplace)
})

// Several event types at once, filtered server-side
client.onEvents(
  "doodles-official",
  [EventType.ITEM_SOLD, EventType.ITEM_CANCELLED],
  console.log,
)

unsubscribe()
