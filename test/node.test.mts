import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { addAnnotation, addMaterial, emptyRecord } from '../dist/core/graph.js'
import type { ReadonlyWorkbenchRecord, WorkbenchRecord } from '../dist/core/schema.js'
import { createDirectoryBlobStore, describeOriginal, readOriginal } from '../dist/node/materials.js'
import { readPdfAsset } from '../dist/node/pdf-assets.js'
import { defaultWorkbenchFileIO, WorkbenchStore, type WorkbenchFileIO } from '../dist/node/store.js'
import { folder } from './folders.mts'

const { signal } = new AbortController()

const write = (text: string) => (record: WorkbenchRecord) => {
  addAnnotation(record, { text, replyTo: [], anchor: null }, 'user')
}
const texts = ({ annotations }: ReadonlyWorkbenchRecord) => annotations.map(({ text }) => text)

test('the store keeps one file per folder, and reads it again only when another program wrote it', async () => {
  const cwd = folder()
  let reads = 0
  const io: WorkbenchFileIO = {
    ...defaultWorkbenchFileIO,
    read: (path, readSignal) => { reads++; return defaultWorkbenchFileIO.read(path, readSignal) },
  }
  const store = new WorkbenchStore('.canvas', io)
  assert.deepEqual(await store.read(cwd), emptyRecord())
  assert.deepEqual(readdirSync(cwd), [])

  await Promise.all([store.update(cwd, signal, write('One')), store.update(join(cwd, 'sub', '..'), signal, write('Two'))])
  const path = join(cwd, '.canvas', 'workbench.json')
  assert.deepEqual(readdirSync(dirname(path)), ['workbench.json'])
  const record = await store.read(cwd)
  assert.deepEqual(texts(record), ['One', 'Two'])
  assert.equal(reads, 0)
  // @ts-expect-error Everyone who reads gets the same record, so no one may sort it for a view of their own.
  assert.equal(typeof record.annotations.sort, 'function')

  const other = new WorkbenchStore('.canvas')
  await other.update(cwd, signal, write('Three'))
  assert.deepEqual(texts(await store.read(cwd)), ['One', 'Two', 'Three'])
  await store.read(cwd)
  assert.equal(reads, 1)

  // Two hosts can each have a canvas in the same workspace.
  const own = new WorkbenchStore(join('.host', 'canvas'))
  await own.update(cwd, signal, write('Own'))
  assert.ok(existsSync(join(cwd, '.host', 'canvas', 'workbench.json')))
  assert.deepEqual([texts(await own.read(cwd)).length, texts(await store.read(cwd)).length], [1, 3])

  for (const broken of ['{not json', JSON.stringify({ version: 99, record: emptyRecord() }), JSON.stringify({ version: 1 })]) {
    writeFileSync(path, broken)
    await assert.rejects(store.read(cwd))
    await assert.rejects(store.update(cwd, signal, write('Over it')))
    assert.equal(readFileSync(path, 'utf8'), broken)
  }
  await Promise.all([store.close(), other.close(), own.close()])
  await assert.rejects(store.update(cwd, signal, write('Closed')))
})

test('a change that fails leaves the canvas as it was, and the next one works', async (t) => {
  const cwd = folder()
  let full = false
  const store = new WorkbenchStore('.canvas', {
    ...defaultWorkbenchFileIO,
    async write(path, record) {
      if (full) throw new Error('The disk is full.')
      await defaultWorkbenchFileIO.write(path, record)
    },
  })
  t.after(() => store.close())
  await store.update(cwd, signal, write('One'))
  full = true
  await assert.rejects(store.update(cwd, signal, write('Two')), /disk is full/)
  full = false
  await assert.rejects(store.update(cwd, signal, (record) => {
    write('Three')(record)
    throw new Error('Not like this.')
  }), /Not like this/)
  assert.deepEqual(texts(await store.read(cwd)), ['One'])
  await store.update(cwd, signal, write('Four'))
  assert.deepEqual(texts(await store.read(cwd)), ['One', 'Four'])

  // A change of someone who has gone away meanwhile is not begun, or not written.
  const gone = new AbortController()
  const first = store.serial(cwd, signal, async () => { gone.abort() })
  await assert.rejects(store.serial(cwd, gone.signal, () => assert.fail('begun')), { name: 'AbortError' })
  await first
  const leaving = new AbortController()
  await assert.rejects(store.update(cwd, leaving.signal, (record) => { write('Five')(record); leaving.abort() }), { name: 'AbortError' })
  assert.deepEqual(texts(await store.read(cwd)), ['One', 'Four'])

  // What could not take its place is taken away.
  mkdirSync(join(cwd, 'folder', 'in the way'), { recursive: true })
  await assert.rejects(defaultWorkbenchFileIO.write(join(cwd, 'folder'), emptyRecord()))
  assert.deepEqual(readdirSync(cwd).sort(), ['.canvas', 'folder'])
})

test('an original is read from its own folder only', async () => {
  const cwd = folder()
  const dir = join(cwd, 'originals')
  writeFileSync(join(cwd, 'secret'), 'secret')
  for (const attachmentId of ['../secret', '..', '.', 'a/../../secret', join(cwd, 'secret')]) {
    const outside = addMaterial(emptyRecord(), describeOriginal({ attachmentId, name: 'secret.txt', bytes: 6 }))
    for (const blobs of [undefined, createDirectoryBlobStore(dir)]) {
      await assert.rejects(readOriginal(dir, blobs, outside, signal), { code: 'material-source-missing' })
    }
  }
})

test('PDF.js comes from the package, and nothing else does', async () => {
  const display = new TextDecoder().decode(await readPdfAsset('display', 'pdf.mjs', signal))
  assert.equal(/globalThis\.(?:pdfjsLib|_pdfjsTestingUtils)\s*=/.test(display), false)
  assert.equal(/Iterator\.prototype\.join\s*=/.test(display), false)
  assert.match(display, /const isNodeJS = false;/)
  assert.ok((await readPdfAsset('worker', 'pdf.worker.min.mjs', signal)).byteLength > 100_000)
  assert.ok((await readPdfAsset('cmaps', '78-EUC-H.bcmap', signal)).byteLength > 0)
  for (const [kind, name] of [
    ['cmaps', '../package.json'], ['display', 'pdf.min.mjs'], ['worker', 'pdf.mjs'], ['standard_fonts', 'evil.js'],
  ] as const) await assert.rejects(readPdfAsset(kind, name, signal), /Unsupported PDF/)
})
