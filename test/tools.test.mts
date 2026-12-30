import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, type TestContext } from 'node:test'
import { build } from 'esbuild'
import { buildSummonPrompt } from '../dist/core/context.js'
import type { AnnotationInput } from '../dist/core/contract.js'
import { resolveAnnotation } from '../dist/core/graph.js'
import { locatePdfTextItems, resolveTextQuoteSpan } from '../dist/node/anchor-resolve.js'
import { createDirectoryBlobStore } from '../dist/node/materials.js'
import { PdfWorkerClient } from '../dist/node/pdf-worker-client.js'
import { WORKBENCH_TOOL_NAMES, type WorkbenchImage, type WorkbenchToolName } from '../dist/node/tools.js'
import { Workbench } from '../dist/node/workbench.js'
import { folder } from './folders.mts'

const { signal } = new AbortController()

/** A PDF with a line of text on each page. A page that is `null` is announced, but not in the file. */
function pdf(pages: readonly (string | null)[], outline: readonly string[] = []): Uint8Array<ArrayBuffer> {
  const objects = new Map<number, string>([
    [1, `<< /Type /Catalog /Pages 2 0 R ${outline.length > 0 ? '/Outlines 20 0 R' : ''} >>`],
    [2, `<< /Type /Pages /Kids [${pages.map((_, index) => `${index + 4} 0 R`).join(' ')}] /Count ${pages.length} >>`],
    [3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],
    ...pages.flatMap((text, index): [number, string][] => {
      if (text === null) return []
      const content = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`
      return [
        [index + 4, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${index + 10} 0 R >>`],
        [index + 10, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
      ]
    }),
    ...outline.map((body, index): [number, string] => [index + 20, body]),
  ])
  let file = '%PDF-1.4\n'
  const entries = ['0000000000 65535 f \n']
  for (let number = 1; number <= Math.max(...objects.keys()); number++) {
    const body = objects.get(number)
    entries.push(body === undefined ? '0000000000 65535 f \n' : `${String(file.length).padStart(10, '0')} 00000 n \n`)
    if (body !== undefined) file += `${number} 0 obj\n${body}\nendobj\n`
  }
  const start = file.length
  file += `xref\n0 ${entries.length}\n${entries.join('')}trailer\n<< /Size ${entries.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return Uint8Array.from(file, (char) => char.charCodeAt(0))
}

const outline = [
  '<< /Type /Outlines /First 21 0 R /Last 22 0 R /Count 2 >>',
  '<< /Title (1. Introduction\\r\\n  Details) /Parent 20 0 R /Next 22 0 R /Dest [4 0 R /XYZ 0 792 null] >>',
  '<< /Title () /Parent 20 0 R /Prev 21 0 R /First 23 0 R /Last 23 0 R /Count 1 >>',
  '<< /Title (2. Appendix) /Parent 22 0 R /Dest [5 0 R /XYZ 0 792 null] >>',
]

/** The tools as a model calls them in the third turn of a session, on a canvas with one note and these files. */
async function open(
  t: TestContext, text: string, files: Readonly<Record<string, string | Uint8Array<ArrayBuffer>>>, make = () => new Workbench(),
) {
  const cwd = folder()
  let workbench = make()
  t.after(() => workbench.close())
  await workbench.submit(cwd, {
    id: randomUUID(), text, files: Object.entries(files).map(([name, content]) => new File([content], name)),
  }, signal)
  const images: WorkbenchImage[] = []
  let shown = workbench.activity.watcher('one')
  let callId = ''
  const canvas = {
    images,
    /** Whether the model can see. */
    sees: true,
    close: () => workbench.close(),
    async restart() {
      await workbench.close()
      workbench = make()
      shown = workbench.activity.watcher('one')
    },
    record: () => workbench.store.read(cwd),
    lose: (attachmentId: string) => rmSync(join(workbench.store.attachmentsDir(cwd), attachmentId)),
    add: (annotation: AnnotationInput) => workbench.mutate(cwd, { kind: 'add', annotation }, signal),
    collapse: (materialId: string) => workbench.mutate(cwd, { kind: 'present', materialId, presentation: 'collapsed' }, signal),
    edit: (ref: string, annotation: AnnotationInput) => workbench.store.read(cwd).then((record) => {
      const { id, revision } = resolveAnnotation(record, ref)
      return workbench.mutate(cwd, { kind: 'edit', id, revision, annotation }, signal)
    }),
    call(name: WorkbenchToolName, input: unknown = {}): Promise<any> {
      callId = randomUUID()
      return workbench.tools.find((tool) => tool.name === name)!.execute(input, {
        cwd, signal, callId, sessionId: 'one', turn: 3,
        supportsImages: () => canvas.sees, attachImage: (image) => { images.push(image) }, concludeTurn: () => {},
      })
    },
    /** What people see of the last call. */
    step: () => {
      const event = shown(true)
      return event?.kind === 'session' ? event.activity.steps.find((step) => step.callId === callId) : undefined
    },
    updated: () => {
      const event = shown(true)
      return event?.kind === 'session' ? event.activity.turnUpdatedIds : []
    },
  }
  return canvas
}

test('the PDF worker keeps a document between calls, and ends when it is idle', async () => {
  const file = pdf(['Page one', 'Page two'])
  let loads = 0
  const client = new PdfWorkerClient({ idleMs: 90, timeoutMs: 10_000, maxDocs: 4 })
  const read = (page: number) => client.readPage({
    docKey: 'paper', page, visual: false, loadBytes: async () => { loads++; return file },
  }, signal)
  try {
    for (const [page, text] of [[1, /Page one/], [2, /Page two/]] as const) {
      const result = await read(page)
      assert.ok(result.ok)
      assert.equal(result.pages, 2)
      assert.match(result.text, text)
    }
    assert.deepEqual(await read(3), { ok: false, errorCode: 'pdf-page-out-of-range', pages: 2, message: 'This PDF has 2 pages.' })
    assert.deepEqual([loads, client.spawnCount, client.hasWorker], [1, 1, true])

    for (let i = 0; i < 40 && client.hasWorker; i++) await new Promise((resolve) => setTimeout(resolve, 25))
    assert.equal(client.hasWorker, false)
    assert.equal((await read(1)).ok, true)
    assert.deepEqual([loads, client.spawnCount], [2, 2])
  } finally {
    await client.close()
  }
  assert.equal(client.hasWorker, false)
})

test('a quote is found by its words, its number, and what stands around it', () => {
  const source = '# Intro\n\nAlpha   beta\ngamma.\n\nIntro repeat: Alpha beta delta.\n'
  const first = { start: 9, end: 28, quote: 'Alpha   beta\ngamma.' }
  const second = { start: 44, end: 49, quote: 'Alpha' }
  assert.deepEqual(resolveTextQuoteSpan(source, 'Alpha   beta\ngamma.'), first)
  assert.deepEqual(resolveTextQuoteSpan(source, 'Alpha beta gamma.'), first)
  assert.deepEqual(resolveTextQuoteSpan(source, 'Alpha', { occurrence: 2 }), second)
  assert.deepEqual(resolveTextQuoteSpan(source, 'Alpha', { contextAfter: ' beta delta.' }), second)
  assert.equal(resolveTextQuoteSpan(source, 'Alpha', { occurrence: 3 }), null)
  assert.equal(resolveTextQuoteSpan(source, '   '), null)
  assert.equal(resolveTextQuoteSpan(source, 'Nowhere'), null)
})

test('a quote on a PDF page gets boxes for each of its lines, however the page is turned', () => {
  const item = (str: string, x: number, y: number, width: number, hasEOL = false) =>
    ({ str, transform: [12, 0, 0, 12, x, y], width, height: 12, hasEOL })
  const items = [
    item('We propose', 72, 700, 65), item('algo-', 142, 700, 28, true),
    item('rithm X for', 72, 682, 60), item('proofs.', 138, 682, 38, true),
    item('algo', 72, 620, 24), item('rithm X and multi-', 96, 620, 85), item('head', 181, 620, 24),
  ]
  const upright = { width: 612, height: 792, transform: [1, 0, 0, -1, 0, 792] }
  const boxes = (viewport: typeof upright, quote: string, options?: { readonly occurrence: number }) => {
    const { rects } = locatePdfTextItems(items, viewport, quote, options)!
    for (const { x, y, width, height } of rects) {
      assert.ok(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1 && y + height <= 1)
    }
    return rects
  }
  const [top, below, ...rest] = boxes(upright, 'propose algorithm X')
  assert.equal(rest.length, 0)
  assert.ok(top!.y < below!.y)
  const [again] = boxes(upright, 'algorithm X', { occurrence: 2 })
  assert.ok(again!.y > below!.y)
  assert.equal(boxes(upright, 'multi-head').length, 1)
  const [cropped] = boxes({ width: 500, height: 700, transform: [1, 0, 0, -1, -50, 750] }, 'proofs.')
  assert.ok(cropped!.x > 0.15 && cropped!.x < 0.25)
  assert.equal(boxes({ width: 792, height: 612, transform: [0, 1, 1, 0, 0, 0] }, 'proofs.').length, 1)
  assert.equal(locatePdfTextItems(items, upright, 'nowhere'), null)
})

test('a model marks passages and regions, and cites them', async (t) => {
  const canvas = await open(t, 'Is this so?', {
    'notes.md': '# Hello World! Hello again.', 'figure.png': 'png', 'paper.pdf': pdf(['Resonance Evidence Alpha', 'Second Page Beta']),
  })
  const { call, close, images, record } = canvas
  const mark = (anchor: object | null) => call('add_annotation', { text: '', replyTo: [], anchor })
  const rect = { x: 0.2, y: 0.25, width: 0.5, height: 0.4 }

  const page = await call('read_material', { materialId: 'M3', visual: true })
  assert.match(page.text, /Resonance Evidence Alpha/)
  assert.ok(page.imageSize.width > 0 && page.imageSize.height > 0)
  assert.deepEqual([page.pages, page.imageAttached, images[0]!.name], [2, true, 'paper.pdf · page 1.png'])
  await call('read_material', { materialId: 'M3', page: 2, visual: true })
  assert.match(images[1]!.caption, /paper\.pdf · page 2\.png\..*page=2\./)
  canvas.sees = false
  const unseen = await call('read_material', { materialId: 'M3', visual: true })
  assert.deepEqual([unseen.imageAttached, unseen.imageUnavailable, images.length], [false, 'The active model does not advertise image input.', 2])

  for (const [anchor, code] of [
    [{ kind: 'text', materialId: 'M1', quote: 'Hello World' }, 'A2'],
    [{ kind: 'pdf-text', materialId: 'M3', page: 1, quote: 'Evidence Alpha' }, 'A3'],
    [{ kind: 'region', materialId: 'M3', page: 2, rect }, 'A4'],
    [{ kind: 'region', materialId: 'M2', rect }, 'A5'],
  ] as const) assert.equal((await mark(anchor)).code, code)
  for (const [anchor, error] of [
    [{ kind: 'text', materialId: 'M1', quote: 'Nowhere' }, { code: 'quote-mismatch' }],
    [{ kind: 'text', materialId: 'M1', quote: 'Hello', start: 2 }, /Provide both start and end/],
    [{ kind: 'text', materialId: 'M1', quote: 'Hello', start: 2, end: 9 }, /must match the quote length/],
    [{ kind: 'text', materialId: 'M1', quote: 'Hello', start: 3, end: 8 }, { code: 'quote-mismatch' }],
    [{ kind: 'text', materialId: 'M3', quote: 'Nowhere' }, { code: 'anchor-format-mismatch' }],
    [{ kind: 'pdf-text', materialId: 'M1', page: 1, quote: 'Hello' }, { code: 'anchor-format-mismatch' }],
    [{ kind: 'pdf-text', materialId: 'M3', page: 9, quote: 'Evidence', rects: [rect] }, { code: 'pdf-page-out-of-range' }],
    [{ kind: 'pdf-text', materialId: 'M3', page: 1, quote: 'Nowhere' }, { code: 'quote-mismatch' }],
    [{ kind: 'pdf-text', materialId: 'M3', page: 9, quote: 'Evidence Alpha' }, { code: 'pdf-page-out-of-range', params: { pages: 2 } }],
    [{ kind: 'region', materialId: 'M3', page: 9, rect }, { code: 'pdf-page-out-of-range' }],
    [{ kind: 'region', materialId: 'M3', rect }, { code: 'anchor-format-mismatch' }],
    [{ kind: 'region', materialId: 'M2', page: 2, rect }, { code: 'anchor-format-mismatch' }],
    [null, { code: 'insight-empty' }],
  ] as const) await assert.rejects(mark(anchor), error)
  const twice = { text: 'Twice', replyTo: ['A1', 'a1'] }
  await assert.rejects(call('add_annotation', { ...twice, anchor: null }), { code: 'duplicate-ids' })
  await assert.rejects(call('edit_annotation', { id: 'A2', revision: 1, annotation: twice }), { code: 'duplicate-ids' })

  const answer = await call('add_annotation', { text: 'Yes.', replyTo: ['A1', 'A2', 'A3', 'A4', 'A5'], anchor: null })
  const before = resolveAnnotation(await record(), 'A3').anchor
  await call('edit_annotation', { id: 'A3', revision: 1, annotation: { text: 'Here', anchor: { kind: 'pdf-text', materialId: 'M3', page: 1, quote: 'Evidence Alpha' } } })
  await call('edit_annotation', { id: 'A2', revision: 1, annotation: { text: '', anchor: { kind: 'text', materialId: 'M1', quote: 'World' } } })

  const now = await record()
  const [question, passage, sentence, region, figure, last] = now.annotations
  const [notes, picture] = now.materials
  assert.deepEqual(now.annotations.map(({ author, turn }) => [author, turn]), [['user', undefined], ...Array(5).fill(['model', 3])])
  assert.deepEqual(passage!.anchor, { kind: 'text', materialId: notes!.id, start: 8, end: 13, quote: 'World' })
  assert.ok(sentence!.anchor?.kind === 'pdf-text' && sentence!.anchor.rects.length > 0)
  assert.deepEqual(sentence!.anchor, before)
  assert.deepEqual(figure!.anchor, { kind: 'region', materialId: picture!.id, page: 1, rect })
  assert.deepEqual(last!.replyTo, [question, passage, sentence, region, figure].map((annotation) => annotation!.id))

  const prompt = buildSummonPrompt(now, [answer.code])
  assert.match(prompt, /A3 \[parent of selection\] \(model, PDF highlight on M3/)
  assert.match(prompt, /A4 \[parent of selection\] \(model, region highlight on M3/)
  assert.match(prompt, /A5 \[parent of selection\] \(model, region highlight on M2/)

  await close()
  await assert.rejects(call('read_material', { materialId: 'M3' }), /has closed/)
})

test('a note keeps its passage when a model repeats it, also when the original is gone', async (t) => {
  const { call, lose, record, restart } = await open(t, 'Is this so?', {
    'notes.md': 'Hello, and Hello again.', 'paper.pdf': pdf(['Evidence Alpha', 'Second Page Beta']), 'more.md': 'Hello there.',
  })
  const rect = { x: 0.2, y: 0.25, width: 0.5, height: 0.4 }
  const again = { kind: 'text', materialId: 'M1', quote: 'Hello' }
  const evidence = { kind: 'pdf-text', materialId: 'M2', page: 1, quote: 'Evidence' }
  const region = { kind: 'region', materialId: 'M2', page: 2, rect }
  for (const anchor of [{ ...again, occurrence: 2 }, evidence, region]) await call('add_annotation', { text: 'Here.', replyTo: ['A1'], anchor })
  const { annotations: [question, ...marks], materials } = await record()
  assert.deepEqual(marks[0]!.anchor, { kind: 'text', materialId: materials[0]!.id, start: 11, end: 16, quote: 'Hello' })
  assert.ok(marks[1]!.anchor?.kind === 'pdf-text')
  const { rects } = marks[1]!.anchor
  lose(materials[0]!.attachmentId)
  lose(materials[1]!.attachmentId)
  await restart()

  const revisions = new Map<string, number>()
  const edit = async (id: string, anchor: object) => {
    const { revision } = await call('edit_annotation', { id, revision: revisions.get(id) ?? 1, annotation: { text: 'So it is.', anchor } })
    revisions.set(id, revision)
  }
  const at = async (id: string) => resolveAnnotation(await record(), id)
  for (const [id, ...repeated] of [
    ['A2', again, { ...again, start: 11, end: 16 }], ['A3', evidence, { ...evidence, rects }], ['A4', region],
  ] as const) {
    for (const anchor of repeated) await edit(id, anchor)
    const { anchor, replyTo } = await at(id)
    assert.deepEqual([anchor, replyTo], [marks[Number(id.slice(1)) - 2]!.anchor, [question!.id]])
  }
  // Anything else is another passage, which has to be looked up.
  for (const [id, anchor] of [
    ['A2', { ...again, occurrence: 1 }], ['A2', { ...again, start: 0, end: 5 }], ['A3', { ...evidence, page: 2 }], ['A4', { ...region, page: 1 }],
  ] as const) await assert.rejects(edit(id, anchor), { code: 'material-source-missing' })
  await edit('A2', { ...again, materialId: 'M3' })
  assert.deepEqual((await at('A2')).anchor, { kind: 'text', materialId: materials[2]!.id, start: 0, end: 5, quote: 'Hello' })
})

test('a long original is read in parts', async (t) => {
  const { call, lose, record } = await open(t, 'What is in there?', {
    'long.txt': `${'x'.repeat(8000)}the end`, 'data.bin': `${'\0'.repeat(3072)}the end`,
  })
  const read = (materialId: string, offset: number) => call('read_material', { materialId, offset })
  const [text, rest] = [await read('M1', 0), await read('M1', 8000)]
  assert.deepEqual([text.text.length, text.nextOffset, rest.text, rest.nextOffset], [8000, 8000, 'the end', null])
  const [data, tail] = [await read('M2', 0), await read('M2', 3072)]
  assert.deepEqual([data.encoding, data.bytes, data.nextOffset, tail.nextOffset], ['base64', 3079, 3072, null])
  assert.equal(atob(tail.data), 'the end')
  lose((await record()).materials[0]!.attachmentId)
  assert.equal((await read('M1', 0)).missing, true)
})

test('a model finds its way through the originals, also when some cannot be read', async (t) => {
  const canvas = await open(t, 'Where is Lemma 4?', {
    'figure.png': 'png',
    'summary.md': '# Overview\nSee Lemma 4 for the bound.\nSecond Lemma 4 here.\n',
    'paper.pdf': pdf(['Introduction to Lemma 4', 'Proof of Lemma 4'], outline),
    'lost.pdf': pdf(['Lemma 4 again']),
    'broken.pdf': '%PDF-1.4 broken',
    'half.pdf': pdf(['Page target and target', null]),
  })
  const { call, lose, record, step } = canvas
  const { materials } = await record()
  const [figure, , paper, lost, broken] = materials
  lose(lost!.attachmentId)

  const plain = await call('list_materials')
  assert.deepEqual(plain.items.map(({ code, name }: any) => [code, name]), materials.map(({ code, name }) => [code, name]))
  assert.deepEqual(Object.keys(plain.items[2]).sort(), ['articleAnnotationId', 'bytes', 'code', 'format', 'id', 'mediaType', 'name', 'presentation'])
  assert.deepEqual(step()!.detail, { kind: 'list-materials', count: 6 })
  const { items } = await call('list_materials', { outline: true })
  const entries = [{ title: '1. Introduction Details', depth: 0, page: 1 }, { title: '2. Appendix', depth: 0, page: 2 }]
  assert.deepEqual([items[2].pages, items[2].outline, items[3].missing], [2, entries, true])
  assert.ok(items[4].outlineUnavailable.length > 0)
  assert.equal('outline' in await call('read_material', { materialId: 'M3' }), false)
  assert.deepEqual((await call('read_material', { materialId: 'M3', page: 2, outline: true })).outline, entries)
  assert.equal((await call('read_material', { materialId: 'M4' })).missing, true)
  assert.deepEqual([step()!.status, step()!.page], ['done', 1])
  await call('read_material', { materialId: 'M2' })
  assert.deepEqual([step()!.detail, step()!.page], [{ kind: 'read-material', materialCode: 'M2' }, undefined])

  const everywhere = await call('search_materials', { query: ' lemma 4 ' })
  assert.deepEqual([everywhere.query, step()!.materialId], ['lemma 4', materials[1]!.id])
  assert.deepEqual(everywhere.matches.map(({ code, line, offset, page }: any) => ({ code, line, offset, page })), [
    { code: 'M2', line: 2, offset: 15, page: undefined }, { code: 'M2', line: 3, offset: 45, page: undefined },
    { code: 'M3', line: undefined, offset: undefined, page: 1 }, { code: 'M3', line: undefined, offset: undefined, page: 2 },
  ])
  assert.deepEqual(everywhere.skipped.map(({ code, reason }: any) => [code, reason]), [
    ['M4', 'missing-source'], ['M5', 'unreadable-source'], ['M6', 'unreadable-source'],
  ])
  // It stops at the limit, before the originals that cannot be read, and before the page that is not there.
  const some = await call('search_materials', { query: 'lemma 4', limit: 2 })
  assert.deepEqual([some.matches.length, some.truncated, 'skipped' in some, everywhere.truncated], [2, true, false, false])
  const one = await call('search_materials', { query: 'lemma 4', materialId: 'M2', limit: 1 })
  assert.deepEqual([one.matches.length, one.truncated], [1, true])
  const early = await call('search_materials', { query: 'target', materialId: 'M6', limit: 1 })
  assert.deepEqual([early.matches.map(({ page }: any) => page), early.truncated], [[1], true])
  assert.equal((await call('search_materials', { query: 'proof', materialId: 'm3' })).matches[0].page, 2)
  const { callId: _, ...shown } = step()!
  assert.deepEqual(shown, {
    tool: 'search_materials', status: 'done', materialId: paper!.id, page: 2,
    detail: { kind: 'search-materials', query: 'proof', materialCode: 'M3', matchCount: 1 },
  })
  assert.deepEqual((await call('search_materials', { query: 'x', materialId: 'M1' })).skipped, [
    { materialId: figure!.id, code: 'M1', reason: 'unsearchable-format' },
  ])
  await assert.rejects(call('search_materials', { query: 'lemma', materialId: broken!.code }))
  assert.ok(step()!.errorMessage)
  const rect = { x: 0, y: 0, width: 1, height: 1 }
  for (const anchor of [{ kind: 'region', rect }, { kind: 'pdf-text', quote: 'Lemma', rects: [rect] }]) {
    await assert.rejects(call('add_annotation', { text: '', replyTo: [], anchor: { ...anchor, materialId: 'M5', page: 1 } }), /PDF/)
  }

  for (const [name, input, error] of [
    ['search_materials', { query: '   ' }, /Query must not be blank/],
    ['search_materials', { query: 'lemma', limit: 0 }, /limit/],
    ['search_materials', { query: 'lemma', limit: 51 }, /limit/],
    ['list_annotations', { query: '   ' }, /Query must not be blank/],
  ] as const) {
    await assert.rejects(call(name, input), error)
    assert.equal(step(), undefined)
  }
  for (const [name, input, code, params] of [
    ['search_materials', { query: 'lemma', materialId: 'M99' }, 'material-not-found', undefined],
    ['read_material', { materialId: 'M99' }, 'material-not-found', undefined],
    ['read_material', { materialId: 'M3', page: 9 }, 'pdf-page-out-of-range', { pages: 2 }],
    ['list_annotations', { materialId: 'M99' }, 'material-not-found', undefined],
    ['list_annotations', { ids: ['A99'] }, 'annotation-not-found', undefined],
  ] as const) {
    await assert.rejects(call(name, input), { code })
    const { status, errorCode, errorParams } = step()!
    assert.deepEqual([status, errorCode, errorParams], ['error', code, params])
  }
})

test('a model hears how large a picture is if the store knows it, and that an outline goes on', async (t) => {
  const blobs = createDirectoryBlobStore(folder())
  const image = { mediaType: 'image/png', width: 640, height: 420 } as const
  const chapters = Array.from({ length: 201 }, (_, index) => `<< /Title (Chapter ${index + 1}) /Parent 20 0 R ${index < 200 ? `/Next ${index + 22} 0 R` : ''} >>`)
  const { call } = await open(t, '', {
    'figure.png': Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    'book.pdf': pdf(['Contents'], ['<< /Type /Outlines /First 21 0 R /Last 221 0 R /Count 201 >>', ...chapters]),
  }, () => new Workbench({ blobs: { ...blobs, save: async (file, signal) => ({ ...await blobs.save(file, signal), ...(file.name === 'figure.png' && { image }) }) } }))
  assert.deepEqual((await call('read_material', { materialId: 'M1' })).imageSize, { width: 640, height: 420 })
  for (const { outline, outlineTruncated } of [
    await call('read_material', { materialId: 'M2', outline: true }), (await call('list_materials', { outline: true })).items[1],
  ]) assert.deepEqual([outline.length, outlineTruncated], [200, true])
})

test('a search says that there is more only if there is', async (t) => {
  const { call } = await open(t, '', { 'one.md': 'A lemma', 'two.md': 'The same lemma', 'three.md': 'Its proof' })
  const truncated = async (query: string) => (await call('search_materials', { query, limit: 1 })).truncated
  assert.deepEqual([await truncated('lemma'), await truncated('proof')], [true, false])
})

test('a model lists the notes it asks for', async (t) => {
  const { add, call, record, step, updated } = await open(t, 'First', { 'summary.md': '# Overview\nSee Lemma 4.', 'other.md': 'Nothing' })
  const [summary] = (await record()).materials
  await add({ text: 'On the bound', replyTo: [], anchor: { kind: 'text', materialId: summary!.id, start: 15, end: 22, quote: 'Lemma 4' } })
  const flagged = await call('add_annotation', { text: 'Remove me', replyTo: ['A1'], anchor: null })
  for (const [index, pending] of [true, false, true].entries()) {
    const { pendingDeletion, revision } = await call('mark_annotation_for_deletion', { id: 'A3', revision: flagged.revision + index, pending })
    assert.deepEqual([pendingDeletion, revision], [pending, flagged.revision + index + 1])
  }
  assert.deepEqual(updated(), [flagged.id])

  const codes = async (input: object) => (await call('list_annotations', input)).items.map(({ code }: any) => code)
  assert.deepEqual(await codes({}), ['A1', 'A2', 'A3'])
  assert.deepEqual(await codes({ ids: ['a3', 'A1'] }), ['A3', 'A1'])
  assert.deepEqual(await codes({ materialId: 'M1' }), ['A2'])
  assert.deepEqual(await codes({ author: 'model' }), ['A3'])
  assert.deepEqual(await codes({ pendingDeletion: false }), ['A1', 'A2'])
  assert.deepEqual(await codes({ ids: [], author: 'user', query: 'bound' }), ['A2'])
  assert.deepEqual(step()!.annotationIds, [(await record()).annotations[1]!.id])
  assert.deepEqual(step()!.detail, { kind: 'list-annotations', query: 'bound', count: 1 })
  const page = await call('list_annotations', { limit: 2 })
  assert.deepEqual([page.items.length, page.nextOffset], [2, 2])
  assert.deepEqual(await codes({ offset: 2 }), ['A3'])
})

test('an edit by a model adds a version, and keeps what it does not name', async (t) => {
  const { add, call, edit, record, updated } = await open(t, 'First', { 'energy.md': '# Energy\n\nConsider $E = mc^2$ at rest.\n' })
  const { annotations: [first], materials: [energy] } = await record()
  const anchor = { kind: 'text', materialId: energy!.id, start: 19, end: 29, quote: '$E = mc^2$' } as const
  await add({ text: 'A note', replyTo: [first!.id], anchor })

  const { revision, version, totalVersions } = await call('edit_annotation', { id: 'A2', revision: 1, annotation: { text: 'Typeset' } })
  assert.deepEqual([revision, version, totalVersions, updated().length], [2, 2, 2, 1])
  const [short] = (await call('list_annotations', { ids: ['A2'] })).items
  assert.deepEqual([short.activeVersion, short.totalVersions, 'versions' in short], [2, 2, false])
  assert.deepEqual([short.text, short.replyTo, short.anchor], ['Typeset', [first!.id], anchor])

  await assert.rejects(call('edit_annotation', { id: 'A2', revision: 1, annotation: { text: 'Late' } }), { code: 'annotation-conflict' })
  assert.equal((await call('edit_annotation', { id: 'A2', revision: 2, annotation: { text: 'Free', anchor: null } })).version, 3)
  await edit('A2', { text: 'By hand', replyTo: [], anchor: null })
  const [full] = (await call('list_annotations', { ids: ['A2'], includeHistory: true })).items
  assert.deepEqual(full.versions.map(({ author, text }: any) => [author, text]), [
    ['user', 'A note'], ['model', 'Typeset'], ['model', 'Free'], ['user', 'By hand'],
  ])
})

test('a model hears what is wrong with a note before it looks for a better quote', async (t) => {
  const { call, collapse, record } = await open(t, 'Why?', { 'notes.md': '# Hello World' })
  await collapse((await record()).materials[0]!.id)
  const card = { id: 'A2', revision: 1 }
  const [replyTo, wrong] = [['A1', 'a1'], { message: 'replyTo targets must be distinct.' }]
  await assert.rejects(call('add_annotation', { text: 'Twice', replyTo, anchor: null }), wrong)
  await assert.rejects(call('edit_annotation', { ...card, annotation: { text: 'Twice', replyTo } }), wrong)
  const elsewhere = { kind: 'text', materialId: 'M1', quote: 'not in the original' }
  await assert.rejects(call('edit_annotation', { ...card, annotation: { text: 'In short', anchor: elsewhere } }), { code: 'article-anchor-fixed' })
  await assert.rejects(call('edit_annotation', { ...card, annotation: { text: ' ', anchor: null } }), { code: 'insight-empty' })
})

test('a server that was bundled into one CommonJS file reads PDFs with the worker that its host names', async (t) => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../dist/node/index.js', import.meta.url))],
    bundle: true, format: 'cjs', platform: 'node', packages: 'external', write: false, logLevel: 'error',
  })
  const module = { exports: {} as typeof import('../dist/node/index.js') }
  new Function('module', 'exports', 'require', outputFiles[0]!.text)(module, module.exports, createRequire(import.meta.url))
  const pdfWorkerUrl = new URL('../dist/node/pdf-worker.js', import.meta.url)
  const { call } = await open(t, '', { 'paper.pdf': pdf(['Page one']) }, () => new module.exports.Workbench({ pdfWorkerUrl }))
  assert.match((await call('read_material', { materialId: 'M1' })).text, /Page one/)
})

test('every tool says what it takes', () => {
  const { tools } = new Workbench()
  assert.deepEqual(tools.map(({ name }) => name), [...WORKBENCH_TOOL_NAMES])
  for (const { description, parametersJsonSchema } of tools) {
    assert.ok(description.length > 0)
    assert.equal(parametersJsonSchema['type'], 'object')
    assert.equal('$schema' in parametersJsonSchema, false)
  }
})
