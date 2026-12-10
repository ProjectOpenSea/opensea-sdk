import { StreamV2ConnectionError, type StreamV2WebSocket } from "./types"

/** A stream ID `[ms, n]`; the optional `0/` prefix carries no order. */
export type StreamPosition = readonly [number, number]

const STREAM_ID = /^(?:\d+\/)?(\d+)-(\d+)$/

export const parseStreamId = (id: unknown): StreamPosition | null => {
  if (typeof id !== "string") {
    return null
  }
  const match = STREAM_ID.exec(id)
  if (!match) {
    return null
  }
  // A gap or cursor at the end of a millisecond carries the u64 max sequence.
  const position = [
    Number(match[1]),
    Math.min(Number(match[2]), Number.MAX_SAFE_INTEGER),
  ] as const
  return position.every(Number.isSafeInteger) ? position : null
}

export const isAfter = (a: StreamPosition, b: StreamPosition): boolean =>
  a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])

// parseStreamId clamps the end-of-millisecond u64 max to MAX_SAFE_INTEGER; send it back unclamped.
const formatStreamId = (position: StreamPosition): string =>
  `${position[0]}-${position[1] === Number.MAX_SAFE_INTEGER ? "18446744073709551615" : position[1]}`

const BASE_RECONNECT_BACKOFF_MS = 250
const MAX_RECONNECT_BACKOFF_MS = 20_000

/**
 * Doubles from 250ms to 20s, then waits a random 50–100% of that, so clients
 * dropped together do not reconnect together and a capped retry waits 10–20s.
 */
export const defaultReconnectAfterMs = (tries: number): number => {
  const ceiling = Math.min(
    MAX_RECONNECT_BACKOFF_MS,
    BASE_RECONNECT_BACKOFF_MS * 2 ** Math.max(0, tries - 1),
  )
  return Math.round(ceiling / 2 + Math.random() * (ceiling / 2))
}

const WS_CLOSE_NORMAL = 1000
/** A socket that has received nothing for this many ping intervals is dead. */
const MISSED_PINGS_BEFORE_RECONNECT = 3
const DEFAULT_PING_MS = 5000
/** A socket that opens but sends no welcome counts as a failed connect. */
const WELCOME_TIMEOUT_MS = 15_000
/** The server closes a client that has sent nothing for two minutes; this keeps it well inside that. */
export const KEEPALIVE_INTERVAL_MS = 30_000
const KEEPALIVE_FRAME = JSON.stringify({ type: "ping" })
const WS_OPEN = 1

const utf8 = new TextDecoder()

const decodeText = (data: unknown): string | null => {
  if (typeof data === "string") {
    return data
  }
  if (ArrayBuffer.isView(data)) {
    return utf8.decode(data)
  }
  if (Object.prototype.toString.call(data) === "[object ArrayBuffer]") {
    return utf8.decode(data as ArrayBuffer)
  }
  return null
}

export interface ConnectionTarget {
  /** Collection slugs, or `null` for the firehose. */
  collections: string[] | null
  /** Event types, or `null` for every type. */
  events: string[] | null
}

export interface ConnectionCallbacks {
  /** Opens a socket for `since` (exclusive), or live when `null`. */
  createSocket(
    target: ConnectionTarget,
    since: string | null,
  ): StreamV2WebSocket
  onEvent(
    type: string,
    seq: string,
    position: StreamPosition,
    data: unknown,
  ): void
  /** Events after `after` up to and including `to` were lost; the socket stops. */
  onGap(
    after: string | null,
    to: string | null,
    reason: string | undefined,
  ): void
  /**
   * The server confirmed the subscription. `resumed` when it replays after
   * `since` first.
   */
  onWelcome(resumed: boolean): void
  /** The server's clock, in ms, from a welcome or ping. */
  onServerTime(ms: number): void
  /** Gave up after `maxFailedConnects` attempts in a row, or at once with `cause`. */
  onFailed(attempts: number, cause?: StreamV2ConnectionError): void
  onError(error: unknown): void
  log(message: string): void
}

/**
 * One socket and its reconnects. Each reconnect resumes with `since` set to
 * the last position the server confirmed, so the relay replays what the
 * socket missed and nothing is lost or repeated.
 */
export class Connection {
  private socket: StreamV2WebSocket | null = null
  private welcomed = false
  private failures = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private idleTimeoutMs: number | null = null
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null
  private lastFrameAt = 0
  private closed = false
  private positionId: string | null = null
  private position: StreamPosition | null = null
  private resumed = false

  constructor(
    public target: ConnectionTarget,
    private readonly callbacks: ConnectionCallbacks,
    private readonly reconnectAfterMs: (tries: number) => number,
    private readonly maxFailedConnects: number,
  ) {}

  /** The last position delivered or confirmed by the server. */
  /** Whether the current socket has sent its welcome. */
  get isWelcomed(): boolean {
    return this.welcomed
  }

  get lastPosition(): StreamPosition | null {
    return this.position
  }

  get name(): string {
    return this.target.collections?.join(",") ?? "*"
  }

  /**
   * Open a socket for `target`, replacing any current one. It resumes from
   * the current position, or from `since` when that is earlier.
   */
  reconfigure(target: ConnectionTarget, since: StreamPosition | null): void {
    this.target = target
    if (since && (!this.position || isAfter(this.position, since))) {
      this.position = since
      this.positionId = formatStreamId(since)
    }
    this.dropSocket("resubscribe")
    this.failures = 0
    this.connect()
  }

  close(): void {
    this.closed = true
    this.dropSocket("client disconnect")
  }

  private connect(): void {
    this.clearTimers()
    if (this.closed) {
      return
    }
    this.welcomed = false
    this.idleTimeoutMs = null
    this.callbacks.log(`connecting "${this.name}"`)
    let socket: StreamV2WebSocket
    try {
      this.resumed = this.positionId !== null
      socket = this.callbacks.createSocket(this.target, this.positionId)
    } catch (error) {
      if (error instanceof StreamV2ConnectionError) {
        this.closed = true
        this.callbacks.onFailed(this.failures + 1, error)
        return
      }
      this.callbacks.onError(error)
      this.handleClose(undefined)
      return
    }
    try {
      socket.binaryType = "arraybuffer"
    } catch {
      // A WebSocket without binaryType delivers strings or byte arrays.
    }
    this.socket = socket
    this.lastFrameAt = Date.now()
    this.idleTimeoutMs = WELCOME_TIMEOUT_MS
    this.armIdleTimer(WELCOME_TIMEOUT_MS)
    const isCurrent = () => this.socket === socket
    socket.onmessage = event => {
      if (isCurrent()) {
        this.lastFrameAt = Date.now()
        this.handleMessage(socket, event.data)
      }
    }
    // Node's WebSocket fires no close after a refused upgrade (401, 503).
    socket.onerror = event => {
      if (isCurrent()) {
        this.callbacks.onError(socketError(event))
        this.detach(socket)
        this.handleClose(1006)
      }
    }
    socket.onclose = event => {
      if (!isCurrent()) {
        return
      }
      const code = event?.code
      // 4400-4499: the server refused the request itself (e.g. a `since` in the future), which
      // a retry would repeat; the reason says why.
      if (code !== undefined && code >= 4400 && code < 4500 && !this.closed) {
        this.socket = null
        this.clearTimers()
        this.closed = true
        this.callbacks.onFailed(
          this.failures + 1,
          new StreamV2ConnectionError(
            `Server refused the subscription (${code}): ${event?.reason || "bad request"}`,
            this.target.collections ? [...this.target.collections].sort() : "*",
            this.positionId,
          ),
        )
        return
      }
      this.handleClose(code)
    }
  }

  /** The last stream ID this socket delivered, to resume from. */
  get resumeFrom(): string | null {
    return this.positionId
  }

  private handleClose(code: number | undefined): void {
    this.callbacks.log(`"${this.name}" closed (code ${code ?? "unknown"})`)
    this.clearTimers()
    this.socket = null
    if (this.closed) {
      return
    }
    if (!this.welcomed) {
      this.failures += 1
      if (this.failures >= this.maxFailedConnects) {
        this.closed = true
        this.callbacks.onFailed(this.failures)
        return
      }
    }
    this.welcomed = false
    const tries = Math.max(1, this.failures)
    const delay = this.reconnectAfterMs(tries)
    this.callbacks.log(`reconnecting "${this.name}" in ${delay}ms`)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, delay)
  }

  private handleMessage(socket: StreamV2WebSocket, data: unknown): void {
    const text = decodeText(data)
    if (text === null) {
      this.callbacks.onError(
        new Error("Received an undecodable frame from stream"),
      )
      return
    }
    // JSON never contains a raw newline, so splitting cannot cut a frame.
    for (const line of text.split("\n")) {
      if (line.length > 0) {
        this.handleLine(line)
      }
      if (this.socket !== socket) {
        return
      }
    }
  }

  /** The server's pings need no answer; the client's own keepalive shows it is still there. */
  private startKeepalive(socket: StreamV2WebSocket): void {
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer)
    }
    this.keepaliveTimer = setInterval(() => {
      if (this.socket !== socket || socket.readyState !== WS_OPEN) {
        return
      }
      try {
        socket.send(KEEPALIVE_FRAME)
      } catch (error) {
        this.callbacks.onError(error)
      }
    }, KEEPALIVE_INTERVAL_MS)
  }

  private serverTime(t: unknown): void {
    if (typeof t === "number" && Number.isFinite(t)) {
      this.callbacks.onServerTime(t)
    }
  }

  private handleLine(line: string): void {
    let frame: Record<string, unknown>
    try {
      frame = JSON.parse(line)
    } catch {
      this.callbacks.onError(new Error("Received malformed JSON from stream"))
      return
    }
    switch (frame?.type) {
      case "event": {
        if (typeof frame.event !== "string" || typeof frame.seq !== "string") {
          this.callbacks.onError(new Error("Received an event without seq"))
          return
        }
        const position = parseStreamId(frame.seq)
        if (!position) {
          this.callbacks.onError(new Error(`Unparseable seq "${frame.seq}"`))
          return
        }
        if (this.position && !isAfter(position, this.position)) {
          return
        }
        this.position = position
        this.positionId = frame.seq
        this.callbacks.onEvent(frame.event, frame.seq, position, frame.data)
        return
      }
      case "ping":
        this.advanceTo(frame.cursor)
        this.serverTime(frame.t)
        return
      case "welcome": {
        // Before onWelcome: a subscription's start is set from the server's clock.
        this.serverTime(frame.t)
        this.welcomed = true
        if (this.socket) {
          this.startKeepalive(this.socket)
        }
        this.failures = 0
        this.callbacks.log(`"${this.name}" subscribed`)
        // A resumed socket's welcome cursor is live's start, after the replay.
        const cursor = frame.cursor
        const liveStart =
          typeof cursor === "string"
            ? cursor
            : cursor && typeof cursor === "object"
              ? (cursor as Record<string, unknown>)["0"]
              : null
        if (this.positionId === null) {
          this.advanceTo(liveStart)
        }
        this.callbacks.onWelcome(this.resumed)
        const pingMs =
          typeof frame.ping_ms === "number" ? frame.ping_ms : DEFAULT_PING_MS
        if (this.idleTimer) {
          clearTimeout(this.idleTimer)
          this.idleTimer = null
        }
        this.idleTimeoutMs =
          pingMs > 0 ? pingMs * MISSED_PINGS_BEFORE_RECONNECT : null
        if (this.idleTimeoutMs !== null) {
          this.armIdleTimer(this.idleTimeoutMs)
        }
        return
      }
      case "gap":
        this.callbacks.onGap(
          typeof frame.after === "string" ? frame.after : this.positionId,
          typeof frame.to === "string" ? frame.to : null,
          typeof frame.reason === "string" ? frame.reason : undefined,
        )
        return
      default:
        // Unknown control frames are ignored so the server can add new ones.
        return
    }
  }

  private advanceTo(id: unknown): void {
    const position = parseStreamId(id)
    if (position && (!this.position || isAfter(position, this.position))) {
      this.position = position
      this.positionId = id as string
    }
  }

  /** A half-open socket receives nothing; reconnect instead of waiting. */
  private armIdleTimer(delay: number): void {
    const socket = this.socket
    const timeout = this.idleTimeoutMs
    if (!socket || timeout === null) {
      return
    }
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      if (this.socket !== socket) {
        return
      }
      const idle = Date.now() - this.lastFrameAt
      if (idle < timeout) {
        this.armIdleTimer(timeout - idle)
        return
      }
      this.callbacks.log(`no frame on "${this.name}" for ${idle}ms`)
      this.detach(socket)
      this.handleClose(1006)
    }, delay)
  }

  private dropSocket(reason: string): void {
    this.clearTimers()
    const socket = this.socket
    this.socket = null
    this.welcomed = false
    if (socket) {
      this.detach(socket, reason)
    }
  }

  private detach(socket: StreamV2WebSocket, reason?: string): void {
    socket.onclose = null
    socket.onerror = null
    socket.onmessage = null
    socket.onopen = null
    try {
      socket.close(WS_CLOSE_NORMAL, reason)
    } catch {
      // Closing a socket that already failed can throw in some runtimes.
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer)
      this.keepaliveTimer = null
    }
  }
}

/**
 * An Error for a socket error event. The raw event is not passed on: it
 * holds the socket and is not an Error.
 */
const socketError = (event: unknown): Error => {
  const detail = (event as { error?: unknown; message?: unknown } | null)?.error
  if (detail instanceof Error) {
    return detail
  }
  const message = (event as { message?: unknown } | null)?.message
  return new Error(
    typeof message === "string" && message
      ? `WebSocket error: ${message}`
      : "WebSocket error",
  )
}
