/**
 * OpenSea Stream API client.
 *
 * Subscribe to real-time marketplace events over WebSocket.
 *
 * @example
 * ```ts
 * import { OpenSeaStreamClient } from "@opensea/sdk/stream"
 *
 * const client = new OpenSeaStreamClient({ apiKey: "YOUR_API_KEY" })
 * client.onItemSold("doodles-official", event => console.log(event))
 * ```
 *
 * @module
 */

export * from "./client"
export * from "./types"
export { OpenSeaStreamV2Client, STREAM_V2_ENDPOINT } from "./v2/client"
export * from "./v2/types"
