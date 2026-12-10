import { EventType } from "../types"
import {
  Connection,
  type ConnectionTarget,
  defaultReconnectAfterMs,
  isAfter,
  parseStreamId,
  type StreamPosition,
} from "./connection"
import {
  type StreamV2ClientConfig,
  StreamV2ConnectionError,
  type StreamV2Event,
  type StreamV2Gap,
  StreamV2GapError,
  type StreamV2SubscribeOptions,
  type StreamV2Subscription,
  type StreamV2WebSocket,
  type StreamV2WebSocketConstructor,
} from "./types"

export const STREAM_V2_ENDPOINT = "wss://stream-api.opensea.io"

const SUBPROTOCOL = "os.v2.jsonl"
/** A `Sec-WebSocket-Protocol` entry carrying the key, for runtimes that cannot send headers. */
const KEY_SUBPROTOCOL_PREFIX = "os.key."
/** RFC 9110 token characters, the only ones a subprotocol entry may hold. */
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/
const API_KEY_HEADER = "X-API-KEY"
const DEFAULT_MAX_COLLECTIONS_PER_SOCKET = 50
const DEFAULT_MAX_FAILED_CONNECTS = 30
// `.` and `..` would be normalized out of the URL path.
const EVENT_TYPES: ReadonlySet<string> = new Set(Object.values(EventType))
const SLUG_PATTERN = /^(?!\.{1,2}$)[A-Za-z0-9._~-]+$/
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])

/**
 * Node's global WebSocket (undici's `WebSocketInit`) and Bun's take `{ protocols, headers }`
 * and send the headers on the handshake; browsers throw on it. A real-handshake test covers Node.
 */
type BrowserWebSocketConstructor = new (
  url: string,
  protocols: string[],
) => StreamV2WebSocket

type InitWebSocketConstructor = new (
  url: string,
  init: { protocols: string; headers: Record<string, string> },
) => StreamV2WebSocket

/** The non-loopback hosts that receive the API key without `allowNonOpenSeaEndpoint`. */
const TRUSTED_HOSTS = new Set([
  new URL(STREAM_V2_ENDPOINT).hostname,
  "stream-api-v2.opensea.io",
])

/** Returns the endpoint, and whether it is a host other than OpenSea's or loopback. */
const normalizeEndpoint = (
  endpoint: string,
  allowOtherHost: boolean,
): { endpoint: string; other: boolean } => {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    throw new Error(`Invalid v2 stream endpoint "${endpoint}"`)
  }
  const secure = url.protocol === "wss:" || url.protocol === "https:"
  const local =
    (url.protocol === "ws:" || url.protocol === "http:") &&
    LOOPBACK_HOSTS.has(url.hostname)
  if (!secure && !local) {
    throw new Error(
      `The v2 stream endpoint must use wss:// so the API key is not sent in cleartext (got "${url.protocol}//${url.host}")`,
    )
  }
  const other = !local && !TRUSTED_HOSTS.has(url.hostname)
  if (other && !allowOtherHost) {
    throw new Error(
      `The v2 stream endpoint "${url.host}" is not an OpenSea stream host, and the API key would be sent to it. ` +
        "Set allowNonOpenSeaEndpoint: true if you trust it.",
    )
  }
  return {
    endpoint: endpoint
      .replace(/^https:/i, "wss:")
      .replace(/^http:/i, "ws:")
      .replace(/\/+$/, ""),
    other,
  }
}

/**
 * A subscription with no position yet, waiting for its socket's welcome.
 * If that socket replays for another subscription, this one starts at
 * `since`, the server's time in ms when it subscribed (known then, or
 * from the welcome's clock).
 */
interface Awaiting {
  since: number | null
  /** `performance.now()` when it subscribed. */
  at: number
  /** The socket's position then, used when the welcome brings no clock. */
  from?: StreamPosition
}
type After = StreamPosition | null | Awaiting

const positiveInteger = (
  name: string,
  value: number,
  max = Number.MAX_SAFE_INTEGER,
): number => {
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new RangeError(
      `${name} must be an integer from 1 to ${max}, got ${value}`,
    )
  }
  return value
}

const isAwaiting = (after: After | undefined): after is Awaiting =>
  after !== null && after !== undefined && !Array.isArray(after)

/** One socket and the collections assigned to it (`null` for the firehose). */
interface Pack {
  connection: Connection
  collections: Set<string> | null
  /** New subscriptions with `since`, to replay for at the next sync if still subscribed. */
  replays: Set<Subscription>
  /** Whether the socket has been opened. */
  started: boolean
}

interface Subscription {
  collections: Set<string> | null
  events: Set<string> | null
  handler: (event: StreamV2Event) => void
  /** Per socket: deliver only events after this position. */
  after: Map<Pack, After>
  since: StreamPosition | null
}

/**
 * Client for the OpenSea Stream API v2.
 *
 * Subscriptions share sockets: the client packs up to 50 collections onto
 * each one, and every firehose subscription onto one more. A socket that
 * drops reconnects with jittered backoff and resumes where it left off:
 * events are not repeated or lost. If the server can no longer replay what was
 * missed, the socket stops and `onError` receives a `StreamV2GapError`.
 *
 * @example
 * ```ts
 * import { EventType, OpenSeaStreamV2Client } from "@opensea/sdk/stream"
 *
 * const client = new OpenSeaStreamV2Client({ apiKey: "YOUR_API_KEY" })
 * client.subscribe(
 *   { collections: ["doodles-official"], events: [EventType.ITEM_SOLD] },
 *   event => console.log(event.seq, event.message.payload.sale_price),
 * )
 * ```
 *
 * @category Main Classes
 */
export class OpenSeaStreamV2Client {
  private readonly endpoint: string
  private readonly apiKey: string
  private readonly webSocket?: StreamV2WebSocketConstructor
  private readonly maxCollectionsPerSocket: number
  private readonly maxFailedConnects: number
  private readonly reconnectAfterMs: (tries: number) => number
  private readonly config: StreamV2ClientConfig

  private firehose: Pack | null = null
  private readonly packs = new Set<Pack>()
  /** Which socket each followed collection is delivered by. */
  private readonly assigned = new Map<string, Pack>()
  private readonly subscriptions = new Set<Subscription>()
  private syncScheduled = false
  /** Server clock minus `performance.now()`; the largest seen is the least delayed. */
  private serverOffset: number | null = null

  constructor(config: StreamV2ClientConfig) {
    if (!config.apiKey) {
      throw new Error("apiKey is required")
    }
    this.config = config
    this.apiKey = config.apiKey
    // Own properties only, so a polluted prototype cannot redirect the API key.
    const { endpoint, other } = normalizeEndpoint(
      (Object.hasOwn(config, "endpoint") ? config.endpoint : undefined) ??
        STREAM_V2_ENDPOINT,
      Object.hasOwn(config, "allowNonOpenSeaEndpoint") &&
        config.allowNonOpenSeaEndpoint === true,
    )
    this.endpoint = endpoint
    if (other) {
      const warning = `Sending the OpenSea API key to ${new URL(endpoint).host}, which is not an OpenSea stream host (allowNonOpenSeaEndpoint is set)`
      if (config.logger) {
        config.logger(warning)
      } else {
        console.warn("[WARN]:", warning)
      }
    }
    this.webSocket = config.webSocket
    this.maxCollectionsPerSocket = positiveInteger(
      "maxCollectionsPerSocket",
      config.maxCollectionsPerSocket ?? DEFAULT_MAX_COLLECTIONS_PER_SOCKET,
      DEFAULT_MAX_COLLECTIONS_PER_SOCKET,
    )
    this.maxFailedConnects =
      config.maxFailedConnects ?? DEFAULT_MAX_FAILED_CONNECTS
    this.reconnectAfterMs = config.reconnectAfterMs ?? defaultReconnectAfterMs
    if (!this.webSocket && !(globalThis as { WebSocket?: unknown }).WebSocket) {
      throw new Error(
        "No WebSocket implementation found. Node 22+ and all browsers provide one globally; " +
          "elsewhere pass `webSocket` (for example the `ws` package).",
      )
    }
  }

  /**
   * Deliver events for `options.collections`, or every collection when it is
   * omitted, to `handler`.
   *
   * @throws when a slug or event list is invalid.
   */
  subscribe<E extends EventType = EventType>(
    options: StreamV2SubscribeOptions<E>,
    handler: (event: StreamV2Event<E>) => void,
  ): StreamV2Subscription {
    const collections = options.collections
      ? new Set(options.collections)
      : null
    if (collections) {
      if (collections.size === 0) {
        throw new Error(
          "collections must name at least one slug; omit it for every collection",
        )
      }
      for (const slug of collections) {
        if (!SLUG_PATTERN.test(slug)) {
          throw new Error(
            `"${slug}" is not a collection slug (ASCII letters, digits and "._~-")`,
          )
        }
      }
    }
    if (options.events?.length === 0) {
      throw new Error(
        "events must name at least one type; omit it for every type",
      )
    }
    for (const type of options.events ?? []) {
      if (!EVENT_TYPES.has(type)) {
        throw new Error(
          `"${type}" is not an event type; use one of: ${[...EVENT_TYPES].join(", ")}`,
        )
      }
    }
    let since: StreamPosition | null = null
    if (options.since !== undefined) {
      since = parseStreamId(options.since)
      if (!since) {
        throw new Error(`since "${options.since}" is not a stream ID`)
      }
    }

    const subscription: Subscription = {
      collections,
      events: options.events ? new Set(options.events) : null,
      handler: handler as (event: StreamV2Event) => void,
      after: new Map(),
      since,
    }
    for (const pack of this.place(subscription)) {
      subscription.after.set(pack, since ?? this.startAfter(pack))
      if (since) {
        pack.replays.add(subscription)
      }
    }
    this.subscriptions.add(subscription)
    this.scheduleSync()

    let active = true
    return {
      unsubscribe: () => {
        if (active) {
          active = false
          this.subscriptions.delete(subscription)
          this.release()
          this.scheduleSync()
        }
      },
    }
  }

  /** Close every socket and drop every subscription. */
  disconnect(): void {
    for (const pack of this.allPacks()) {
      pack.connection.close()
    }
    this.packs.clear()
    this.firehose = null
    this.assigned.clear()
    this.subscriptions.clear()
  }

  /** Sockets currently open or reconnecting. */
  get socketCount(): number {
    return this.packs.size + (this.firehose ? 1 : 0)
  }

  /**
   * Where a subscription without `since` starts on `pack`: after the later of
   * the socket's position and now, so a replay in progress does not reach it.
   */
  private startAfter(pack: Pack): After {
    const now = this.serverNow()
    const position = pack.connection.lastPosition
    if (!position) {
      // A welcomed socket sends no further welcome to resolve an Awaiting marker.
      if (pack.connection.isWelcomed) {
        return now === null ? null : [now, 0]
      }
      return { since: now, at: performance.now() }
    }
    if (now === null) {
      // Before the welcome, the replay is still to come: wait for its clock.
      return pack.connection.isWelcomed
        ? position
        : { since: null, at: performance.now(), from: position }
    }
    const clock: StreamPosition = [now, 0]
    return isAfter(clock, position) ? clock : position
  }

  /**
   * The server's clock, estimated from ping timestamps on a monotonic clock,
   * so a skewed client clock cannot cut off live events. Network and queueing
   * delay only make the estimate run behind. `null` before the first ping.
   */
  private serverNow(): number | null {
    return this.serverOffset === null
      ? null
      : Math.floor(performance.now() + this.serverOffset)
  }

  private noteServerTime(ms: number): void {
    const offset = ms - performance.now()
    if (this.serverOffset === null || offset > this.serverOffset) {
      this.serverOffset = offset
    }
  }

  // ── Packing ────────────────────────────────────────────────────────

  /** Assign the subscription's collections to sockets, opening new ones as needed. */
  private place(subscription: Subscription): Pack[] {
    if (!subscription.collections) {
      this.firehose ??= this.newPack(null)
      return [this.firehose]
    }
    const unassigned = [...subscription.collections].filter(
      slug => !this.assigned.has(slug),
    )
    for (const slug of unassigned) {
      let pack =
        [...this.packs].find(
          candidate =>
            this.room(candidate) > 0 &&
            this.room(candidate) < this.maxCollectionsPerSocket,
        ) ?? [...this.packs].find(candidate => this.room(candidate) > 0)
      if (!pack) {
        pack = this.newPack(new Set())
        this.packs.add(pack)
      }
      pack.collections?.add(slug)
      this.assigned.set(slug, pack)
    }
    return [
      ...new Set(
        [...subscription.collections].map(
          slug => this.assigned.get(slug) as Pack,
        ),
      ),
    ]
  }

  private room(pack: Pack): number {
    return this.maxCollectionsPerSocket - (pack.collections?.size ?? 0)
  }

  private newPack(collections: Set<string> | null): Pack {
    const pack: Pack = {
      collections,
      replays: new Set(),
      started: false,
      connection: null as unknown as Connection,
    }
    pack.connection = new Connection(
      { collections: null, events: null },
      {
        createSocket: (target, since) => this.createSocket(target, since),
        onEvent: (type, seq, position, data) =>
          this.deliver(pack, type, seq, position, data),
        onGap: (after, to, reason) => {
          const gap: StreamV2Gap = {
            collections: pack.collections ? [...pack.collections].sort() : "*",
            after,
            to,
            ...(reason === undefined ? {} : { reason }),
          }
          this.fail(pack, 0, new StreamV2GapError(gap))
        },
        onServerTime: ms => this.noteServerTime(ms),
        onWelcome: resumed => {
          // The welcome carries the server's clock: a subscription made before it was known
          // starts at the server's time when it subscribed, past the replay.
          const offset = this.serverOffset
          for (const subscription of this.subscriptions) {
            const after = subscription.after.get(pack)
            if (isAwaiting(after)) {
              const since =
                after.since ??
                (offset === null ? null : Math.floor(after.at + offset))
              subscription.after.set(
                pack,
                !resumed
                  ? null
                  : since !== null
                    ? [since, 0]
                    : (after.from ?? null),
              )
            }
          }
        },
        onFailed: (attempts, cause) => this.fail(pack, attempts, cause),
        onError: error => this.reportError(error),
        log: message => this.config.logger?.(message),
      },
      this.reconnectAfterMs,
      this.maxFailedConnects,
    )
    return pack
  }

  private scheduleSync(): void {
    if (!this.syncScheduled) {
      this.syncScheduled = true
      queueMicrotask(() => {
        this.syncScheduled = false
        this.sync()
      })
    }
  }

  /**
   * Bring every socket in line with the subscriptions: open new ones, reopen
   * one whose collections or event types grew, and close unused ones.
   * Shrinking never reopens a socket; extra events are filtered here.
   */
  /** Free the slots of collections no subscription follows any more. */
  private release(): void {
    // A subscription left behind by a failed socket no longer follows its collections.
    const followed = new Set<string>()
    for (const subscription of this.subscriptions) {
      for (const slug of subscription.collections ?? []) {
        const pack = this.assigned.get(slug)
        if (pack && subscription.after.has(pack)) {
          followed.add(slug)
        }
      }
    }
    for (const [slug, pack] of this.assigned) {
      if (!followed.has(slug)) {
        this.assigned.delete(slug)
        pack.collections?.delete(slug)
      }
    }
  }

  private sync(): void {
    this.release()
    for (const pack of this.allPacks()) {
      const subscribers = [...this.subscriptions].filter(s => s.after.has(pack))
      const collections =
        pack.collections === null ? null : [...pack.collections].sort()
      if (subscribers.length === 0 || collections?.length === 0) {
        this.closePack(pack)
        continue
      }
      const target: ConnectionTarget = {
        collections,
        events: unionEvents(subscribers),
      }
      const current = pack.connection.target
      const grew =
        (collections !== null &&
          !isSubset(collections, current.collections ?? [])) ||
        (current.events !== null &&
          (target.events === null || !isSubset(target.events, current.events)))
      let since: StreamPosition | null = null
      for (const subscriber of subscribers) {
        if (
          subscriber.since &&
          pack.replays.has(subscriber) &&
          (!since || isAfter(since, subscriber.since))
        ) {
          since = subscriber.since
        }
      }
      pack.replays.clear()
      if (!pack.started || grew || since) {
        if (since) {
          // The resumed socket replays from since for the new subscriber only. Existing
          // subscribers resume after what the socket already delivered, not after "now".
          const position = pack.connection.lastPosition ?? this.startAfter(pack)
          for (const subscriber of subscribers) {
            if (subscriber.after.get(pack) === null) {
              subscriber.after.set(pack, position)
            }
          }
        }
        pack.started = true
        pack.connection.reconfigure(target, since)
      }
    }
  }

  private closePack(pack: Pack): void {
    pack.connection.close()
    if (pack === this.firehose) {
      this.firehose = null
    } else {
      this.packs.delete(pack)
    }
    for (const subscription of this.subscriptions) {
      subscription.after.delete(pack)
    }
  }

  private fail(pack: Pack, attempts: number, cause?: Error): void {
    const collections = pack.collections ? [...pack.collections].sort() : "*"
    for (const slug of pack.collections ?? []) {
      this.assigned.delete(slug)
    }
    this.closePack(pack)
    this.reportError(
      cause ??
        new StreamV2ConnectionError(
          `Stopped reconnecting after ${attempts} failed attempts in a row; check the API key and endpoint`,
          collections,
          pack.connection.resumeFrom,
        ),
    )
  }

  private *allPacks(): Iterable<Pack> {
    if (this.firehose) {
      yield this.firehose
    }
    yield* [...this.packs]
  }

  // ── Delivery ───────────────────────────────────────────────────────

  private deliver(
    pack: Pack,
    type: string,
    seq: string,
    position: StreamPosition,
    data: unknown,
  ): void {
    const slug = (data as { payload?: { collection?: { slug?: unknown } } })
      ?.payload?.collection?.slug
    if (pack.collections !== null) {
      if (typeof slug !== "string" || this.assigned.get(slug) !== pack) {
        return
      }
    }
    for (const subscription of [...this.subscriptions]) {
      // An earlier handler may have unsubscribed it.
      if (
        !this.subscriptions.has(subscription) ||
        !subscription.after.has(pack)
      ) {
        continue
      }
      if (
        subscription.collections &&
        !subscription.collections.has(slug as string)
      ) {
        continue
      }
      if (subscription.events && !subscription.events.has(type)) {
        continue
      }
      const after = subscription.after.get(pack)
      if (isAwaiting(after) || (after && !isAfter(position, after))) {
        continue
      }
      subscription.after.set(pack, position)
      try {
        subscription.handler({
          type,
          seq,
          message: data,
        } as StreamV2Event)
      } catch (error) {
        this.reportError(error)
      }
    }
  }

  private reportError(error: unknown): void {
    if (this.config.onError) {
      try {
        this.config.onError(error)
      } catch (handlerError) {
        this.config.logger?.(`onError threw: ${String(handlerError)}`)
      }
    } else if (this.config.logger) {
      this.config.logger(`stream error: ${String(error)}`)
    } else {
      console.error("[ERROR]:", error)
    }
  }

  // ── Sockets ────────────────────────────────────────────────────────

  private url(target: ConnectionTarget, since: string | null): string {
    const path = target.collections
      ? `/subscribe/${target.collections.join(",")}`
      : "/subscribe"
    const query: string[] = []
    if (target.events) {
      query.push(`events=${target.events.map(encodeURIComponent).join(",")}`)
    }
    if (since !== null) {
      query.push(`since=${encodeURIComponent(since)}`)
    }
    return `${this.endpoint}${path}${query.length ? `?${query.join("&")}` : ""}`
  }

  private createSocket(
    target: ConnectionTarget,
    since: string | null,
  ): StreamV2WebSocket {
    const headers = { [API_KEY_HEADER]: this.apiKey }
    if (this.webSocket) {
      return new this.webSocket(this.url(target, since), SUBPROTOCOL, {
        headers,
      })
    }
    const global = (globalThis as { WebSocket?: unknown }).WebSocket
    const url = this.url(target, since)
    try {
      return new (global as InitWebSocketConstructor)(url, {
        protocols: SUBPROTOCOL,
        headers,
      })
    } catch {
      // Browsers reject the options object since they cannot send WebSocket headers. The key
      // goes in an `os.key.` subprotocol entry instead, never in the URL; the server echoes
      // only `os.v2.jsonl`. Errors below never quote the protocols, which hold the key.
    }
    const collections = target.collections ?? "*"
    if (!TOKEN.test(this.apiKey)) {
      throw new StreamV2ConnectionError(
        "This runtime's WebSocket cannot send headers, and the API key has characters a WebSocket subprotocol cannot carry",
        collections,
        since,
      )
    }
    try {
      return new (global as BrowserWebSocketConstructor)(url, [
        SUBPROTOCOL,
        KEY_SUBPROTOCOL_PREFIX + this.apiKey,
      ])
    } catch (error) {
      throw new StreamV2ConnectionError(
        `This runtime's WebSocket could not be created (${(error as Error)?.name ?? "error"})`,
        collections,
        since,
      )
    }
  }
}

const unionEvents = (subscriptions: Subscription[]): string[] | null => {
  const events = new Set<string>()
  for (const subscription of subscriptions) {
    if (!subscription.events) {
      return null
    }
    for (const event of subscription.events) {
      events.add(event)
    }
  }
  return [...events].sort()
}

const isSubset = (items: string[], of: string[]): boolean => {
  const set = new Set(of)
  return items.every(item => set.has(item))
}
