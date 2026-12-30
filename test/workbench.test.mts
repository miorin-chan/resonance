import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  applyWatchEvent, BYTE_LIMIT, MAX_FILES, MAX_TEXT, watchEvent,
  type Mutation, type WatchEvent, type WorkbenchSnapshot,
} from '../dist/core/index.js'
import { resolveAnnotation } from '../dist/core/graph.js'
import {
  createDirectoryBlobStore, defaultWorkbenchFileIO, Workbench,
  type BlobRef, type OriginalSource, type Responder, type ResponseRequest, type WorkbenchOptions,
} from '../dist/node/index.js'
import { folder } from './folders.mts'

const { signal } = new AbortController()
const MIB = 1024 * 1024
const note = (text: string, replyTo: readonly string[] = []) => ({ text, replyTo, anchor: null })
const bytes = (text: string) => new TextEncoder().encode(text)
const file = (name: string, content: string | Uint8Array<ArrayBuffer>) => new File([content], name)

/** A canvas in a folder of its own, and one person who works on it. */
function open(t: TestContext, options?: WorkbenchOptions) {
  const cwd = folder()
  const workbench = new Workbench(options)
  t.after(() => workbench.close())
  return {
    cwd,
    workbench,
    originals: workbench.store.attachmentsDir(cwd),
    record: () => workbench.store.read(cwd),
    async send(text: string, ...files: readonly (OriginalSource | BlobRef)[]) {
      await workbench.submit(cwd, { id: randomUUID(), text, files }, signal)
      return workbench.store.read(cwd)
    },
    mutate: (operation: Mutation) => workbench.mutate(cwd, operation, signal),
    read: (materialId: string) => workbench.readMaterial(cwd, materialId, signal),
  }
}

/** Reads what a page would, and holds what it would show. */
function watcher(t: TestContext, workbench: Workbench, session: { readonly id: string; readonly cwd: string }) {
  const stop = new AbortController()
  t.after(() => stop.abort())
  const events = workbench.watch(session, stop.signal)[Symbol.asyncIterator]()
  let shown: WorkbenchSnapshot | null = null
  return {
    next: async (): Promise<{ readonly event: WatchEvent; readonly shown: WorkbenchSnapshot }> => {
      const { value } = await Promise.race([events.next(), sleep(5_000, undefined, { ref: false }).then(() => assert.fail('Nothing came.'))])
      const event = watchEvent.parse(JSON.parse(JSON.stringify(value)))
      shown = applyWatchEvent(shown, event)
      return { event, shown: shown! }
    },
    async until(expected: (shown: WorkbenchSnapshot) => boolean) {
      for (let i = 0; i < 64; i++) {
        const step = await this.next()
        if (expected(step.shown)) return step
      }
      assert.fail('The canvas never got there.')
    },
  }
}

test('a submission puts its files and its note on the canvas, however often it arrives', async (t) => {
  let writes = 0
  const { cwd, originals, workbench, record, read, send } = open(t, {
    io: {
      ...defaultWorkbenchFileIO,
      write: (path, record) => { writes++; return defaultWorkbenchFileIO.write(path, record) },
    },
  })
  const page = watcher(t, workbench, { id: 'one', cwd })
  assert.deepEqual((await page.next()).shown.materials, [])

  const submission = { id: randomUUID(), text: 'Why?', files: [file('notes.md', '# Notes'), file('figure.PNG', 'png')] }
  await workbench.submit(cwd, submission, signal)
  writes = 0
  await workbench.submit(cwd, submission, signal)
  assert.equal(writes, 0)

  const { annotations, materials: [notes, figure, ...more], submissions } = await record()
  assert.deepEqual([notes!.code, notes!.format, figure!.code, figure!.format, more.length], ['M1', 'markdown', 'M2', 'image', 0])
  assert.deepEqual(annotations.map(({ code, text, author }) => [code, text, author]), [['A1', 'Why?', 'user']])
  assert.deepEqual(submissions, [submission.id])
  assert.deepEqual(await read(notes!.id), bytes('# Notes'))

  const { shown } = await page.until(({ materials }) => materials.length === 2)
  assert.equal(shown.annotations[0]!.text, 'Why?')
  assert.deepEqual(shown.materials.map(({ backupState }) => backupState), [undefined, undefined])
  assert.deepEqual(readdirSync(join(cwd, '.resonance')).sort(), ['attachments', 'workbench.json'])
  assert.deepEqual(readdirSync(originals).sort(), [figure!, notes!].map(({ attachmentId }) => attachmentId).sort())

  // Two at once are one too.
  const twice = { id: randomUUID(), text: 'Twice?', files: [file('twice.txt', 'Twice')] }
  await Promise.all([workbench.submit(cwd, twice, signal), workbench.submit(cwd, twice, signal)])
  assert.equal((await record()).annotations.length, 2)
  assert.deepEqual(readdirSync(originals).sort(), (await record()).materials.map(({ attachmentId }) => attachmentId).sort())
  // Files alone make no note.
  const last = await send(' \n', file('more.txt', 'More'))
  assert.deepEqual([last.materials.length, last.annotations.length], [4, 2])
})

test('a submission beyond the limits leaves nothing behind', async (t) => {
  const { cwd, originals, record, send, workbench } = open(t, { fileMentions: true })
  const files = (count: number) => Array.from({ length: count }, (_, index) => file(`${index}.txt`, String(index)))
  // Ends by itself: if the limit were broken, an endless file would fill the disk.
  let read = 0
  const huge = {
    name: 'huge.pdf',
    async *stream() { for (; read < BYTE_LIMIT + 2 * MIB; read += MIB) yield new Uint8Array(MIB) },
  }
  writeFileSync(join(cwd, 'one.txt'), 'one')
  writeFileSync(join(cwd, 'huge.txt'), new Uint8Array(BYTE_LIMIT + 1))

  await assert.rejects(send('', ...files(MAX_FILES + 1)), { code: 'too-many-files', params: { max: MAX_FILES } })
  assert.equal(existsSync(originals), false)
  await assert.rejects(send('x'.repeat(MAX_TEXT + 1), ...files(1)), { code: 'text-too-long', params: { max: MAX_TEXT } })
  await assert.rejects(send('@one.txt', ...files(MAX_FILES)), { code: 'too-many-files' })
  await assert.rejects(send('@huge.txt', ...files(1)), { code: 'file-too-large' })
  await assert.rejects(send('', ...files(1), huge), { code: 'file-too-large' })
  assert.equal(read, BYTE_LIMIT, 'a file is read no further than the limit')
  await assert.rejects(send('', { attachmentId: 'elsewhere', name: 'huge.pdf', bytes: BYTE_LIMIT + 1 }), { code: 'file-too-large' })
  await assert.rejects(workbench.submit(cwd, { id: 'mine', text: '', files: files(1) }, signal), { name: 'ZodError' })
  assert.deepEqual(readdirSync(originals), [])
  assert.deepEqual(await record(), { nextMaterialSeq: 1, nextAnnotationSeq: 1, materials: [], annotations: [], submissions: [] })

  // Only a request can come with such a name, and every prompt would repeat it.
  const { materials: [named] } = await open(t).send('', file(`${'x'.repeat(100_000)}.md`, ''))
  assert.deepEqual([named!.name.length, named!.format], [243, 'markdown'])

  // The path of a file is no part of the note.
  const { annotations, materials } = await send(`@one.txt ${'x'.repeat(MAX_TEXT)}`, ...files(MAX_FILES - 1))
  assert.deepEqual([annotations[0]!.text.length, materials.length], [MAX_TEXT, MAX_FILES])
})

test('@path opens a file of the machine only where the host allows it', async (t) => {
  const local = open(t, { fileMentions: true })
  mkdirSync(join(local.cwd, 'docs'))
  writeFileSync(join(local.cwd, 'docs', 'my notes.md'), '# Spaces')
  writeFileSync(join(local.cwd, 'a.md'), '# A')
  writeFileSync(join(local.cwd, 'b.md'), '# B')
  const text = 'Compare @a.md and @b.md，check @a.md, not mail@a.md, @gone.md, @docs/, or @[S](session:1)'

  let { annotations, materials } = await local.send('@"docs/my notes.md"')
  assert.deepEqual([annotations.length, materials[0]!.name], [0, 'my notes.md'])
  assert.deepEqual(await local.read(materials[0]!.id), bytes('# Spaces'));
  ({ annotations, materials } = await local.send(text, file('first.txt', 'Attached')))
  assert.deepEqual(materials.map(({ code, name }) => [code, name]), [
    ['M1', 'my notes.md'], ['M2', 'first.txt'], ['M3', 'a.md'], ['M4', 'b.md'],
  ])
  assert.equal(annotations[0]!.text, 'Compare M3 and M4，check M3, not mail@a.md, @gone.md, @docs/, or @[S](session:1)')

  const remote = open(t)
  writeFileSync(join(remote.cwd, 'a.md'), '# A')
  ;({ annotations, materials } = await remote.send('Read @a.md'))
  assert.deepEqual([annotations[0]!.text, materials.length], ['Read @a.md', 0])
})

test('sessions in one folder share the canvas, and each sees the answer of its own model', async (t) => {
  let reads = 0
  const { cwd, workbench, send } = open(t, {
    io: {
      read: (path, readSignal) => { reads++; return defaultWorkbenchFileIO.read(path, readSignal) },
      write: defaultWorkbenchFileIO.write,
    },
  })
  const [one, two] = [{ id: 'one', cwd }, { id: 'two', cwd: join(cwd, '.') }]
  const pages = [watcher(t, workbench, one), watcher(t, workbench, two)] as const
  for (const page of pages) assert.equal((await page.next()).event.kind, 'snapshot')

  await send('Shared')
  for (const page of pages) assert.deepEqual((await page.next()).shown.annotations.map(({ text }) => text), ['Shared'])
  await Promise.all([
    workbench.mutate(one.cwd, { kind: 'add', annotation: note('From one') }, signal),
    workbench.mutate(two.cwd, { kind: 'add', annotation: note('From two') }, signal),
  ])
  for (const page of pages) {
    const { shown } = await page.until(({ annotations }) => annotations.length === 3)
    assert.deepEqual(shown.annotations.map(({ code }) => code), ['A1', 'A2', 'A3'])
  }

  // What a model thinks goes to its own session, piece by piece, and nobody reads the canvas again for it.
  const other = pages[1].next()
  reads = 0
  workbench.activity.startRun(one.id, randomUUID())
  assert.equal((await pages[0].next()).event.kind, 'session')
  workbench.activity.think(one.id, 'Reading ')
  workbench.activity.think(one.id, 'A1.')
  const { event, shown } = await pages[0].next()
  assert.deepEqual([event.kind, shown.activity.reasoning], ['reasoning-delta', 'Reading A1.'])
  assert.equal(reads, 0)

  // What it writes goes to all.
  const add = workbench.tools.find(({ name }) => name === 'add_annotation')!
  const added = await add.execute({ text: 'Because.', replyTo: ['A1'], anchor: null }, {
    ...one, sessionId: one.id, callId: 'call', signal, supportsImages: () => false, attachImage: () => {}, concludeTurn: () => {},
  })
  const mine = await pages[0].until(({ activity }) => activity.turnCreatedIds.length === 1)
  const theirs = await other
  assert.deepEqual(mine.shown.activity.turnCreatedIds, [added['id']])
  assert.deepEqual([theirs.shown.annotations.at(-1)!.text, theirs.shown.activity.run.kind], ['Because.', 'idle'])
})

test('a host says what it could not save, and only its own page hears of it', async (t) => {
  const { cwd, mutate, workbench: { activity }, workbench } = open(t)
  const [page, other] = [watcher(t, workbench, { id: 'one', cwd }), watcher(t, workbench, { id: 'two', cwd })]
  assert.deepEqual([(await page.next()).shown.inputError, (await other.next()).shown.inputError], [undefined, undefined])

  const failure = { message: 'The disk is full.' }
  activity.setInputFailure('one', failure)
  assert.deepEqual((await page.next()).shown.inputError, failure)
  // It stays while the model answers, and the canvas changes.
  activity.startRun('one', randomUUID())
  assert.deepEqual((await page.next()).shown.inputError, failure)
  await mutate({ kind: 'add', annotation: note('Later') })
  assert.deepEqual((await page.next()).shown.inputError, failure)
  activity.setInputFailure('one', null)
  assert.equal((await page.next()).shown.inputError, undefined)
  assert.deepEqual([(await other.next()).shown.annotations.length, (await watcher(t, workbench, { id: 'two', cwd }).next()).shown.inputError], [1, undefined])
})

test('a page that goes away is not waited for, and leaves nothing behind', async (t) => {
  const { cwd, workbench } = open(t)
  const stop = new AbortController()
  const [waits, neverAsksAgain] = ['one', 'two'].map((id) => workbench.watch({ id, cwd }, stop.signal)[Symbol.asyncIterator]())
  await Promise.all([waits!.next(), neverAsksAgain!.next()])
  const pending = waits!.next()
  const { sessionListeners, workspaceListeners } = workbench.store as unknown as Record<string, Map<string, unknown>>
  assert.deepEqual([sessionListeners!.size, workspaceListeners!.size], [2, 1])
  stop.abort()
  assert.deepEqual([sessionListeners!.size, workspaceListeners!.size], [0, 0])

  // The next page comes before the last one has quite left.
  const page = watcher(t, workbench, { id: 'one', cwd })
  const first = page.next()
  assert.equal((await pending).done, true)
  await first
  await workbench.mutate(cwd, { kind: 'add', annotation: note('Still there?') }, signal)
  assert.equal((await page.next()).shown.annotations.length, 1)
})

test('people change every part of the canvas', async (t) => {
  const { mutate, record, send } = open(t)
  const { materials: [paper], annotations: [first] } = await send('First', file('paper.md', '# Hello World'))
  const at = async (id: string) => resolveAnnotation(await record(), id)

  await mutate({ kind: 'add', annotation: note('Reply', [first!.id]), position: { x: 900, y: 40 }, size: { width: 400 } })
  const reply = (await record()).annotations[1]!
  assert.deepEqual([reply.author, reply.layout.x, reply.layout.width], ['user', 900, 400])

  await mutate({ kind: 'edit', id: reply.id, revision: 1, annotation: note('Better', [first!.id]) })
  assert.deepEqual([(await at(reply.id)).text, (await at(reply.id)).author], ['Better', 'user'])
  await assert.rejects(mutate({ kind: 'edit', id: reply.id, revision: 1, annotation: note('Late') }), { code: 'annotation-conflict' })
  await mutate({ kind: 'selectVersion', id: reply.id, revision: 2, version: 1 })
  assert.equal((await at(reply.id)).text, 'Reply')
  await mutate({ kind: 'markDeletion', id: reply.id, revision: 3 })
  assert.equal((await at(reply.id)).pendingDeletion, true)
  await mutate({ kind: 'keep', id: reply.id, revision: (await at(reply.id)).revision })
  assert.equal((await at(reply.id)).pendingDeletion, false)
  await mutate({ kind: 'presentAnnotation', id: first!.id, presentation: 'inline' })
  await mutate({ kind: 'edit', id: first!.id, revision: (await at(first!.id)).revision, annotation: note('Still inside the other card') })
  assert.equal((await at(first!.id)).presentation, 'inline')

  await mutate({ kind: 'moveAnnotation', id: first!.id, x: 1100, y: 240 })
  await mutate({ kind: 'resizeAnnotation', id: first!.id, width: 540, height: null })
  assert.deepEqual((await at(first!.id)).layout, { x: 1100, y: 240, pinned: true, width: 540 })
  await mutate({ kind: 'moveMaterial', materialId: paper!.id, x: 420, y: 180 })
  await mutate({ kind: 'resizeMaterial', materialId: paper!.id, width: 700, height: 500 })
  assert.deepEqual((await record()).materials[0]!.layout, { x: 420, y: 180, width: 700, height: 500, pinned: true })
  await mutate({
    kind: 'applyLayout',
    // Someone may have deleted a card meanwhile.
    materials: [{ materialId: randomUUID(), x: 1, y: 1, pinned: true }, { materialId: paper!.id, x: 0, y: 0, pinned: false }],
    annotations: [{ id: randomUUID(), x: 1, y: 1, pinned: true }, { id: first!.id, x: 800, y: 0, pinned: false }],
  })
  const { materials: [moved] } = await record()
  assert.deepEqual([moved!.layout.x, moved!.layout.pinned, (await at(first!.id)).layout.x], [0, false, 800])

  await mutate({ kind: 'present', materialId: paper!.id, presentation: 'collapsed', excerpt: 'In short' })
  const { materials: [closed] } = await record()
  assert.deepEqual([closed!.presentation, (await at(closed!.articleAnnotationId!)).text], ['collapsed', 'In short'])

  await mutate({ kind: 'delete', id: reply.id, revision: (await at(reply.id)).revision })
  await assert.rejects(at(reply.id), { code: 'annotation-not-found' })
})

test('a quote has to be in the original, and notes outlive an original that is gone', async (t) => {
  const { cwd, mutate, originals, read, record, send, workbench } = open(t)
  const { materials: [paper] } = await send('First', file('paper.md', '# Hello World'))
  const materialId = paper!.id
  const hello = { kind: 'text', materialId, start: 2, end: 7, quote: 'Hello' } as const
  await assert.rejects(mutate({ kind: 'add', annotation: { ...note('?'), anchor: { ...hello, quote: 'World' } } }), { code: 'quote-mismatch' })
  const { materials: [, figure] } = await send('', file('figure.png', 'png'))
  await assert.rejects(mutate({ kind: 'add', annotation: { ...note('?'), anchor: { ...hello, materialId: figure!.id } } }), { code: 'anchor-format-mismatch' })
  await mutate({ kind: 'add', annotation: { ...note('A greeting'), anchor: hello } })
  const [, greeting] = (await record()).annotations

  const path = join(originals, paper!.attachmentId)
  writeFileSync(path, '# Hello')
  await assert.rejects(read(materialId), { code: 'file-length-changed' })
  const page = watcher(t, workbench, { id: 'one', cwd })
  assert.deepEqual((await page.next()).shown.materials.map(({ backupState }) => backupState), ['missing', undefined])
  rmSync(path)
  await assert.rejects(read(materialId), { code: 'material-source-missing' })
  await assert.rejects(mutate({ kind: 'add', annotation: { ...note('New'), anchor: hello } }), { code: 'material-source-missing' })
  await mutate({ kind: 'edit', id: greeting!.id, revision: 1, annotation: { ...note('Still a greeting'), anchor: hello } })

  const before = readdirSync(originals)
  await assert.rejects(workbench.replaceMaterial(cwd, randomUUID(), file('paper.txt', 'Hi'), signal), { code: 'material-not-found' })
  assert.deepEqual(readdirSync(originals), before)
  await workbench.replaceMaterial(cwd, materialId, file('paper.txt', 'Hello again'), signal)
  const { materials: [replaced], annotations } = await record()
  assert.deepEqual([replaced!.code, replaced!.format, replaced!.layout], ['M1', 'text', paper!.layout])
  assert.equal(annotations[1]!.text, 'Still a greeting')
  assert.deepEqual(await read(materialId), bytes('Hello again'))
  assert.equal((await page.until(({ materials }) => materials[0]!.name === 'paper.txt')).shown.materials[0]!.backupState, undefined)
})

test('originals outside of the folder can be copied into it and cleared again', async (t) => {
  const store = folder()
  const blobs = createDirectoryBlobStore(store)
  const { cwd, mutate, read, send, workbench } = open(t, {
    // Pictures have no path here, as in a store that is not on this machine.
    blobs: { ...blobs, hostPath: (ref) => ref.image === undefined ? blobs.hostPath!(ref) : undefined },
    dirName: join('.host', 'canvas'),
  })
  writeFileSync(join(store, 'known'), 'png')
  const image = { mediaType: 'image/png', width: 2, height: 1 } as const
  const { materials: [notes, figure] } = await send('', file('notes.md', '# Notes'), { attachmentId: 'known', name: 'A figure', bytes: 3, image })
  assert.deepEqual([figure!.format, figure!.mediaType, figure!.image], ['image', 'image/png', image])
  const states = async () => {
    const watching = new AbortController()
    for await (const event of workbench.watch({ id: randomUUID(), cwd }, watching.signal)) {
      watching.abort()
      return event.kind === 'snapshot' ? event.snapshot.materials.map(({ backupState }) => backupState) : []
    }
  }
  const copy = (attachmentId: string) => join(cwd, '.host', 'canvas', 'attachments', attachmentId)
  assert.deepEqual(await states(), ['global', 'global'])
  writeFileSync(join(cwd, '.host', 'canvas', 'attachments'), 'in the way')
  assert.deepEqual(await read(notes!.id), bytes('# Notes'))
  rmSync(join(cwd, '.host', 'canvas', 'attachments'))

  const page = watcher(t, workbench, { id: 'one', cwd })
  await page.next()
  await mutate({ kind: 'backupToWorkspace', materialId: notes!.id })
  assert.deepEqual((await page.next()).shown.materials.map(({ backupState }) => backupState), ['workspace', 'global'])
  assert.deepEqual(readFileSync(copy(notes!.attachmentId), 'utf8'), '# Notes')
  await mutate({ kind: 'backupToWorkspace' })
  assert.deepEqual(await states(), ['workspace', 'workspace'])
  assert.deepEqual(readFileSync(copy(figure!.attachmentId), 'utf8'), 'png')

  // The copy in the folder comes first, and it is enough.
  for (const name of readdirSync(store)) rmSync(join(store, name))
  await mutate({ kind: 'backupToWorkspace' })
  assert.deepEqual([await read(notes!.id), await read(figure!.id)], [bytes('# Notes'), bytes('png')])
  // By now it is all there is, so nobody clears it.
  await assert.rejects(mutate({ kind: 'removeWorkspaceBackup', materialId: notes!.id }), { code: 'material-source-missing' })
  writeFileSync(join(store, figure!.attachmentId), 'png')
  await mutate({ kind: 'removeWorkspaceBackup' })
  assert.deepEqual(await states(), ['workspace', 'global'])
  assert.deepEqual(await read(notes!.id), bytes('# Notes'))
  await Promise.all([mutate({ kind: 'backupToWorkspace' }), mutate({ kind: 'removeWorkspaceBackup', materialId: figure!.id })])
  assert.deepEqual(await states(), ['workspace', 'global'], 'the last one counts')

  // One lost original does not keep the others from being saved, but it cannot be saved by itself.
  rmSync(copy(notes!.attachmentId))
  await mutate({ kind: 'backupToWorkspace' })
  assert.deepEqual(await states(), ['missing', 'workspace'])
  await assert.rejects(mutate({ kind: 'backupToWorkspace', materialId: notes!.id }), { code: 'material-source-missing' })
  await mutate({ kind: 'removeWorkspaceBackup', materialId: figure!.id })
  assert.equal(existsSync(copy(figure!.attachmentId)), false)
  rmSync(join(store, figure!.attachmentId))
  await assert.rejects(mutate({ kind: 'backupToWorkspace' }), { code: 'material-source-missing' })
  writeFileSync(join(store, notes!.attachmentId), '# Other notes')
  writeFileSync(join(store, figure!.attachmentId), 'png')
  await assert.rejects(mutate({ kind: 'backupToWorkspace' }), { code: 'file-length-changed' })
})

test('a store may call its originals whatever it likes', async (t) => {
  const stored = new Map([['uploads/2026/7', 'one'], ['sha256:00ff', 'two'], ['..', 'three'], ['a*?.pdf', 'four'], ['A*?.pdf', 'five'], ['\u6587'.repeat(80), 'six']])
  const { cwd, mutate, originals, read, send } = open(t, { blobs: {
    async *read({ attachmentId }) {
      const content = stored.get(attachmentId)
      if (content === undefined) throw Object.assign(new Error('It is gone.'), { code: 'ENOENT' })
      yield bytes(content)
    },
    save: () => assert.fail('nothing to save'),
  } })
  const { materials } = await send('', ...Array.from(stored, ([attachmentId, content]) => ({ attachmentId, name: 'a.txt', bytes: content.length })))
  const contents = [...stored.values()].map(bytes)
  await mutate({ kind: 'backupToWorkspace' })
  stored.clear()
  assert.deepEqual(await Promise.all(materials.map(({ id }) => read(id))), contents)
  const names = new Set(readdirSync(originals).filter((name) => !/[<>:"/\\|?*]/.test(name)).map((name) => name.toLowerCase()))
  assert.equal(names.size, materials.length, 'also where some letters are forbidden and A is a')
  assert.deepEqual([readdirSync(cwd), readdirSync(dirname(originals)).sort()], [['.resonance'], ['attachments', 'workbench.json']])
})

test('a submission that fails leaves the copy of an earlier one alone', async (t) => {
  const blobs = createDirectoryBlobStore(folder())
  // A store may give the same content the same name.
  const { mutate, originals, send } = open(t, { blobs: { ...blobs, save: async (given, saveSignal) => {
    const { attachmentId, ...saved } = await blobs.save(given, saveSignal)
    renameSync(blobs.hostPath!({ attachmentId, ...saved })!, blobs.hostPath!({ attachmentId: 'same', ...saved })!)
    return { ...saved, attachmentId: 'same' }
  } } })
  await send('', file('notes.md', '# Notes'))
  await mutate({ kind: 'backupToWorkspace' })
  await assert.rejects(send('x'.repeat(MAX_TEXT + 1), file('notes.md', '# Notes')), { code: 'text-too-long' })
  assert.deepEqual(readdirSync(originals), ['same'])
})

test('without a store outside of the folder, nobody clears the only copy of an original', async (t) => {
  const { mutate, read, send } = open(t)
  const { materials: [notes] } = await send('', file('notes.md', '# Notes'))
  await assert.rejects(mutate({ kind: 'removeWorkspaceBackup' }), /live in its folder/)
  await assert.rejects(mutate({ kind: 'removeWorkspaceBackup', materialId: notes!.id }), /live in its folder/)
  await assert.rejects(mutate({ kind: 'backupToWorkspace' }), /live in its folder/)
  assert.deepEqual(await read(notes!.id), bytes('# Notes'))
})

test('a canvas needs an absolute folder', async (t) => {
  const { cwd: path, workbench } = open(t)
  const cwd = relative(process.cwd(), path)
  for (const attempt of [
    () => workbench.watch({ id: 'one', cwd }, signal)[Symbol.asyncIterator]().next(),
    () => workbench.submit(cwd, { id: randomUUID(), text: 'x', files: [] }, signal),
    () => workbench.replaceMaterial(cwd, randomUUID(), file('a.txt', 'a'), signal),
    () => workbench.mutate(cwd, { kind: 'add', annotation: note('x') }, signal),
    () => workbench.readMaterial(cwd, randomUUID(), signal),
  ]) await assert.rejects(attempt, /absolute path/)
  assert.deepEqual(readdirSync(path), [])
})

test('a folder with two names is one canvas', async (t) => {
  const { cwd, record, workbench } = open(t)
  const link = join(folder(), 'link')
  symlinkSync(cwd, link)
  const page = watcher(t, workbench, { id: 'one', cwd: link })
  await page.next()
  const texts = Array.from({ length: 8 }, (_, index) => `Note ${index}`)
  await Promise.all(texts.map((text, index) => workbench.submit(index % 2 ? cwd : link, { id: randomUUID(), text, files: [] }, signal)))
  assert.deepEqual((await record()).annotations.map(({ text }) => text).sort(), texts)
  await page.until(({ annotations }) => annotations.length === texts.length)
})

/** A canvas with one note, and a model that does what the test says. */
async function answering(t: TestContext, respond: Responder['respond'], images = false) {
  const canvas = open(t)
  const { cwd, send, workbench } = canvas
  // A JPEG whose name says something else.
  await send('Why?', file('notes.md', '# Hello World'), file('figure.png', JPEG), file('drawing.png', 'png'))
  const page = watcher(t, workbench, { id: 'one', cwd })
  await page.next()
  return {
    ...canvas, page,
    summon: (selection: readonly string[], id = 'one') => workbench.summon({ id, cwd }, selection, { images, respond }, signal),
    async settled() {
      const { shown } = await page.until(({ activity: { run } }) => run.kind !== 'idle' && run.kind !== 'running')
      const { id: _, ...run } = shown.activity.run as Extract<typeof shown.activity.run, { id: string }>
      return { ...shown.activity, run }
    },
  }
}

const JPEG = Uint8Array.of(255, 216, 255, 224)
const caller = ({ tools }: ResponseRequest) => async (name: string, input: unknown = {}) => {
  const tool = tools.find((candidate) => candidate.name === name)
  assert.ok(tool, name)
  const { text, ...answer } = await tool.execute(input)
  return { ...answer, text, value: answer.isError ? {} : JSON.parse(text) as Record<string, unknown> }
}

test('a model reads the canvas and answers on it', async (t) => {
  let request: ResponseRequest | undefined
  let after: Promise<unknown> | undefined
  const { record, settled, summon } = await answering(t, async (given) => {
    request = given
    const call = caller(given)
    given.think('Looking at M1.')
    assert.equal((await call('read_material', { materialId: 'M1' })).value['text'], '# Hello World')
    const { images, value: figure } = await call('read_material', { materialId: 'M2' })
    assert.deepEqual([images.map(({ data, mediaType }) => [data, mediaType]), figure['imageAttached']], [[[JPEG, 'image/jpeg']], true])
    assert.match(images[0]!.caption, /^Original material M2 .*figure\.png.*top-left/)
    const { value: mark } = await call('add_annotation', { text: '', replyTo: [], anchor: { kind: 'text', materialId: 'M1', quote: 'Hello' } })
    // Calls that a model makes at once are answered one after another.
    const [answer, finish] = await Promise.all([
      call('add_annotation', { text: 'Because.', replyTo: ['A1', mark['code']], anchor: null }), call('finish_response'),
    ])
    assert.deepEqual([answer.value['code'], finish.value], ['A3', { completed: true }])
    assert.equal(given.signal.aborted, true)

    // The answer stands, whatever comes after it.
    given.think('And another thing.')
    await (after = call('add_annotation', { text: 'One more thing', replyTo: [], anchor: null }))
  }, true)
  await summon(['a1'])
  const { run, reasoning, steps, turnCreatedIds } = await settled()
  await assert.rejects(after!, { code: 'no-active-response' })
  const { annotations } = await record()
  assert.deepEqual([run, reasoning], [{ kind: 'completed' }, 'Looking at M1.'])
  assert.deepEqual(steps.map(({ status, tool }) => [tool, status]), [
    ['read_material', 'done'], ['read_material', 'done'], ['add_annotation', 'done'], ['add_annotation', 'done'], ['finish_response', 'done'],
  ])
  assert.deepEqual(annotations.map(({ author, text }) => [author, text]), [['user', 'Why?'], ['model', ''], ['model', 'Because.']])
  assert.deepEqual(turnCreatedIds, annotations.slice(1).map(({ id }) => id))
  assert.match(request!.prompt, /### A1/)
  assert.match(request!.system, /finish_response/)
  assert.equal((request!.tools[0]!.parameters as { type: string }).type, 'object')
})

test('a model hears what people have just changed, and nothing once the workbench is closed', async (t) => {
  let onRead = () => {}
  const { cwd, mutate, send, workbench } = open(t, { io: {
    ...defaultWorkbenchFileIO,
    async fingerprint(path) { onRead(); return defaultWorkbenchFileIO.fingerprint!(path) },
    async write(path, record) { await sleep(20); await defaultWorkbenchFileIO.write(path, record) },
  } })
  const { annotations: [question] } = await send('Why?')
  const prompts: string[] = []
  const ask = () => workbench.summon({ id: 'one', cwd }, [question!.id], { images: false, async respond({ prompt }) { prompts.push(prompt) } }, signal)
  const change = mutate({ kind: 'edit', id: question!.id, revision: 1, annotation: note('Why not?') })
  await ask()
  await change
  assert.match(prompts[0]!, /Why not\?/)
  onRead = () => { void workbench.close() }
  await assert.rejects(ask(), { name: 'AbortError' })
  assert.equal(prompts.length, 1)
})

test('what a model gets wrong comes back to it, and it can go on', async (t) => {
  const { settled, summon } = await answering(t, async (request) => {
    const call = caller(request)
    const { isError, text } = await call('read_material', { materialId: 'M9' })
    assert.deepEqual([isError, text], [true, 'This original does not belong to the current workbench.'])
    const { isError: wrong, text: why } = await call('read_material', { id: 'M1' })
    assert.equal(wrong, true)
    assert.match(why, /materialId/)
    await call('finish_response')
  })
  await summon(['A1'])
  const { run, steps } = await settled()
  assert.deepEqual([run, steps[0]!.status, steps[0]!.errorCode], [{ kind: 'completed' }, 'error', 'material-not-found'])
})

test('a model hears at once that it cannot see a picture', async (t) => {
  for (const [images, material] of [[false, 'M2'], [true, 'M3']] as const) {
    const { settled, summon } = await answering(t, async (request) => {
      const { images, value } = await caller(request)('read_material', { materialId: material })
      assert.deepEqual([images, typeof value['imageUnavailable'], 'data' in value], [[], 'string', false])
      await caller(request)('finish_response')
    }, images)
    await summon(['A1'])
    assert.deepEqual((await settled()).run, { kind: 'completed' })
  }
})

test('a response that ends without finishing says why', async (t) => {
  const endings: readonly (readonly [Responder['respond'], object])[] = [
    [async () => {}, { code: 'no-tool-calls' }],
    [async (request) => { await caller(request)('list_materials') }, { code: 'unfinished' }],
    [async () => 'max-tokens', { code: 'max-tokens' }],
    [async () => { throw new Error('The key is wrong.') }, { code: 'error', message: 'The key is wrong.' }],
    [() => { throw new Error('No network.') }, { code: 'error', message: 'No network.' }],
  ]
  let respond = endings[0]![0]
  let last: ResponseRequest | undefined
  const { settled, summon } = await answering(t, (request) => respond(last = request))
  for (const [ending, expected] of endings) {
    respond = ending
    await summon(['A1'])
    assert.deepEqual((await settled()).run, { kind: 'failed', ...expected })
    await assert.rejects(caller(last!)('finish_response'), { code: 'no-active-response' })
  }
  respond = async (request) => { await caller(request)('finish_response') }
  await summon(['A1'])
  assert.deepEqual((await settled()).run, { kind: 'completed' })
})

test('people stop a response at once, even one that does not listen', async (t) => {
  const requests: ResponseRequest[] = []
  const { page, record, settled, summon, workbench } = await answering(t, (request) => {
    requests.push(request)
    return new Promise(() => {})
  })
  await assert.rejects(summon([]), { code: 'empty-selection' })
  await assert.rejects(summon(['A1', 'a1']), { code: 'duplicate-ids' })
  await assert.rejects(summon(['A9']), { code: 'annotation-not-found' })
  assert.equal(requests.length, 0)

  await summon(['A1'])
  await assert.rejects(summon(['A1']), { code: 'response-busy' })
  await summon(['A1'], 'two')
  assert.equal((await page.next()).shown.activity.run.kind, 'running')
  const late = () => caller(requests[0]!)('add_annotation', { text: 'Too late', replyTo: [], anchor: null })
  const underWay = late()
  await Promise.resolve()
  workbench.stop('one')
  requests[0]!.think('Too late.')
  await assert.rejects(underWay, { name: 'AbortError' })
  const stopped = await settled()
  assert.deepEqual([stopped.run, stopped.reasoning], [{ kind: 'stopped' }, ''])
  assert.deepEqual(requests.map(({ signal }) => signal.aborted), [true, false])

  // It is over: nothing that still comes from it counts, also while the next one runs.
  await summon(['A1'])
  requests[0]!.think('Too late.')
  await assert.rejects(late(), { code: 'no-active-response' })
  assert.equal((await record()).annotations.length, 1)
  await caller(requests[2]!)('finish_response')
  const { run, reasoning } = await settled()
  assert.deepEqual([run, reasoning], [{ kind: 'completed' }, ''])
  workbench.stop('nobody')

  await workbench.close()
  assert.equal(requests[1]!.signal.aborted, true)
})
