import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'
import { BYTE_LIMIT, createTranslator, MAX_FILES, MAX_TEXT, WorkbenchError, type Submission } from '../dist/core/index.js'
import { all, bundle, classed, openPage } from './live-react.mts'

const bundled = bundle(`export { InlineContextItem } from './AnnotationNode.tsx'; export { Composer } from './Composer.tsx'
  export { usePendingChoices } from './pending-choices.ts'; export { ReaderFrame } from './ReaderFrame.tsx'
  export { ResonanceCanvas } from './ResonanceCanvas.tsx'; export { defaultResonancePrimitives } from './primitives.tsx'`)
const t = createTranslator('en')
const settle = () => new Promise((done) => { setImmediate(done) })

const activity = { run: { kind: 'idle' }, reasoning: '', focus: null, steps: [], turnCreatedIds: [], turnUpdatedIds: [] }
const snapshot = (...annotations: readonly object[]) => ({ kind: 'snapshot', snapshot: { materials: [], annotations, activity } })
const note = {
  id: 'a1', code: 'A1', author: 'user', revision: 1, pendingDeletion: false, text: 'A note', replyTo: [], anchor: null, createdAt: 1, updatedAt: 1,
  layout: { x: 0, y: 0, pinned: true },
}

class PageNode {}
class PageElement extends PageNode {
  readonly tagName: string
  constructor(tagName: string) { super(); this.tagName = tagName }
  closest(selector: string) { return selector.split(', ').includes(this.tagName.toLowerCase()) ? this : null }
}

/** A canvas in a page with other things, and what the canvas sends. */
async function openCanvas(watch: (signal: AbortSignal) => AsyncIterable<unknown>, api: object = {}, viewport: object | null = null) {
  const { ResonanceCanvas, mount } = await bundled
  const page = openPage()
  Object.assign(globalThis, { Node: PageNode, HTMLElement: PageElement })
  const inside = new PageElement('DIV')
  const section = { ownerDocument: {}, dataset: {}, hovered: false, matches() { return this.hovered }, contains: (node: unknown) => node === inside }
  const draw = mount(ResonanceCanvas, { t, api: { input: { kind: 'host' }, watch, ...api } }, (tree: unknown) => {
    all(tree, classed('resonance-canvas'))[0]!.ref.current = section
    all(tree, classed('rc-viewport'))[0]!.ref.current = viewport
  })
  draw()
  await settle()
  const root = () => all(draw(), classed('resonance-canvas'))[0]!
  return {
    draw, inside, page, root, section,
    /** Presses a key, and tells whether the canvas took it. */
    press(key: string, { on = new PageElement('BODY'), ...init }: { on?: PageElement; metaKey?: boolean; shiftKey?: boolean; code?: string; taken?: boolean } = {}) {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key, composedPath: () => [on], ...init })
      let prevented = false
      event.preventDefault = () => { prevented = true }
      if (init.taken) Object.defineProperty(event, 'defaultPrevented', { value: true })
      page.dispatchEvent(event)
      return prevented
    },
  }
}

test('keys go to the canvas that people use, and not to another part of the page', async () => {
  const { inside, page, press, root, section, draw } = await openCanvas(async function* () { yield snapshot(note); await new Promise(() => {}) })
  const card = () => all(draw(), (props) => props.annotation?.id === 'a1')[0]!
  const undo = (on?: PageElement, taken = false) => press('z', { metaKey: true, taken, ...(on && { on }) })
  const elsewhere = () => page.dispatchEvent(new Event('pointerdown'))

  assert.equal(undo(), true, 'before anyone clicks anywhere')
  card().onFocus('a1')
  elsewhere()
  press('Escape')
  assert.deepEqual([undo(), press(' ', { code: 'Space' }), card().focused], [false, false, true])
  page.dispatchEvent(new Event('focusin'))
  root().onFocusCapture()
  assert.equal(undo(), true, 'the focus counts like a click')
  elsewhere()
  root().onPointerDownCapture()
  assert.deepEqual([undo(), undo(undefined, true), undo(inside, true)], [true, false, true], 'the page has first call on its keys, and not on those of the canvas')
  assert.deepEqual([undo(new PageElement('INPUT')), press(' ', { code: 'Space', on: new PageElement('BUTTON') })], [false, false])
  press('Escape')
  assert.equal(card().focused, false)

  // React does not hear of the second finger of a pinch.
  root().onPointerDownCapture()
  page.dispatchEvent(Object.defineProperty(new Event('pointerdown'), 'target', { value: inside }))
  assert.equal(undo(), true)

  // What is held while the pointer works needs no click before it.
  elsewhere()
  press('Shift')
  assert.equal(root()['data-selecting'], undefined)
  section.hovered = true
  press('Shift')
  assert.deepEqual([press(' ', { code: 'Space' }), root()['data-selecting'], root()['data-panning'], undo()], [true, true, true, false])
})

test('Enter and Escape reach no field while people write with an input method', async () => {
  const { root } = await openCanvas(async function* () { yield snapshot(note); await new Promise(() => {}) })
  const arrives = (event: object) => {
    let through = true
    root().onKeyDownCapture({ nativeEvent: {}, stopPropagation() { through = false }, ...event })
    return through
  }
  assert.deepEqual([arrives({}), arrives({ nativeEvent: { isComposing: true } }), arrives({ keyCode: 229 })], [true, false, false])
})

test('a card with an open editor stays and stays whole, however far away it is', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const viewport = Object.assign(new EventTarget(), {
    clientWidth: 1000, clientHeight: 800, ownerDocument: new EventTarget(), contains: () => true, getBoundingClientRect: () => ({ left: 0, top: 0 }),
  })
  let show = (_event: object) => {}
  const { draw } = await openCanvas(async function* () {
    yield snapshot(note)
    yield await new Promise<object>((done) => { show = done })
    await new Promise(() => {})
  }, {}, viewport)
  const card = () => all(draw(), (props) => props.annotation?.id === 'a1')[0]
  const { onOpenEditor } = card()!
  show(snapshot({ ...note, layout: { x: 50_000, y: 0, pinned: true } }))
  await settle()
  assert.equal(card(), undefined, 'what nobody sees costs nothing')
  const editors = [onOpenEditor('a1'), onOpenEditor('a1')]
  for (let out = 0; out < 9; out++) viewport.dispatchEvent(Object.assign(new Event('wheel'), { ctrlKey: true, deltaY: 90, deltaMode: 0, clientX: 0, clientY: 0 }))
  t.mock.timers.tick(1000)
  for (const close of editors) {
    assert.deepEqual([card()!.x, card()!.lodCompact], [50_000, false])
    close()
  }
  assert.equal(card(), undefined)
})

test('the editor of a note that shows inside a card keeps that card', async () => {
  const { InlineContextItem, mount } = await bundled
  openPage()
  const kept: string[] = []
  const draw = mount(InlineContextItem, {
    t, hostId: 'a2', hostWidth: 340, getReplyOptions: () => [], onOpenEditor: (id: string) => { kept.push(id) },
    view: { annotation: note, replyTargets: [], hostCount: 1, direct: true, selected: false, focused: false, lineageActive: false, turnBadge: null, pulsed: false },
  })
  all(draw(), (props) => props['aria-label'] === 'Edit')[0]!.onClick({ stopPropagation() {} })
  draw()
  assert.deepEqual(kept, ['a2'])
})

test('a card with an open editor stays when its paper opens', async () => {
  const article = { ...note, anchor: { kind: 'article', materialId: 'm1' } }
  const paper = (presentation: string) => ({ kind: 'snapshot', snapshot: { activity, annotations: [article], materials: [{
    id: 'm1', code: 'M1', name: 'paper.md', format: 'markdown', mediaType: 'text/markdown', bytes: 1, presentation, articleAnnotationId: 'a1',
    layout: { x: 0, y: 0, width: 720, height: 840, pinned: true },
  }] } })
  let open = (_event: object) => {}
  const { draw } = await openCanvas(async function* () {
    yield paper('collapsed')
    yield await new Promise<object>((done) => { open = done })
    await new Promise(() => {})
  })
  const card = () => all(draw(), (props) => props.annotation?.id === 'a1')[0]
  const close = card()!.onOpenEditor('a1')
  open(paper('expanded'))
  await settle()
  assert.ok(card(), 'the note is shown by its paper from now on, but not what people write')
  close()
  assert.equal(card(), undefined)
})

test('a reply keeps its text until people send or cancel it', async () => {
  const { draw, press } = await openCanvas(async function* () { yield snapshot(note, { ...note, id: 'a2', code: 'A2' }); await new Promise(() => {}) })
  const reply = (id: string) => {
    const { annotation, onStartReply } = all(draw(), (props) => props.annotation?.id === id)[0]!
    onStartReply(annotation)
  }
  const field = () => all(draw(), classed('rc-textarea'))[0]
  reply('a1')
  field()!.onChange({ currentTarget: { value: 'A long answer' } })
  press('Escape')
  assert.equal(field(), undefined)
  reply('a1')
  reply('a2')
  assert.equal(field()!.value, 'A long answer')
  all(draw(), (props) => props['aria-label'] === 'Cancel')[0]!.onClick()
  reply('a1')
  assert.equal(field()!.value, '')
})

test('undo takes back what people see beside it, also while other changes are on their way', async () => {
  const sent: string[] = []
  const answers: (() => void)[] = []
  const { draw, press } = await openCanvas(async function* () { yield snapshot(note, { ...note, id: 'a2', code: 'A2' }); await new Promise(() => {}) }, {
    mutate: ({ kind, id }: { kind: string; id: string }) => { sent.push(`${kind} ${id}`); return new Promise<void>((done) => { answers.push(done) }) },
  })
  const card = (id: string) => all(draw(), (props) => props.annotation?.id === id)[0]!
  const message = () => all(draw(), (props) => 'onRetryConnection' in props)[0]!.deleteToast
  const answer = async (which = 0) => { answers.splice(which, 1)[0]!(); await settle() }
  const undo = async () => { draw(); press('z', { metaKey: true }); await settle() }

  void card('a1').onDelete('a1', 1)
  await answer()
  assert.deepEqual(message(), { code: 'A1' })
  void card('a1').onKeep('a1', 1)
  await answer()
  assert.equal(message(), null, 'its button would take back something else by now')

  void card('a2').onKeep('a2', 1)
  await undo()
  await answer()
  await answer()
  await undo()
  assert.deepEqual(sent, ['delete a1', 'keep a1', 'keep a2', 'markDeletion a1', 'markDeletion a2'])
})

test('undo and redo find the note that they have added, and not one like it, whatever the clocks say', async () => {
  const passage = { kind: 'text', materialId: 'm1', quote: 'one', prefix: '', suffix: '', start: 0, end: 3 }
  const reader = { id: 'm1', code: 'M1', name: 'notes.txt', format: 'text', mediaType: 'text/plain', bytes: 3, presentation: 'expanded', articleAnnotationId: null,
    layout: { x: 0, y: 0, width: 720, height: 840, pinned: true } }
  const mark = (id: string, createdAt: number) => ({ ...note, id, code: id, text: '', anchor: passage, createdAt })
  const early = 1
  const late = Date.now() * 2
  let show = (_event: object) => {}
  const sent: string[] = []
  const { draw, press } = await openCanvas(async function* () {
    for (;;) yield await new Promise<object>((done) => { show = done })
  }, { mutate: async ({ kind, id }: { kind: string; id?: string }) => { sent.push(id ? `${kind} ${id}` : kind) } })
  const now = async (...annotations: readonly object[]) => {
    const shown = snapshot(...annotations)
    show({ ...shown, snapshot: { ...shown.snapshot, materials: [reader] } })
    await settle()
    draw()
  }
  const key = async (shiftKey = false) => { draw(); press('z', { metaKey: true, ...(shiftKey && { shiftKey }) }); await settle(); draw() }

  await now(mark('old', late))
  all(draw(), (props) => 'onCreateAnchor' in props)[0]!.onCreateAnchor(passage)
  await settle()
  await now(mark('new', early), mark('old', late))
  await key()
  await now(mark('old', late))
  await key(true)
  await now(mark('again', early), mark('old', late))
  await key()
  assert.deepEqual(sent.splice(0), ['add', 'delete new', 'add', 'delete again'])

  await now(note, { ...note, id: 'a2', code: 'A2', createdAt: late })
  void all(draw(), (props) => props.annotation?.id === 'a1')[0]!.onDelete('a1', 1)
  await settle()
  await now({ ...note, id: 'a2', code: 'A2', createdAt: late })
  await key()
  await now({ ...note, id: 'a3', code: 'A3', createdAt: early }, { ...note, id: 'a2', code: 'A2', createdAt: late })
  await key(true)
  assert.deepEqual(sent, ['delete a1', 'add', 'delete a3'])
})

test('what people choose holds until the server shows it, or anything newer, or nothing', async () => {
  const { mount, usePendingChoices } = await bundled
  let shown: number | undefined = 1
  const draw = mount(() => usePendingChoices(() => shown, Object.is), {})
  const choose = (...values: readonly number[]) => { for (const value of values) draw().choose('card', value) }
  const after = (next: number | undefined) => {
    shown = next
    draw().settle()
    return draw().choices.get('card')?.value
  }
  choose(2, 3, 4)
  assert.deepEqual([after(2), after(3), after(4)], [4, 4, undefined])
  choose(5, 4)
  assert.equal(after(4), undefined, 'back where it was')
  choose(6)
  assert.equal(after(undefined), undefined, 'somebody has deleted it')
})

test('a lost connection comes back by itself, and a refusal waits for people', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let attempts = 0
  let next: () => AsyncIterable<unknown> = async function* () {}
  const { draw } = await openCanvas(() => { attempts++; return next() })
  const banner = () => all(draw(), (props) => 'onRetryConnection' in props)[0]!
  const after = async (seconds: number) => {
    t.mock.timers.tick(seconds * 1000 - 1)
    await settle()
    const early = attempts
    t.mock.timers.tick(1)
    await settle()
    return [early, attempts, banner().connection.kind]
  }
  assert.deepEqual([attempts, banner().connection.kind], [1, 'error'])
  next = async function* () { throw new TypeError('Failed to fetch') }
  let expected = 1
  for (const seconds of [1, 2, 4, 8, 16, 30, 30]) assert.deepEqual(await after(seconds), [expected, ++expected, 'error'])

  let lose = () => {}
  next = async function* () { yield snapshot(note); await new Promise<void>((done) => { lose = done }) }
  assert.deepEqual(await after(30), [8, 9, 'live'])
  next = async function* () { throw new WorkbenchError('owner-only') }
  lose()
  await settle()
  assert.deepEqual([banner().connection.kind, banner().connection.annotations.length], ['error', 1], 'what was there stays on the screen')
  assert.deepEqual(await after(1), [9, 10, 'error'])
  assert.deepEqual(await after(300), [10, 10, 'error'])
  next = async function* () { yield snapshot(); await new Promise(() => {}) }
  banner().onRetryConnection()
  assert.equal(banner().connection.kind, 'loading')
  await settle()
  assert.deepEqual([attempts, banner().connection.kind], [11, 'live'])
})

test('a page that waits behind the Back button lets go of its connection, and takes it up when people come back', async () => {
  const signals: AbortSignal[] = []
  const { draw, page } = await openCanvas(async function* (signal) { signals.push(signal); yield snapshot(note); await new Promise(() => {}) })
  const after = async (type: string, persisted: boolean) => {
    page.dispatchEvent(Object.assign(new Event(type), { persisted }))
    draw()
    await settle()
    return [signals.map(({ aborted }) => aborted), all(draw(), (props) => 'onRetryConnection' in props)[0]!.connection.kind]
  }
  assert.deepEqual(await after('pageshow', false), [[false], 'live'], 'every page shows once')
  assert.deepEqual(await after('pagehide', true), [[true], 'live'])
  assert.deepEqual(await after('pageshow', true), [[true, false], 'live'])
})

test('people see at once what the model does, before anything changes on the canvas', async () => {
  const id = 'c56a4180-65aa-42ec-a945-5fd21dec0538'
  const { draw } = await openCanvas(async function* () {
    yield snapshot(note)
    yield { kind: 'session', activity: { ...activity, run: { kind: 'running', id }, reasoning: 'Let me' } }
    yield { kind: 'reasoning-delta', runId: id, delta: ' see.' }
    await new Promise(() => {})
  })
  const { activityStore } = all(draw(), (props) => 'activityStore' in props)[0]!
  assert.deepEqual([activityStore.getMeta().run.kind, activityStore.getReasoning()], ['running', 'Let me see.'])
})

test('a reader asks for its original again once the host says something new about it', async () => {
  const { ReaderFrame, mount } = await bundled
  openPage()
  let reads = 0
  let original: () => Uint8Array = () => new Uint8Array()
  const props = {
    t, x: 0, y: 0, width: 680, height: 880, annotations: [], focusedAnnotationId: null, selectedIds: new Set(), lineageActiveIds: null, sourceHighlightAnnotationId: null,
    pulsedAnnotationId: null, focusRequest: null, camera: null, viewportSize: null, onToolbarState() {}, onGeometryChange() {},
    material: { id: 'm1', code: 'M1', name: 'notes.txt', format: 'text', mediaType: 'text/plain', bytes: 0, backupState: undefined as string | undefined },
    readMaterial: async () => { reads++; return original() },
  }
  const draw = mount(ReaderFrame, props)
  /** What people see when the host has said this, and how often the reader has read by then. */
  const say = async (backupState: string | undefined) => {
    props.material = { ...props.material, backupState }
    for (let i = 0; i < 5; i++) { draw(); await settle() }
    return [reads, draw().props['data-missing'] ?? false]
  }
  assert.deepEqual(await say(undefined), [1, false])
  assert.deepEqual(await say('missing'), [2, false], 'the host may be wrong')
  original = () => { throw new WorkbenchError('material-source-missing') }
  assert.deepEqual(await say('global'), [2, false])
  assert.deepEqual(await say('missing'), [3, true])
  assert.match(all(draw(), (part) => part.type === 'file')[0]!.className, /^rc-/, 'safe from the styles of the page')
  assert.deepEqual(await say('workspace'), [4, true])
  original = () => new Uint8Array()
  assert.deepEqual(await say('missing'), [4, true])
  assert.deepEqual(await say(undefined), [5, false], 'another window has replaced it')
})

/** The input box of the canvas, with `submit` for its server. */
async function openComposer(submit: (submission: Submission) => Promise<void>, { coarse = false } = {}) {
  const { Composer, mount } = await bundled
  openPage()
  const lengths = new Map<string, string>()
  const canvas = { style: { setProperty: (name: string, value: string) => { lengths.set(name, value) } } }
  const text = { style: { blockSize: '' }, scrollHeight: 0, focused: false, focus() { this.focused = true } }
  let report = (_sizes: readonly { readonly target: unknown }[]) => {}
  Object.assign(globalThis, {
    matchMedia: () => ({ matches: coarse }),
    ResizeObserver: class { constructor(run: typeof report) { report = run } observe() {} disconnect() {} },
  })
  const props = {
    t, dropping: false, files: [] as readonly File[], onSubmit: submit,
    setFiles(next: (files: readonly File[]) => readonly File[]) { props.files = next(props.files) },
  }
  const draw = mount(Composer, props, (tree: any) => {
    tree.props.ref.current = { closest: () => canvas, offsetHeight: 44 }
    all(tree, (part) => 'onPaste' in part)[0]!.ref.current = text
  })
  const field = () => all(draw(), (part) => 'onPaste' in part)[0]!
  const error = () => all(draw(), classed('rc-error-text'))[0]?.children
  return {
    props, draw, field, error, text, lengths,
    /** The browser has laid out the page anew. */
    layOut: () => report([{ target: canvas }]),
    type: (value: string) => field().onChange({ currentTarget: { value } }),
    /** Pastes what a clipboard holds, and tells whether the box took it. */
    paste(files: readonly File[], ...types: string[]) {
      let prevented = false
      field().onPaste({ clipboardData: { files, types }, preventDefault() { prevented = true } })
      return prevented
    },
    /** Presses Enter, and tells what the box shows once the server has answered. */
    async enter(event: object = {}) {
      let prevented = false
      field().onKeyDown({ key: 'Enter', nativeEvent: {}, preventDefault() { prevented = true }, ...event })
      const busy = field().readOnly
      await settle()
      return { prevented, busy, text: field().value, files: props.files.length, error: error() }
    },
  }
}

test('what people send leaves the input box, and what fails stays there and keeps its id', async () => {
  const sent: Submission[] = []
  let answer: () => Promise<void> = async () => { throw new TypeError('Failed to fetch') }
  const { enter, paste, type } = await openComposer(async (submission) => { sent.push(submission); await answer() })
  const file = new File(['# Notes'], 'notes.md')

  assert.deepEqual([(await enter()).prevented, sent.length], [true, 0], 'there is nothing to send yet')
  type('Why?')
  const picture = new File([], 'image.png')
  assert.deepEqual([paste([], 'text/plain'), paste([picture], 'text/plain', 'text/html', 'Files')], [false, false], 'text goes into the field as always')
  assert.equal(paste([file], 'text/plain', 'Files'), true, 'a file from a folder has its name as the text')
  assert.deepEqual(await enter(), { prevented: true, busy: true, text: 'Why?', files: 1, error: 'Could not save materials. (Failed to fetch)' })
  await enter()
  type('Why not?')
  answer = async () => { throw new WorkbenchError('too-many-files', { max: 3 }) }
  assert.match((await enter()).error, /\b3\b/)
  answer = async () => {}
  assert.deepEqual(await enter(), { prevented: true, busy: true, text: '', files: 0, error: undefined })

  const ids = sent.map(({ id }) => id)
  assert.deepEqual([ids[0] === ids[1], ids[1] === ids[2], ids[2] === ids[3]], [true, false, true])
  assert.match(ids[0]!, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
  assert.deepEqual([sent[3]!.text, sent[3]!.files], ['Why not?', [file]])
})

test('a note that failed and has other files by now is a new one', async () => {
  const sent: Submission[] = []
  const { enter, error, paste, props, type } = await openComposer(async (submission) => { sent.push(submission); throw new TypeError('Failed to fetch') })
  const [wrong, right] = ['wrong.md', 'right.md'].map((name) => new File([], name)) as [File, File]
  type('Why?')
  paste([wrong], 'Files')
  await enter()
  props.files = [right]
  assert.equal(error(), undefined)
  await enter()
  assert.deepEqual([sent[1]!.files, sent[1]!.id === sent[0]!.id], [[right], false])
})

test('a file that people drop while the box is sending belongs to the next note', async () => {
  const sent: Submission[] = []
  let answer = (_failure?: Error) => {}
  const { draw, error, paste, props, text, type } = await openComposer(async (submission) => {
    sent.push(submission)
    await new Promise<void>((done, fail) => { answer = (failure) => { if (failure) fail(failure); else done() } })
  })
  const [first, late, later] = ['first.md', 'late.md', 'later.md'].map((name) => new File([], name)) as [File, File, File]
  const drop = (file: File) => props.setFiles((files) => [...files, file])
  const press = () => {
    let stays = false
    draw().props.onSubmit({ preventDefault() { stays = true } })
    assert.equal(stays, true, 'without it the browser leaves the page')
  }
  type('Why?')
  paste([first], 'Files')
  press()
  drop(late)
  answer(new TypeError('Failed to fetch'))
  await settle()
  assert.equal(error(), 'Could not save materials. (Failed to fetch)')

  press()
  drop(later)
  answer()
  await settle()
  assert.deepEqual([sent.map(({ files }) => files), props.files, error()], [[[first], [first, late]], [later], undefined])
  assert.notEqual(sent[0]!.id, sent[1]!.id)
  const detach = () => all(draw(), (part) => part['aria-label'] === t('composerDetach', { name: 'later.md' }))
  detach()[0]!.onClick({ detail: 0 })
  assert.deepEqual([props.files, detach(), text.focused], [[], [], true], 'a key does not lose its place with the button')
})

test('the field is as high as its text, as soon as the browser has laid it out', async () => {
  const { layOut, lengths, text, type } = await openComposer(async () => {})
  type('Why?')
  assert.equal(text.style.blockSize, 'auto', 'out of sight it has no height')
  text.scrollHeight = 30
  layOut()
  assert.deepEqual([text.style.blockSize, lengths.get('--rc-composer-height')], ['30px', '56px'])
})

test('the input box says what is too much before anything is sent', async () => {
  const { enter, paste, props, type } = await openComposer(async () => { assert.fail('sent') })
  const huge = Object.defineProperty(new File([], 'huge.pdf'), 'size', { value: BYTE_LIMIT + 1 })
  const files = Array.from({ length: MAX_FILES + 1 }, (_, index) => new File([], `${index}.txt`))
  for (const [text, attached, reason] of [
    ['', files, new RegExp(`\\b${MAX_FILES}\\b`)], ['', [huge], /20 MiB/], ['x'.repeat(MAX_TEXT + 1), [], /\b20,?000\b/],
  ] as const) {
    props.files = []
    type(text)
    paste(attached, 'Files')
    assert.match((await enter()).error, reason)
  }
})

test('Enter sends, except where it means something else', async () => {
  const enters = async (event: object, coarse = false) => {
    let sent = 0
    const { enter, type } = await openComposer(async () => { sent++ }, { coarse })
    type('Why?')
    const { prevented } = await enter(event)
    assert.equal(prevented, sent === 1)
    return sent
  }
  assert.deepEqual([await enters({}), await enters({ shiftKey: true }), await enters({ key: 'a' })], [1, 0, 0])
  assert.deepEqual([await enters({}, true), await enters({ metaKey: true }, true)], [0, 1], 'on a phone it starts a new line')
})

test('files that people drop on the canvas wait in its input box', async () => {
  const { root, draw } = await openCanvas(async function* () { yield snapshot(); await new Promise(() => {}) }, { input: { kind: 'canvas', submit() {} } })
  const box = () => all(draw(), (props) => 'setFiles' in props)[0]!
  const [file, reader] = [new File([], 'notes.md'), {}]
  const drag = (types: readonly string[]) => ({ dataTransfer: { types, files: [file] }, preventDefault() {}, currentTarget: { contains: (node: unknown) => node === reader }, relatedTarget: null as unknown })
  root().onDragOver(drag(['text/plain']))
  assert.equal(box().dropping, false)
  const event = drag(['Files'])
  root().onDragOver(event)
  root().onDragLeave({ ...event, relatedTarget: reader })
  assert.equal(box().dropping, true)
  root().onDragLeave(event)
  assert.equal(box().dropping, false)
  root().onDragOver(event)
  root().onDropCapture()
  assert.deepEqual([box().dropping, box().files], [false, []], 'a reader without its original takes the file for itself')
  root().onDrop(event)
  assert.deepEqual(box().files, [file])
})

test('a picture opens above the page, where the canvas neither moves it nor hears of it', async () => {
  const { defaultResonancePrimitives, mount } = await bundled
  let closed = 0
  const draw = mount(defaultResonancePrimitives.ImageLightbox, { src: 'blob:1', alt: 'A figure', labels: { dialog: 'Picture', close: 'Close' }, onClose() { closed++ } })
  const canvas = new EventTarget()
  const box = draw().props
  const dialog = Object.assign(new EventTarget(), { open: false, showModal() { this.open = true }, close() { this.open = false; box.onClose() } })
  box.ref(dialog)
  assert.equal(dialog.open, true)
  for (const type of ['wheel', 'pointerdown', 'keydown']) {
    let heard = true
    dialog.dispatchEvent(Object.assign(new Event(type), { stopPropagation() { heard = false } }))
    assert.equal(heard, false, type)
  }
  box.onClick({ target: canvas, currentTarget: dialog })
  assert.equal(closed, 0, 'a click on the picture leaves it open')
  box.onClick({ target: dialog, currentTarget: dialog })
  assert.deepEqual([dialog.open, closed], [false, 1], 'only a dialog that is closed gives the focus back')
  dialog.showModal()
  all(draw(), classed('rc-lightbox-close'))[0]!.onClick({ currentTarget: { closest: () => dialog } })
  assert.deepEqual([dialog.open, closed], [false, 2])
})

test('a page that brings nothing of its own gets a whole canvas, with a word for every button and a name for every field', async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `import { createElement } from 'react'; import { renderToStaticMarkup } from 'react-dom/server'
        import { createTranslator } from './core/index.ts'; import { ResonanceCanvas } from './react/index.ts'
        const api = { input: { kind: 'canvas', submit() {} }, async *watch() {} }
        export const html = renderToStaticMarkup(createElement(ResonanceCanvas, { api, t: createTranslator('en') }))`,
      resolveDir: resolve(import.meta.dirname, '../src'), loader: 'ts',
    },
    bundle: true, format: 'cjs', platform: 'node', write: false,
    // One React, also while `@miorin/spatial-canvas` is linked to a checkout that has its own.
    alias: { react: resolve(import.meta.dirname, '../node_modules/react') },
  })
  const module = { exports: {} as { readonly html: string } }
  new Function('module', 'exports', 'require', outputFiles[0]!.text)(module, module.exports, createRequire(import.meta.url))
  const buttons = module.exports.html.match(/<button[^>]*>/g)!
  assert.ok(buttons.length > 5)
  for (const button of buttons) assert.match(button, / (?:title|aria-label)="[^"]+"/)
  // Only what has such a name is safe from the styles that a page gives to its own fields.
  for (const element of module.exports.html.match(/<(?:button|input|textarea)[^>]*>/g)!) assert.match(element, / class="rc-/)
})
