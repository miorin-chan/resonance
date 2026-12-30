import {
  BYTE_LIMIT, classifyWorkbenchError, id, MAX_FILES, mutation, pdfAssetKind, pdfAssetName, selection, WorkbenchError,
  type WatchEvent,
} from '@miorin/resonance/core'
import { readPdfAsset, type Responder, type Workbench, type WorkbenchSession } from '@miorin/resonance/node'

const encoder = new TextEncoder()

/** One JSON object per line, for as long as the page listens. Fails like any other call if the canvas does not open. */
async function lines(watch: (gone: AbortSignal) => AsyncIterable<WatchEvent>): Promise<Response> {
  const gone = new AbortController()
  const events = watch(gone.signal)[Symbol.asyncIterator]()
  const send = (controller: ReadableStreamDefaultController<Uint8Array>, { done, value }: IteratorResult<WatchEvent>) => {
    if (done) controller.close()
    else controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`))
  }
  const first = await events.next()
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => send(controller, first),
    pull: async (controller) => send(controller, await events.next()),
    cancel: () => gone.abort(),
  })
  return new Response(body, { headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' } })
}

/** For what a page sends, but no canvas would. */
class BadRequest extends Error {}

async function parsed<T>(parse: () => T | Promise<T>): Promise<T> {
  try {
    return await parse()
  } catch (cause) {
    throw new BadRequest('No request of the canvas.', { cause })
  }
}

/** The browser must not take a file for a page of this site, whatever is in it. */
function bytes(content: Uint8Array<ArrayBuffer>): Response {
  return new Response(content, { headers: { 'content-type': 'application/octet-stream', 'x-content-type-options': 'nosniff' } })
}

/** More than any submission needs. The engine looks at each file again, but only once all of the body is in memory. */
const BODY_LIMIT = MAX_FILES * BYTE_LIMIT + 1024 * 1024

/**
 * Serves one canvas below `/api/`. It speaks the web's `Request` and `Response`, so it fits into most servers as it is.
 * The server alone decides which folder it works in. A request must never do that.
 */
export function createHandler(
  workbench: Workbench, responder: Responder, session: WorkbenchSession,
): (request: Request) => Promise<Response> {
  const { cwd } = session

  async function act(request: Request): Promise<Response | void> {
    const { signal } = request
    const [action, ...path] = new URL(request.url).pathname.replace(/^\/api\//, '').split('/')
    if (request.method === 'POST' && !(Number(request.headers.get('content-length') ?? NaN) <= BODY_LIMIT)) {
      throw new WorkbenchError('file-too-large')
    }
    switch (`${request.method} ${action}`) {
      case 'GET watch':
        return lines((gone) => workbench.watch(session, AbortSignal.any([signal, gone])))
      case 'GET material':
        return bytes(await workbench.readMaterial(cwd, await parsed(() => id.parse(path[0])), signal))
      case 'GET pdf-asset': {
        const [kind, name] = await parsed(() => [pdfAssetKind.parse(path[0]), pdfAssetName.parse(path[1])] as const)
        return bytes(await readPdfAsset(kind, name, signal))
      }
      case 'POST mutate':
        return workbench.mutate(cwd, await parsed(async () => mutation.parse(await request.json())), signal)
      case 'POST submit':
        return workbench.submit(cwd, await parsed(async () => {
          const form = await request.formData()
          const files = form.getAll('file').filter((entry) => entry instanceof File)
          return { id: id.parse(form.get('id')), text: String(form.get('text') ?? ''), files }
        }), signal)
      case 'POST replace-material': {
        const [materialId, file] = await parsed(async () => [id.parse(path[0]), (await request.formData()).get('file')] as const)
        if (!(file instanceof File)) break
        return workbench.replaceMaterial(cwd, materialId, file, signal)
      }
      case 'POST summon':
        return workbench.summon(session, await parsed(async () => selection.parse(await request.json())), responder, signal)
      case 'POST stop':
        return workbench.stop(session.id)
    }
    return new Response(null, { status: 404 })
  }

  return async (request) => {
    try {
      return await act(request) ?? new Response(null, { status: 204 })
    } catch (error) {
      // The canvas has a sentence for every code in every language. Whatever else went wrong is for the log.
      const known = classifyWorkbenchError(error)
      if (known) return Response.json(known, { status: 400 })
      if (error instanceof BadRequest) return new Response(null, { status: 400 })
      if (!request.signal.aborted) console.error(error)
      return new Response(null, { status: 500 })
    }
  }
}
