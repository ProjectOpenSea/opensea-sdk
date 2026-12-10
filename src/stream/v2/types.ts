import type {
  CollectionOfferEvent,
  EventType,
  ItemCancelledEvent,
  ItemListedEvent,
  ItemMetadataUpdate,
  ItemReceivedBidEvent,
  ItemSoldEvent,
  ItemTransferredEvent,
  OrderValidationEvent,
  TraitOfferEvent,
} from "../types"

/** The message each event type delivers. */
export interface StreamV2EventMap {
  [EventType.ITEM_METADATA_UPDATED]: ItemMetadataUpdate
  [EventType.ITEM_LISTED]: ItemListedEvent
  [EventType.ITEM_SOLD]: ItemSoldEvent
  [EventType.ITEM_TRANSFERRED]: ItemTransferredEvent
  [EventType.ITEM_RECEIVED_BID]: ItemReceivedBidEvent
  [EventType.ITEM_CANCELLED]: ItemCancelledEvent
  [EventType.COLLECTION_OFFER]: CollectionOfferEvent
  [EventType.TRAIT_OFFER]: TraitOfferEvent
  [EventType.ORDER_INVALIDATE]: OrderValidationEvent
  [EventType.ORDER_REVALIDATE]: OrderValidationEvent
}

/** One delivered event, narrowed by `type`. */
export type StreamV2Event<E extends EventType = EventType> = {
  [K in E]: {
    type: K
    /**
     * Stream ID (`0/<ms>-<n>`). Pass the last one handled as `since` to resume
     * after it; repeats are dropped before delivery.
     */
    seq: string
    message: StreamV2EventMap[K]
  }
}[E]

export interface StreamV2SubscribeOptions<E extends EventType = EventType> {
  /**
   * Collection slugs to follow. Omit for every collection (the firehose).
   * The client packs collections from all subscriptions onto shared sockets.
   */
  collections?: string[]
  /** Event types to deliver. Omit for every type. */
  events?: E[]
  /**
   * Replay events after this stream ID (an event's `seq`) before live ones,
   * as far back as the server keeps (about 5 minutes).
   */
  since?: string
}

export interface StreamV2Subscription {
  /** Stop delivering to this subscription's handler. */
  unsubscribe(): void
}

/**
 * The server lost events after `after` up to and including `to` for these
 * collections (`"*"` for the firehose), for example because a reconnect's
 * window was older than the server keeps.
 */
export interface StreamV2Gap {
  collections: string[] | "*"
  /** Last stream ID delivered before the gap, or `null` when none was. */
  after: string | null
  /** Last stream ID lost, when the server named it. */
  to: string | null
  /** The server's reason, when it gave one. */
  reason?: string
}

/**
 * Events were lost and cannot be replayed. Reported through `onError` (or
 * `logger`, or `console.error`); the socket's subscriptions then stop.
 */
export class StreamV2GapError extends Error {
  /**
   * Pass as `since` to resubscribe past the loss: the last lost stream ID, or
   * `null` (subscribe live) when the server did not name it.
   */
  public readonly since: string | null

  constructor(public readonly gap: StreamV2Gap) {
    const collections =
      gap.collections === "*" ? "every collection" : gap.collections.join(",")
    super(
      `Missed events for ${collections} after ${gap.after ?? "the start"}${gap.to ? ` up to ${gap.to}` : ""} that the server could not replay` +
        (gap.reason ? ` (${gap.reason})` : ""),
    )
    this.name = "StreamV2GapError"
    this.since = gap.to
  }
}

/** A socket stopped reconnecting; its subscriptions receive nothing more. */
export class StreamV2ConnectionError extends Error {
  constructor(
    message: string,
    public readonly collections: string[] | "*",
    /**
     * Pass as `since` to resubscribe without losing or repeating events: the
     * last stream ID the socket delivered, or `null` if it delivered none.
     */
    public readonly since: string | null = null,
  ) {
    super(message)
    this.name = "StreamV2ConnectionError"
  }
}

/** Minimal structural shape of a WebSocket. */
export interface StreamV2WebSocket {
  readyState: number
  binaryType?: string
  send(data: string): void
  close(code?: number, reason?: string): void
  onopen: ((event: unknown) => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onerror: ((event: unknown) => void) | null
  onclose: ((event: { code?: number; reason?: string }) => void) | null
}

/**
 * A WebSocket constructor in the `ws` package's shape, which takes handshake
 * headers in a third argument. Only needed where there is no global WebSocket.
 */
export type StreamV2WebSocketConstructor = new (
  url: string,
  protocols: string,
  options: { headers: Record<string, string> },
) => StreamV2WebSocket

export interface StreamV2ClientConfig {
  /**
   * OpenSea API key. Sent in the `X-API-KEY` header, or as an `os.key.` WebSocket
   * subprotocol where the runtime cannot send headers (browsers). Never in a URL.
   */
  apiKey: string
  /**
   * Defaults to `wss://stream-api.opensea.io`. Must be an OpenSea stream host
   * (`stream-api.opensea.io` or `stream-api-v2.opensea.io`) or loopback unless
   * `allowNonOpenSeaEndpoint` is set, since the API key is sent to it.
   */
  endpoint?: string
  /**
   * Allow any other `endpoint`, which then receives the API key. The client
   * warns through `logger` (or `console.warn`) when this is used.
   */
  allowNonOpenSeaEndpoint?: boolean
  /**
   * WebSocket implementation in the `ws` package's shape. Defaults to the
   * global `WebSocket`.
   */
  webSocket?: StreamV2WebSocketConstructor
  /** Collections packed onto one socket, from 1 to 50 (the server's limit). Defaults to 50. */
  maxCollectionsPerSocket?: number
  /**
   * Failed connection attempts in a row, without the server ever accepting,
   * before a socket gives up. Defaults to 30 (about 8 minutes of backoff).
   */
  maxFailedConnects?: number
  /** Delay before reconnect attempt `tries` (1-indexed). */
  reconnectAfterMs?: (tries: number) => number
  /**
   * Errors from sockets and handlers, including `StreamV2ConnectionError`.
   * Without this or `logger`, errors go to `console.error`.
   */
  onError?: (error: unknown) => void
  /** Debug logger. Never receives the API key. */
  logger?: (message: string) => void
}
