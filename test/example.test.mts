import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { join } from 'node:path'
import test from 'node:test'
import { BYTE_LIMIT, MAX_FILES, type WatchEvent } from '../dist/core/index.js'
import { Workbench } from '../dist/node/index.js'
import { httpApi } from '../examples/standalone/api.ts'
import { createHandler } from '../examples/standalone/handler.mts'
import { answer } from '../examples/standalone/node-http.mts'
import { folder } from './folders.mts'

const responder = { images: false, async respond() {} }

/** A way from a page to a handler, on which a request gets its length, and a page that leaves cuts off what it still gets. */
const connect = (handle: (request: Request) => Promise<Response>) => async (url: string, init: RequestInit = {}) => {
  const request = new Request(url, init)
  const body = request.method === 'POST' ? await request.arrayBuffer() : null
  const headers = new Headers(request.headers)
  if (body) headers.set('content-length', headers.get('content-length') ?? String(body.byteLength))
  const response = await handle(new Request(url, { method: request.method, headers, body }))
  return new Response(response.body?.pipeThrough(new TransformStream(), init.signal ? { signal: init.signal } : {}), response)
}

test('the page and the server of the example understand each other', async (t) => {
  const workbench = new Workbench()
  t.after(() => workbench.close())
  const { mock: watch } = t.mock.method(workbench, 'watch')
  t.mock.method(globalThis, 'fetch', connect(createHandler(workbench, responder, { id: 'one', cwd: folder() })))
  const api = httpApi('http://localhost/api')
  const page = new AbortController()
  const events = api.watch(page.signal)[Symbol.asyncIterator]() as AsyncIterator<WatchEvent, void>
  const next = async () => {
    const event = await events.next()
    assert.ok(!event.done && event.value.kind === 'snapshot')
    return event.value.snapshot
  }
  assert.deepEqual((await next()).materials, [])
  assert.ok(api.input.kind === 'canvas')
  await api.input.submit({ id: randomUUID(), text: 'Why?', files: [new File(['# Notes'], 'notes.md')] })
  const { annotations: [question], materials: [notes] } = await next()
  assert.deepEqual([question!.text, notes!.name], ['Why?', 'notes.md'])
  assert.equal(new TextDecoder().decode(await api.readMaterial(notes!.id, page.signal)), '# Notes')
  await api.replaceMaterial(notes!.id, new File(['Other notes'], 'other.txt'))
  assert.equal((await next()).materials[0]!.name, 'other.txt')
  assert.ok((await api.readPdfAsset('worker', 'pdf.worker.min.mjs', page.signal)).byteLength > 0)
  await api.summon([question!.id])
  await api.stop()
  await assert.rejects(api.mutate({
    kind: 'edit', id: question!.id, revision: 9, annotation: { text: 'Late', replyTo: [], anchor: null },
  }), { code: 'annotation-conflict' })

  page.abort()
  await assert.rejects(async () => { for (let left = 20; left > 0; left--) await events.next() }, { name: 'AbortError' })
  assert.equal(watch.calls[0]!.arguments[1].aborted, true, 'the server stops with the page')
})

test('the example tells what a page gets wrong from what goes wrong on the server', async (t) => {
  const workbench = new Workbench()
  t.after(() => workbench.close())
  const { mock: log } = t.mock.method(console, 'error', () => {})
  const cwd = folder()
  const send = connect(createHandler(workbench, responder, { id: 'one', cwd }))
  const answer = async (path: string, body?: BodyInit, headers: HeadersInit = {}) => (
    (await send(`http://localhost/api/${path}`, body === undefined ? {} : { method: 'POST', body, headers })).status
  )
  const requests: readonly (readonly [path: string, body?: BodyInit, headers?: HeadersInit])[] = [
    ['mutate', '{'], ['mutate', '{"kind":"fly"}'], ['summon', '{}'], ['submit', 'no form'], ['submit', new FormData()],
    ['replace-material/elsewhere', new FormData()], ['material/elsewhere'], ['pdf-asset/worker/..%2fsecret'], ['pdf-asset/secrets/a'],
    ['submit', 'x', { 'content-length': String(MAX_FILES * BYTE_LIMIT * 2) }],
  ]
  for (const [path, body, headers] of requests) assert.equal(await answer(path, body, headers), 400, path)
  assert.deepEqual([await answer('nothing'), log.callCount()], [404, 0])

  mkdirSync(join(cwd, '.resonance'))
  writeFileSync(join(cwd, '.resonance', 'workbench.json'), '{')
  assert.deepEqual([await answer('watch'), await answer('mutate', '{"kind":"backupToWorkspace"}'), log.callCount()], [500, 500, 2])
})

test('a page can send all of a request that is refused at once', async () => {
  let left = 40
  const incoming = Object.assign(new IncomingMessage(new Socket()), {
    method: 'POST', url: '/api/submit', headers: { host: 'localhost' },
    _read(this: IncomingMessage) { this.push(left-- > 0 ? Buffer.alloc(64 * 1024) : null) },
  })
  const sent = once(incoming, 'end')
  await answer(async () => new Response(null, { status: 403 }), incoming, new ServerResponse(incoming))
  await sent
})

test('a page that leaves before its answer is ready does not end the server', async () => {
  const incoming = Object.assign(new IncomingMessage(new Socket()), { method: 'GET', url: '/api/material/one', headers: { host: 'localhost' } })
  const outgoing = new ServerResponse(incoming)
  const listens = new Promise<void>((ends) => {
    void answer(async () => {
      outgoing.destroy()
      return new Response(new ReadableStream({ cancel: () => ends() }))
    }, incoming, outgoing)
  })
  await listens
})
