import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'

/** Lets Node's own server answer with a handler that speaks the web's `Request` and `Response`. */
export async function answer(
  handle: (request: Request) => Promise<Response>, incoming: IncomingMessage, outgoing: ServerResponse,
): Promise<void> {
  const gone = new AbortController()
  outgoing.on('close', () => gone.abort())
  let request: Request
  try {
    request = new Request(`http://${incoming.headers.host}${incoming.url}`, {
      method: incoming.method,
      headers: incoming.headers as Record<string, string>,
      signal: gone.signal,
      ...(incoming.method === 'POST' ? { body: Readable.toWeb(incoming) as RequestInit['body'], duplex: 'half' } : {}),
    })
  } catch {
    outgoing.writeHead(400).end()
    return
  }
  const response = await handle(request)
  // A browser reads the answer once it has sent everything, so whatever the handler has left of the body goes the same way.
  if (request.body && !request.bodyUsed) void request.body.pipeTo(new WritableStream()).catch(() => undefined)
  outgoing.writeHead(response.status, Object.fromEntries(response.headers))
  if (!response.body) {
    outgoing.end()
    return
  }
  const body = Readable.fromWeb(response.body as ReadableStream)
  // This fails when the page leaves, also if it has left before. Then the body ends too, and with it what it listens to.
  await pipeline(body, outgoing).catch(() => body.destroy())
}
