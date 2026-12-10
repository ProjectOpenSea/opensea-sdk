import { createServer } from "node:http"
import { expect, test } from "vitest"
import { OpenSeaStreamClient } from "../../src/stream"

test("a real Node WebSocket handshake sends the API key in X-API-KEY, not the URL", async () => {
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
  const client = new OpenSeaStreamClient({
    apiKey: "secret",
    apiUrl: `ws://127.0.0.1:${port}/socket`,
    onError: () => {},
  })
  try {
    client.connect()
    const request = await upgrade
    expect(request.url).toBe("/socket/websocket?vsn=2.0.0")
    expect(request.headers["x-api-key"]).toBe("secret")
    expect(request.headers["sec-websocket-protocol"]).toBe("phoenix")
  } finally {
    client.disconnect()
    server.close()
  }
})
