import { afterEach, beforeAll, describe, expect, test, vi } from "vitest"
import {
  EventType,
  OpenSeaStreamClient,
  type StreamClientConfig,
  StreamConnectionError,
  type StreamEvent,
} from "../../src/stream"
import { parseStreamId } from "../../src/stream/connection"

/**
 * Live tests against `wss://stream-api.opensea.io/subscribe`.
 *
 * Unit tests run against a fake socket, so this is the only place the real
 * handshake, the os.v2.jsonl framing, the keepalive and `since` replay are
 * verified.
 *
 * Each test uses its own client so one test's unsubscribe cannot race the
 * next test's subscribe.
 *
 * Requires OPENSEA_API_KEY. Skipped without one.
 */

const API_KEY = process.env.OPENSEA_API_KEY

/** Event types with enough volume that one arrives within seconds. */
const HIGH_VOLUME_EVENTS = [
  EventType.ITEM_LISTED,
  EventType.ITEM_SOLD,
  EventType.ITEM_RECEIVED_BID,
  EventType.ITEM_CANCELLED,
  EventType.ITEM_TRANSFERRED,
  EventType.ORDER_INVALIDATE,
]

const clients: OpenSeaStreamClient[] = []

const makeClient = (overrides: Partial<StreamClientConfig> = {}) => {
  const client = new OpenSeaStreamClient({
    apiKey: API_KEY as string,
    ...overrides,
  })
  clients.push(client)
  return client
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** Resolve with the first event to arrive, or reject after `timeoutMs`. */
const waitForEvent = (
  client: OpenSeaStreamClient,
  since?: string,
  timeoutMs = 20_000,
): Promise<StreamEvent> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      subscription.unsubscribe()
      reject(new Error(`No event received within ${timeoutMs}ms`))
    }, timeoutMs)
    const subscription = client.subscribe(
      { events: HIGH_VOLUME_EVENTS, ...(since ? { since } : {}) },
      event => {
        clearTimeout(timer)
        subscription.unsubscribe()
        resolve(event)
      },
    )
  })

describe.skipIf(!API_KEY)("Stream API (live)", () => {
  /**
   * Fail loudly when the socket cannot be reached at all.
   *
   * Several assertions below are satisfied by an absence of events, so a
   * blocked network would let them pass while proving nothing. The most
   * common local cause is an HTTP(S)_PROXY that only tunnels registry
   * traffic, which npm and pnpm wrappers set.
   */
  beforeAll(async () => {
    const probe = new OpenSeaStreamClient({ apiKey: API_KEY as string })
    try {
      await waitForEvent(probe)
    } catch {
      const proxy =
        process.env.HTTPS_PROXY ?? process.env.HTTP_PROXY ?? "(none set)"
      throw new Error(
        "Could not reach wss://stream-api.opensea.io/subscribe, so the live " +
          "stream tests cannot verify anything. Check network access and " +
          `HTTP(S)_PROXY, currently ${proxy}. If the proxy only allows the ` +
          "npm registry, run vitest directly instead of through pnpm.",
      )
    } finally {
      probe.disconnect()
    }
  }, 25_000)

  afterEach(() => {
    for (const client of clients.splice(0)) {
      client.disconnect()
    }
  })

  test("connects, subscribes, and receives a well-formed event", async () => {
    const event = await waitForEvent(makeClient())

    expect(HIGH_VOLUME_EVENTS).toContain(event.type)
    expect(parseStreamId(event.seq)).not.toBeNull()
    expect(event.message.event_type).toBe(event.type)
    expect(typeof event.message.sent_at).toBe("string")
    expect(event.message.payload).toBeTypeOf("object")
    expect(event.message.payload).not.toBeNull()
  })

  test("keeps receiving events past one keepalive interval", async () => {
    // The client sends a keepalive every 30s and the server closes a client
    // that sends nothing for two minutes, so 40s spans one keepalive.
    let received = 0
    makeClient().subscribe({ events: HIGH_VOLUME_EVENTS }, () => {
      received += 1
    })

    await vi.waitFor(() => expect(received).toBeGreaterThan(0), {
      timeout: 20_000,
      interval: 200,
    })

    await wait(35_000)
    const afterKeepalive = received
    await vi.waitFor(() => expect(received).toBeGreaterThan(afterKeepalive), {
      timeout: 20_000,
      interval: 200,
    })
  }, 90_000)

  test("stops delivering after unsubscribe", async () => {
    let received = 0
    const subscription = makeClient().subscribe(
      { events: HIGH_VOLUME_EVENTS },
      () => {
        received += 1
      },
    )

    await vi.waitFor(() => expect(received).toBeGreaterThan(0), {
      timeout: 20_000,
      interval: 200,
    })

    subscription.unsubscribe()
    const afterUnsubscribe = received

    await wait(4_000)
    expect(received).toBe(afterUnsubscribe)
  }, 30_000)

  test("delivers only the subscribed collection's events", async () => {
    const slug = "boredapeyachtclub"
    const slugs: (string | undefined)[] = []
    makeClient().subscribe(
      { collections: [slug], events: HIGH_VOLUME_EVENTS },
      event => {
        const payload = event.message.payload as {
          collection?: { slug?: string }
        }
        slugs.push(payload.collection?.slug)
      },
    )

    // A quiet collection is a valid outcome; what must never happen is an
    // event for a different collection arriving on this subscription.
    await wait(8_000)
    for (const received of slugs) {
      expect(received).toBe(slug)
    }
  }, 30_000)

  test("replays the events after a `since` stream ID", async () => {
    // A live subscription records which events follow `first`. A second
    // client subscribing with `since: first` must replay the very next one
    // it saw, not merely some later live event.
    const seen: string[] = []
    makeClient().subscribe({ events: HIGH_VOLUME_EVENTS }, event => {
      seen.push(event.seq)
    })
    await vi.waitFor(() => expect(seen.length).toBeGreaterThanOrEqual(2), {
      timeout: 20_000,
      interval: 200,
    })
    const [first, next] = seen

    const replayed = await waitForEvent(makeClient(), first)
    expect(replayed.seq).toBe(next)
  }, 50_000)

  test("delivers no events for an invalid API key and reports a connection error", async () => {
    const errors: unknown[] = []
    let received = 0
    makeClient({
      apiKey: "definitely-not-a-valid-api-key",
      maxFailedConnects: 2,
      reconnectAfterMs: () => 500,
      onError: error => errors.push(error),
    }).subscribe({ events: HIGH_VOLUME_EVENTS }, () => {
      received += 1
    })

    await wait(8_000)

    // The `beforeAll` probe proves the endpoint is reachable, so zero events
    // here is a real rejection rather than a dead network.
    expect(received).toBe(0)
    expect(errors.some(error => error instanceof StreamConnectionError)).toBe(
      true,
    )
  }, 30_000)
})
