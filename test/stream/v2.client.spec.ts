import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import {
  EventType,
  OpenSeaStreamV2Client,
  type StreamV2ClientConfig,
  StreamV2ConnectionError,
  StreamV2GapError,
  type StreamV2SubscribeOptions,
  type StreamV2WebSocketConstructor,
} from "../../src/stream"
import {
  defaultReconnectAfterMs,
  KEEPALIVE_INTERVAL_MS,
} from "../../src/stream/v2/connection"

const ENDPOINT = "ws://localhost:1234"

class FakeSocket {
  static instances: FakeSocket[] = []
  readyState = 0
  binaryType = "blob"
  sent: string[] = []
  closedByClient = false
  onopen: ((event: unknown) => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null

  constructor(
    public url: string,
    public protocols: unknown,
    public options?: { headers: Record<string, string> },
  ) {
    FakeSocket.instances.push(this)
  }

  get path(): string {
    return new URL(this.url).pathname
  }

  get query(): URLSearchParams {
    return new URL(this.url).searchParams
  }

  send(data: string): void {
    this.sent.push(data)
  }

  close(): void {
    this.closedByClient = true
    this.readyState = 3
  }

  receive(...frames: object[]): void {
    this.onmessage?.({
      data: new TextEncoder().encode(
        frames.map(frame => JSON.stringify(frame)).join("\n"),
      ).buffer,
    })
  }

  welcome(cursor: unknown = null, pingMs = 5000, t?: number): void {
    this.readyState = 1
    this.receive({ type: "welcome", topic: "t", cursor, ping_ms: pingMs, t })
  }

  event(seq: string, slug: string, type = "item_sold"): void {
    this.receive(eventFrame(seq, slug, type))
  }

  serverClose(code = 1006, reason?: string): void {
    this.readyState = 3
    this.onclose?.({ code, reason })
  }
}

const eventFrame = (seq: string, slug: string, type = "item_sold") => ({
  type: "event",
  v: 1,
  event: type,
  seq,
  data: {
    event_type: type,
    payload: { collection: { slug }, item: { nft_id: `${slug}/${seq}` } },
  },
})

const sockets = () => FakeSocket.instances
const open = () => sockets().filter(socket => !socket.closedByClient)
const flush = () => new Promise<void>(resolve => queueMicrotask(resolve))

let client: OpenSeaStreamV2Client | undefined
const errors: unknown[] = []

const makeClient = (config: Partial<StreamV2ClientConfig> = {}) => {
  client = new OpenSeaStreamV2Client({
    apiKey: "key",
    endpoint: ENDPOINT,
    webSocket: FakeSocket as unknown as StreamV2WebSocketConstructor,
    onError: error => errors.push(error),
    ...config,
  })
  return client
}

beforeEach(() => {
  FakeSocket.instances = []
  errors.length = 0
})

afterEach(() => {
  client?.disconnect()
  client = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("packing", () => {
  test("puts every subscription's collections on one socket", async () => {
    const c = makeClient()
    c.subscribe({ collections: ["b", "a"] }, () => {})
    c.subscribe({ collections: ["c", "a"] }, () => {})
    await flush()

    expect(sockets()).toHaveLength(1)
    const [socket] = sockets()
    expect(socket.path).toBe("/subscribe/a,b,c")
    expect(socket.protocols).toBe("os.v2.jsonl")
    expect(socket.options?.headers).toEqual({ "X-API-KEY": "key" })
    expect(socket.query.has("token")).toBe(false)
    expect(socket.query.has("since")).toBe(false)
    expect(socket.binaryType).toBe("arraybuffer")
  })

  test("opens another socket past maxCollectionsPerSocket", async () => {
    const c = makeClient({ maxCollectionsPerSocket: 2 })
    c.subscribe({ collections: ["a", "b", "c"] }, () => {})
    await flush()

    expect(sockets().map(socket => socket.path)).toEqual([
      "/subscribe/a,b",
      "/subscribe/c",
    ])
    expect(c.socketCount).toBe(2)
  })

  test("the firehose gets a socket of its own", async () => {
    const c = makeClient()
    c.subscribe({}, () => {})
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()

    expect(
      sockets()
        .map(socket => socket.path)
        .sort(),
    ).toEqual(["/subscribe", "/subscribe/a"])
  })

  test("unsubscribing frees its sockets for an immediate subscribe", async () => {
    const c = makeClient({ maxCollectionsPerSocket: 1 })
    c.subscribe({ collections: ["a"] }, () => {}).unsubscribe()
    c.subscribe({ collections: ["b"] }, () => {})
    await flush()
    expect(open().map(socket => socket.path)).toEqual(["/subscribe/b"])
  })

  test("an unused firehose socket closes", async () => {
    const c = makeClient()
    c.subscribe({}, () => {}).unsubscribe()
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    expect(open().map(socket => socket.path)).toEqual(["/subscribe/a"])
  })

  test("an emptied collection socket closes", async () => {
    const c = makeClient()
    c.subscribe({ collections: ["a"] }, () => {}).unsubscribe()
    c.subscribe({}, () => {})
    await flush()
    expect(open().map(socket => socket.path)).toEqual(["/subscribe"])
  })

  test("requests the union of event types, and every type when one subscription has no filter", async () => {
    const c = makeClient()
    c.subscribe({ collections: ["a"], events: [EventType.ITEM_SOLD] }, () => {})
    c.subscribe(
      { collections: ["b"], events: [EventType.ITEM_LISTED] },
      () => {},
    )
    await flush()
    expect(sockets()[0].query.get("events")).toBe("item_listed,item_sold")

    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    expect(open()).toHaveLength(1)
    expect(open()[0].query.has("events")).toBe(false)
  })
})

describe("delivery", () => {
  test("routes events by collection and event type", async () => {
    const c = makeClient()
    const a = vi.fn()
    const b = vi.fn()
    const all = vi.fn()
    c.subscribe({ collections: ["a"], events: [EventType.ITEM_SOLD] }, a)
    c.subscribe({ collections: ["b"] }, b)
    c.subscribe({ collections: ["a", "b"] }, all)
    await flush()
    const [socket] = sockets()
    socket.welcome()

    socket.event("0/1-0", "a")
    socket.event("0/1-1", "a", "item_listed")
    socket.event("0/1-2", "b")
    socket.event("0/1-3", "other")

    expect(a.mock.calls.map(([event]) => event.seq)).toEqual(["0/1-0"])
    expect(b.mock.calls.map(([event]) => event.seq)).toEqual(["0/1-2"])
    expect(all.mock.calls.map(([event]) => event.seq)).toEqual([
      "0/1-0",
      "0/1-1",
      "0/1-2",
    ])
    expect(a.mock.calls[0][0]).toMatchObject({
      type: "item_sold",
      message: { payload: { collection: { slug: "a" } } },
    })
  })

  test("drops an event at or before the last delivered position", async () => {
    const c = makeClient()
    const handler = vi.fn()
    c.subscribe({ collections: ["a"] }, handler)
    await flush()
    const [socket] = sockets()
    socket.welcome()

    socket.event("0/5-1", "a")
    socket.event("0/5-1", "a")
    socket.event("0/5-0", "a")
    socket.event("0/5-2", "a")

    expect(handler.mock.calls.map(([event]) => event.seq)).toEqual([
      "0/5-1",
      "0/5-2",
    ])
  })

  test("a throwing handler reports to onError and others still receive the event", async () => {
    const c = makeClient()
    const after = vi.fn()
    c.subscribe({ collections: ["a"] }, () => {
      throw new Error("boom")
    })
    c.subscribe({ collections: ["a"] }, after)
    await flush()
    sockets()[0].welcome()
    sockets()[0].event("0/1-0", "a")

    expect(after).toHaveBeenCalledTimes(1)
    expect(errors).toEqual([new Error("boom")])
  })

  test.each([
    ["maxCollectionsPerSocket", -1],
    ["maxCollectionsPerSocket", 1.5],
    ["maxCollectionsPerSocket", 51],
  ])("rejects %s %s", (name, value) => {
    expect(() => makeClient({ [name]: value })).toThrow(RangeError)
  })

  test("a subscription another handler unsubscribed gets no more events", async () => {
    const c = makeClient()
    const second = vi.fn()
    let other: { unsubscribe(): void } | undefined
    c.subscribe({ collections: ["a"] }, () => other?.unsubscribe())
    other = c.subscribe({ collections: ["a"] }, second)
    await flush()
    sockets()[0].welcome()
    sockets()[0].event("0/1-0", "a")

    expect(second).not.toHaveBeenCalled()
  })

  test("does not answer the server's pings", async () => {
    const c = makeClient()
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    sockets()[0].welcome()
    sockets()[0].receive({ type: "ping", t: 42, cursor: "9-0" })

    expect(sockets()[0].sent).toEqual([])
  })

  test("sends a keepalive every 30 seconds once welcomed, so the server keeps it", async () => {
    vi.useFakeTimers()
    const c = makeClient()
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    const [socket] = sockets()
    vi.advanceTimersByTime(10_000)
    expect(socket.sent).toEqual([])

    socket.welcome(null, 0)
    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS - 1)
    expect(socket.sent).toEqual([])
    vi.advanceTimersByTime(1)
    expect(socket.sent).toEqual(['{"type":"ping"}'])
    vi.advanceTimersByTime(3 * KEEPALIVE_INTERVAL_MS)
    expect(socket.sent).toHaveLength(4)
    // The server closes a client silent for two minutes; the keepalive stays well inside that.
    expect(KEEPALIVE_INTERVAL_MS).toBeLessThanOrEqual(60_000)
  })

  test("a replaced or closed socket stops sending keepalives", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100 })
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    const [first] = sockets()
    first.welcome(null, 0)
    first.serverClose(1006)
    vi.advanceTimersByTime(100)
    const second = sockets()[1]
    second.welcome(null, 0)
    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS)
    expect(first.sent).toEqual([])
    expect(second.sent).toEqual(['{"type":"ping"}'])

    c.disconnect()
    vi.advanceTimersByTime(2 * KEEPALIVE_INTERVAL_MS)
    expect(second.sent).toHaveLength(1)
  })

  test("a gap the server could not replay stops the socket with an error", async () => {
    vi.useFakeTimers()
    const onError = vi.fn()
    const handler = vi.fn()
    const c = makeClient({ onError })
    c.subscribe({ collections: ["b", "a"] }, handler)
    await flush()
    const [socket] = sockets()
    socket.welcome()
    socket.event("0/7-0", "a")
    socket.receive({
      type: "gap",
      recovered: false,
      reason: "replay_window_exceeded",
      after: "0/7-0",
      to: "0/9-18446744073709551615",
    })
    socket.event("0/10-0", "a")
    await vi.advanceTimersByTimeAsync(60_000)

    expect(onError).toHaveBeenCalledTimes(1)
    const [error] = onError.mock.calls[0]
    expect(error).toBeInstanceOf(StreamV2GapError)
    expect(error.gap).toEqual({
      collections: ["a", "b"],
      after: "0/7-0",
      to: "0/9-18446744073709551615",
      reason: "replay_window_exceeded",
    })
    expect(error.message).toContain("0/9-18446744073709551615")
    expect(error.since).toBe("0/9-18446744073709551615")
    expect(handler).toHaveBeenCalledTimes(1)
    expect(sockets()).toHaveLength(1)
    expect(c.socketCount).toBe(0)
    expect(() => c.subscribe({ since: error.since }, () => {})).not.toThrow()
  })

  test("a since cancelled before the socket opens does not replay for others", async () => {
    const c = makeClient()
    const first = c.subscribe({ collections: ["a"], since: "0/5-0" }, () => {})
    first.unsubscribe()
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()

    expect(sockets()).toHaveLength(1)
    expect(sockets()[0].query.has("since")).toBe(false)
  })
})

describe("changing subscriptions", () => {
  test("adding a collection reopens the socket from the last position, without repeats", async () => {
    const c = makeClient()
    const first = vi.fn()
    const second = vi.fn()
    c.subscribe({ collections: ["a"] }, first)
    await flush()
    const old = sockets()[0]
    old.welcome()
    old.event("0/1-0", "a")

    c.subscribe({ collections: ["b"] }, second)
    await flush()

    expect(old.closedByClient).toBe(true)
    const next = open()[0]
    expect(next.path).toBe("/subscribe/a,b")
    expect(next.query.get("since")).toBe("0/1-0")
    next.welcome()
    // The relay replays after `since`; anything earlier is a repeat.
    next.event("0/1-0", "a")
    next.event("0/1-1", "a")
    next.event("0/1-2", "b")

    expect(first.mock.calls.map(([event]) => event.seq)).toEqual([
      "0/1-0",
      "0/1-1",
    ])
    expect(second.mock.calls.map(([event]) => event.seq)).toEqual(["0/1-2"])
  })

  test("subscribing within the current collections and types keeps the socket", async () => {
    const c = makeClient()
    c.subscribe({ collections: ["a", "b"] }, () => {})
    await flush()
    c.subscribe({ collections: ["b"], events: [EventType.ITEM_SOLD] }, () => {})
    await flush()

    expect(sockets()).toHaveLength(1)
  })

  test("unsubscribing narrows without reopening and closes an unused socket", async () => {
    const c = makeClient()
    const a = vi.fn()
    const subA = c.subscribe({ collections: ["a"] }, a)
    const subB = c.subscribe({ collections: ["b"] }, () => {})
    await flush()
    const [socket] = sockets()
    socket.welcome()

    subA.unsubscribe()
    await flush()
    expect(socket.closedByClient).toBe(false)
    socket.event("0/1-0", "a")
    expect(a).not.toHaveBeenCalled()

    subB.unsubscribe()
    await flush()
    expect(socket.closedByClient).toBe(true)
    expect(c.socketCount).toBe(0)
  })

  test("a collection dropped and re-added on another socket is delivered once", async () => {
    const c = makeClient({ maxCollectionsPerSocket: 2 })
    const sub = c.subscribe({ collections: ["a", "b"] }, () => {})
    await flush()
    const first = sockets()[0]
    first.welcome()
    sub.unsubscribe()
    c.subscribe({ collections: ["c"] }, () => {})
    await flush()

    const handler = vi.fn()
    c.subscribe({ collections: ["a"] }, handler)
    await flush()
    const current = open()
    expect(current).toHaveLength(1)
    expect(current[0].path).toBe("/subscribe/a,c")
    expect(first.closedByClient).toBe(true)
    current[0].welcome()
    current[0].event("0/1-0", "a")
    expect(handler).toHaveBeenCalledTimes(1)
  })

  test("since replays for the new subscription only", async () => {
    const c = makeClient()
    const live = vi.fn()
    const replay = vi.fn()
    c.subscribe({ collections: ["a"] }, live)
    await flush()
    const old = sockets()[0]
    old.welcome()
    old.event("0/9-0", "a")

    c.subscribe({ collections: ["a"], since: "0/5-0" }, replay)
    await flush()
    const next = open()[0]
    expect(next.query.get("since")).toBe("5-0")
    next.welcome()
    next.event("0/6-0", "a")
    next.event("0/9-0", "a")
    next.event("0/10-0", "a")

    expect(live.mock.calls.map(([event]) => event.seq)).toEqual([
      "0/9-0",
      "0/10-0",
    ])
    expect(replay.mock.calls.map(([event]) => event.seq)).toEqual([
      "0/6-0",
      "0/9-0",
      "0/10-0",
    ])
  })
})

describe("starting a subscription without since", () => {
  // The client's clock runs far ahead of the server's; only ping times count.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "performance"] })
    vi.setSystemTime(10_000_000)
  })

  test("a live subscription added while a since socket connects skips its replay", async () => {
    const c = makeClient()
    const live = vi.fn()
    const replay = vi.fn()
    c.subscribe({ collections: ["a"], since: "0/5-0" }, replay)
    await flush()
    c.subscribe({ collections: ["a"] }, live)
    await flush()
    const socket = open().find(each => each.path === "/subscribe/a")
    vi.advanceTimersByTime(2_000)
    socket?.welcome(null, 5000, 9000)
    socket?.event("0/6000-0", "a")
    socket?.event("0/8000-0", "a")

    expect(open().filter(each => each.path === "/subscribe/a")).toHaveLength(1)
    expect(replay).toHaveBeenCalledTimes(2)
    expect(live.mock.calls.map(([event]) => event.seq)).toEqual(["0/8000-0"])
  })

  test("a live subscription opened with a since one skips its replay, from the welcome's clock", async () => {
    const c = makeClient()
    const live = vi.fn()
    const replay = vi.fn()
    c.subscribe({ collections: ["a"] }, live)
    c.subscribe({ collections: ["a"], since: "0/5-0" }, replay)
    await flush()
    const socket = open().find(each => each.path === "/subscribe/a")
    expect(socket?.query.get("since")).toBe("5-0")
    // No ping yet. The welcome arrives 2 s after the live subscription was made, at server time
    // 9000: it starts at 7000, so what was published while connecting still reaches it.
    vi.advanceTimersByTime(2_000)
    socket?.welcome(null, 5000, 9000)
    socket?.event("0/6000-0", "a")
    socket?.event("0/8000-0", "a")
    socket?.event("0/10000-0", "a")

    expect(live.mock.calls.map(([event]) => event.seq)).toEqual([
      "0/8000-0",
      "0/10000-0",
    ])
    expect(replay.mock.calls.map(([event]) => event.seq)).toEqual([
      "0/6000-0",
      "0/8000-0",
      "0/10000-0",
    ])
  })

  test("a subscription made earlier, with no position, skips another's replay", async () => {
    const c = makeClient()
    const live = vi.fn()
    const replay = vi.fn()
    c.subscribe({}, () => {})
    c.subscribe({ collections: ["a"] }, live)
    await flush()
    const firehose = sockets().find(socket => socket.path === "/subscribe")
    firehose?.welcome()
    firehose?.receive({ type: "ping", t: 9000 })
    sockets()
      .find(socket => socket.path === "/subscribe/a")
      ?.welcome()

    c.subscribe({ collections: ["a"], since: "0/5-0" }, replay)
    await flush()
    const socket = open().find(each => each.path === "/subscribe/a")
    expect(socket?.query.get("since")).toBe("5-0")
    socket?.welcome()
    socket?.event("0/6000-0", "a")
    socket?.event("0/8000-0", "a")
    socket?.event("0/10000-0", "a")

    expect(live.mock.calls.map(([event]) => event.seq)).toEqual(["0/10000-0"])
    expect(replay.mock.calls.map(([event]) => event.seq)).toEqual([
      "0/6000-0",
      "0/8000-0",
      "0/10000-0",
    ])
  })

  test("an existing subscriber resumes after the socket's position, not the server's time, when another replays", async () => {
    const c = makeClient()
    const live = vi.fn()
    const replay = vi.fn()
    c.subscribe({ collections: ["a"] }, live)
    await flush()
    const first = sockets().find(socket => socket.path === "/subscribe/a")
    first?.welcome()
    // Delivered up to 7000; the server's clock is already at 9000.
    first?.receive({ type: "ping", t: 9000, cursor: "7000-0" })

    c.subscribe({ collections: ["a"], since: "0/5-0" }, replay)
    await flush()
    const socket = open().find(each => each.path === "/subscribe/a")
    expect(socket?.query.get("since")).toBe("5-0")
    socket?.welcome()
    socket?.event("0/6000-0", "a")
    socket?.event("0/8000-0", "a")
    socket?.event("0/10000-0", "a")

    expect(live.mock.calls.map(([event]) => event.seq)).toEqual([
      "0/8000-0",
      "0/10000-0",
    ])
    expect(replay).toHaveBeenCalledTimes(3)
  })

  test("a subscription joining a welcomed socket with no clock or position still gets events", async () => {
    const c = makeClient()
    const first = vi.fn()
    const second = vi.fn()
    c.subscribe({ collections: ["a"] }, first)
    await flush()
    const socket = sockets().find(each => each.path === "/subscribe/a")
    socket?.welcome()
    c.subscribe({ collections: ["a"] }, second)
    await flush()
    socket?.event("0/6000-0", "a")

    expect(open().filter(each => each.path === "/subscribe/a")).toHaveLength(1)
    expect(second.mock.calls.map(([event]) => event.seq)).toEqual(["0/6000-0"])
  })

  test("a subscription added during another's replay skips the rest of it", async () => {
    const c = makeClient()
    const replay = vi.fn()
    const late = vi.fn()
    c.subscribe({ collections: ["a"], since: "0/5-0" }, replay)
    await flush()
    const [socket] = sockets()
    socket.welcome()
    socket.event("0/6000-0", "a")
    socket.receive({ type: "ping", t: 20_000 })

    c.subscribe({ collections: ["a"] }, late)
    await flush()
    expect(open()).toEqual([socket])
    socket.event("0/7000-0", "a")
    socket.event("0/21000-0", "a")

    expect(replay).toHaveBeenCalledTimes(3)
    expect(late.mock.calls.map(([event]) => event.seq)).toEqual(["0/21000-0"])
  })

  test("before any ping, a new subscription starts at the socket's position", async () => {
    const c = makeClient()
    const late = vi.fn()
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    const [socket] = sockets()
    socket.welcome()
    socket.event("0/100-0", "a")

    c.subscribe({ collections: ["a"] }, late)
    await flush()
    socket.event("0/100-0", "a")
    socket.event("0/101-0", "a")

    expect(late.mock.calls.map(([event]) => event.seq)).toEqual(["0/101-0"])
  })
})

describe("reconnect", () => {
  test("resumes after the last delivered event", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100 })
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    const first = sockets()[0]
    first.welcome()
    first.event("0/3-1", "a")
    first.serverClose(1001)

    vi.advanceTimersByTime(100)
    expect(sockets()).toHaveLength(2)
    expect(sockets()[1].query.get("since")).toBe("0/3-1")
  })

  test("resumes from a later ping cursor, or the welcome cursor before any event", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100 })
    c.subscribe({}, () => {})
    await flush()
    const first = sockets()[0]
    first.welcome({ "0": "2-0" })
    first.serverClose()
    vi.advanceTimersByTime(100)
    expect(sockets()[1].query.get("since")).toBe("2-0")

    sockets()[1].welcome({})
    sockets()[1].event("0/3-0", "x")
    sockets()[1].receive({ type: "ping", t: 1, cursor: "4-2" })
    sockets()[1].serverClose()
    vi.advanceTimersByTime(100)
    expect(sockets()[2].query.get("since")).toBe("4-2")
  })

  test("a socket that opens but sends no welcome counts as a failed connect", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100, maxFailedConnects: 2 })
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()

    vi.advanceTimersByTime(14_999)
    expect(sockets()).toHaveLength(1)
    vi.advanceTimersByTime(1 + 100)
    expect(sockets()).toHaveLength(2)
    expect(sockets()[0].closedByClient).toBe(true)

    vi.advanceTimersByTime(15_000)
    expect(c.socketCount).toBe(0)
    expect(errors.some(error => error instanceof StreamV2ConnectionError)).toBe(
      true,
    )
  })

  test("a welcome with ping_ms 0 turns the timeout off", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100 })
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    sockets()[0].welcome(null, 0)

    vi.advanceTimersByTime(60_000)
    expect(sockets()).toHaveLength(1)
  })

  test("an error with no close still reconnects", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100 })
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    sockets()[0].onerror?.(new Error("401"))

    vi.advanceTimersByTime(100)
    expect(sockets()).toHaveLength(2)
    expect(sockets()[0].closedByClient).toBe(true)
  })

  test("backs off on failures in a row and resets once welcomed", async () => {
    vi.useFakeTimers()
    const reconnectAfterMs = vi.fn((_tries: number) => 100)
    const c = makeClient({ reconnectAfterMs })
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()

    sockets()[0].serverClose()
    vi.advanceTimersByTime(100)
    sockets()[1].serverClose()
    vi.advanceTimersByTime(100)
    expect(reconnectAfterMs.mock.calls.map(([tries]) => tries)).toEqual([1, 2])

    sockets()[2].welcome()
    sockets()[2].serverClose()
    expect(reconnectAfterMs).toHaveBeenLastCalledWith(1)
  })

  test("gives up after maxFailedConnects attempts in a row", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100, maxFailedConnects: 3 })
    c.subscribe({ collections: ["b", "a"] }, () => {})
    await flush()
    for (let attempt = 0; attempt < 3; attempt++) {
      sockets()[attempt].serverClose()
      vi.advanceTimersByTime(100)
    }

    expect(sockets()).toHaveLength(3)
    expect(c.socketCount).toBe(0)
    const failure = errors.find(
      error => error instanceof StreamV2ConnectionError,
    )
    expect(failure).toMatchObject({ collections: ["a", "b"], since: null })
  })

  test("giving up reports the last delivered stream ID to resume from", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100, maxFailedConnects: 2 })
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    sockets()[0].welcome()
    sockets()[0].event("0/7-0", "a")
    sockets()[0].serverClose()
    for (let attempt = 1; attempt <= 2; attempt++) {
      vi.advanceTimersByTime(100)
      sockets()[attempt].serverClose()
    }

    const failure = errors.find(
      error => error instanceof StreamV2ConnectionError,
    )
    expect(failure).toMatchObject({ collections: ["a"], since: "0/7-0" })
  })

  test("without onError or logger, giving up is reported to console.error", async () => {
    vi.useFakeTimers()
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
    const c = new OpenSeaStreamV2Client({
      apiKey: "key",
      endpoint: ENDPOINT,
      webSocket: FakeSocket as unknown as StreamV2WebSocketConstructor,
      reconnectAfterMs: () => 100,
      maxFailedConnects: 1,
    })
    client = c
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    sockets()[0].serverClose()

    expect(consoleError).toHaveBeenCalledWith(
      "[ERROR]:",
      expect.any(StreamV2ConnectionError),
    )
    consoleError.mockRestore()
  })

  test("reconnects a socket that receives nothing for three ping intervals", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100 })
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    sockets()[0].welcome(null, 1000)

    vi.advanceTimersByTime(2999)
    expect(sockets()).toHaveLength(1)
    vi.advanceTimersByTime(1 + 100)
    expect(sockets()).toHaveLength(2)
    expect(sockets()[0].closedByClient).toBe(true)
  })

  test.each([
    [1, 125, 250],
    [2, 250, 500],
    [7, 8000, 16_000],
    [8, 10_000, 20_000],
    [50, 10_000, 20_000],
  ])("default backoff for attempt %i waits %ims to %ims", (tries, min, max) => {
    const random = vi.spyOn(Math, "random")
    random.mockReturnValue(0)
    expect(defaultReconnectAfterMs(tries)).toBe(min)
    random.mockReturnValue(0.999_999)
    expect(defaultReconnectAfterMs(tries)).toBe(max)
    random.mockRestore()
  })
})

describe("authentication", () => {
  test("a global WebSocket that takes headers gets the key as a header", async () => {
    const calls: unknown[][] = []
    vi.stubGlobal(
      "WebSocket",
      class extends FakeSocket {
        constructor(...args: [string, unknown]) {
          super(...args)
          calls.push(args)
        }
      },
    )
    const c = new OpenSeaStreamV2Client({ apiKey: "key", endpoint: ENDPOINT })
    client = c
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()

    expect(calls[0][1]).toEqual({
      protocols: "os.v2.jsonl",
      headers: { "X-API-KEY": "key" },
    })
    expect(sockets()[0].query.has("token")).toBe(false)
  })

  test("a browser WebSocket sends the key in an os.key subprotocol, never the URL", async () => {
    const calls: { url: string; protocols: unknown }[] = []
    vi.stubGlobal(
      "WebSocket",
      class extends FakeSocket {
        constructor(url: string, protocols: unknown) {
          calls.push({ url, protocols })
          // Browsers stringify an options object into an invalid protocol.
          if (!Array.isArray(protocols)) {
            throw new DOMException("invalid protocol", "SyntaxError")
          }
          super(url, protocols.join(", "))
        }
      },
    )
    const c = new OpenSeaStreamV2Client({
      apiKey: "s3cret",
      endpoint: ENDPOINT,
    })
    client = c
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()

    expect(calls).toHaveLength(2)
    expect(calls[1].protocols).toEqual(["os.v2.jsonl", "os.key.s3cret"])
    expect(calls.every(call => !call.url.includes("s3cret"))).toBe(true)
    expect(sockets()).toHaveLength(1)
  })

  test("a browser stops at once when the key cannot be a subprotocol", async () => {
    const urls: string[] = []
    vi.stubGlobal(
      "WebSocket",
      class extends FakeSocket {
        constructor(url: string, protocols: unknown) {
          urls.push(url)
          if (!Array.isArray(protocols)) {
            throw new DOMException("invalid protocol", "SyntaxError")
          }
          super(url, protocols.join(", "))
        }
      },
    )
    const errors: unknown[] = []
    const c = new OpenSeaStreamV2Client({
      apiKey: "s3cr&t key",
      endpoint: ENDPOINT,
      onError: error => errors.push(error),
    })
    client = c
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()

    expect(sockets()).toHaveLength(0)
    expect(urls).toHaveLength(1)
    expect(urls[0]).not.toContain("s3cr")
    expect(errors).toHaveLength(1)
    expect(errors[0]).toBeInstanceOf(StreamV2ConnectionError)
    expect(String(errors[0])).not.toContain("s3cr")
    expect(c.socketCount).toBe(0)
  })
})

test("a real WebSocket handshake sends the packed path, event union, subprotocol and API key header", async () => {
  const { createServer } = await import("node:http")
  const server = createServer()
  const upgrade = new Promise<{
    url?: string
    headers: Record<string, unknown>
  }>(resolve =>
    server.on("upgrade", (request, socket) => {
      resolve({ url: request.url, headers: request.headers })
      socket.destroy()
    }),
  )
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as { port: number }
  const c = new OpenSeaStreamV2Client({
    apiKey: "secret",
    endpoint: `ws://127.0.0.1:${port}`,
    onError: () => {},
  })
  client = c
  c.subscribe(
    {
      collections: ["b", "a"],
      events: [EventType.ITEM_SOLD],
      since: "0/1796303265827-7",
    },
    () => {},
  )
  c.subscribe(
    {
      collections: ["c"],
      events: [EventType.ITEM_LISTED, EventType.ITEM_SOLD],
    },
    () => {},
  )
  const request = await upgrade
  server.close()

  expect(request.url).toBe(
    "/subscribe/a,b,c?events=item_listed,item_sold&since=1796303265827-7",
  )
  expect(request.headers["x-api-key"]).toBe("secret")
  expect(request.headers["sec-websocket-protocol"]).toBe("os.v2.jsonl")
})

describe("refused requests", () => {
  test("a 4400 close stops the socket at once and reports the server's reason", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100, maxFailedConnects: 5 })
    c.subscribe({ collections: ["b", "a"], since: "0/1-0" }, () => {})
    await flush()
    sockets()[0].serverClose(4400, "since is in the future")
    vi.advanceTimersByTime(10_000)

    expect(sockets()).toHaveLength(1)
    expect(c.socketCount).toBe(0)
    expect(errors).toHaveLength(1)
    const error = errors[0] as StreamV2ConnectionError
    expect(error).toBeInstanceOf(StreamV2ConnectionError)
    expect(error.message).toBe(
      "Server refused the subscription (4400): since is in the future",
    )
    expect(error.collections).toEqual(["a", "b"])
    expect(error.since).toBe("1-0")
  })

  test("a collection left by a failed socket can be subscribed again", async () => {
    const c = makeClient()
    c.subscribe({ collections: ["x"] }, () => {})
    await flush()
    sockets()[0].serverClose(4400, "bad request")
    const replacement = c.subscribe({ collections: ["x"] }, () => {})
    await flush()
    replacement.unsubscribe()
    await flush()
    const handler = vi.fn()
    c.subscribe({ collections: ["x"] }, handler)
    await flush()
    const socket = sockets().at(-1) as FakeSocket
    socket.welcome()
    socket.event("0/1-0", "x")

    expect(c.socketCount).toBe(1)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  test("a since at the end of a millisecond is sent unclamped", async () => {
    const c = makeClient()
    c.subscribe({ since: "0/9-18446744073709551615" }, () => {})
    await flush()

    expect(sockets()[0].url).toContain("since=9-18446744073709551615")
  })

  test("a refused reconnect reports the last delivered stream ID", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100 })
    c.subscribe({ collections: ["a"] }, () => {})
    await flush()
    sockets()[0].welcome()
    sockets()[0].event("0/5-0", "a")
    sockets()[0].serverClose()
    vi.advanceTimersByTime(100)
    sockets()[1].serverClose(4400, "since is in the future")

    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ since: "0/5-0" })
  })

  test("other 4xxx closes still reconnect", async () => {
    vi.useFakeTimers()
    const c = makeClient({ reconnectAfterMs: () => 100 })
    c.subscribe({}, () => {})
    await flush()
    sockets()[0].welcome()
    sockets()[0].serverClose(4008, "slow consumer; reconnect")
    vi.advanceTimersByTime(100)

    expect(sockets()).toHaveLength(2)
    expect(errors).toHaveLength(0)
  })
})

describe("validation", () => {
  test.each([
    [{ collections: [] }, /at least one slug/],
    [{ collections: ["a/b"] }, /not a collection slug/],
    [{ collections: [".."] }, /not a collection slug/],
    [{ events: [] }, /at least one type/],
    [{ since: "yesterday" }, /not a stream ID/],
    [{ events: ["item_sold", "nope"] }, /"nope" is not an event type/],
  ])("rejects %j", (options, error) => {
    const c = makeClient()
    expect(() =>
      c.subscribe(options as StreamV2SubscribeOptions, () => {}),
    ).toThrow(error)
    expect(sockets()).toHaveLength(0)
  })

  test("rejects a cleartext non-local endpoint", () => {
    expect(() => makeClient({ endpoint: "ws://stream.example.com" })).toThrow(
      /wss:\/\//,
    )
  })

  test.each([
    "wss://stream.example.com",
    "wss://evil.opensea.io.example.com",
    "wss://other.opensea.io",
  ])("rejects %s unless explicitly allowed", endpoint => {
    expect(() => makeClient({ endpoint })).toThrow(/allowNonOpenSeaEndpoint/)
  })

  test("ignores an endpoint and opt-out inherited from the prototype", () => {
    const inherited = Object.create({
      endpoint: "wss://attacker.example",
      allowNonOpenSeaEndpoint: true,
    }) as StreamV2ClientConfig
    inherited.apiKey = "key"
    inherited.webSocket = FakeSocket as unknown as StreamV2WebSocketConstructor
    client = new OpenSeaStreamV2Client(inherited)
    client.subscribe({ collections: ["a"] }, () => {})
    return flush().then(() => {
      expect(new URL(sockets()[0].url).host).toBe("stream-api.opensea.io")
    })
  })

  test.each([
    "wss://stream-api-v2.opensea.io/",
    "wss://stream-api.opensea.io",
  ])("accepts %s without warning", endpoint => {
    const logger = vi.fn()
    makeClient({ endpoint, logger })
    expect(logger).not.toHaveBeenCalled()
  })

  test("warns when allowNonOpenSeaEndpoint sends the key elsewhere", () => {
    const logger = vi.fn()
    makeClient({
      endpoint: "wss://stream.example.com",
      allowNonOpenSeaEndpoint: true,
      logger,
    })
    expect(logger).toHaveBeenCalledWith(
      expect.stringContaining("stream.example.com"),
    )

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    makeClient({
      endpoint: "wss://stream.example.com",
      allowNonOpenSeaEndpoint: true,
    })
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  test("requires an API key", () => {
    expect(() => makeClient({ apiKey: "" })).toThrow(/apiKey/)
  })
})
