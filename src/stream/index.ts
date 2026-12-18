/**
 * OpenSea Stream API client.
 *
 * Subscribe to real-time marketplace events over WebSocket.
 *
 * @example
 * ```ts
 * import { EventType, OpenSeaStreamClient } from "@opensea/sdk/stream"
 *
 * const client = new OpenSeaStreamClient({ apiKey: "YOUR_API_KEY" })
 * client.subscribe(
 *   { collections: ["doodles-official"], events: [EventType.ITEM_SOLD] },
 *   event => console.log(event.seq, event.message),
 * )
 * ```
 *
 * @module
 */

export { OpenSeaStreamClient, STREAM_ENDPOINT } from "./client"
export * from "./client-types"
export * from "./types"
