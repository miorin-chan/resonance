import assert from 'node:assert/strict'
import test from 'node:test'

import { createTranslator, type Mutation } from '../dist/core/index.js'
import { all, bundle, classed, openPage, type El } from './live-react.mts'

const bundled = bundle(`export { AnnotationNode, FINGER_HANDLES } from './AnnotationNode.tsx'
  export { PdfViewer, RegionCapture, selectionFabCoords, TextAndMarkdownViewer } from './ReaderFrame.tsx'
  export { ReaderToolbar } from './ReaderToolbar.tsx'; export { ResonanceCanvas } from './ResonanceCanvas.tsx'`)

/** Whether an element matches a selector that is made of classes and attributes. */
const matches = (props: El['props'], selector: string) => selector.match(/\.[\w-]+|\[[^\]]+\]/g)!.every((one) => {
  const [, attribute, value] = one.match(/^\[([\w-]+)(?:="(.*)")?\]$/) ?? []
  return attribute ? props[attribute] !== undefined && (value === undefined || String(props[attribute]) === value) : one === `.${props.className}`
})

/** What a pointer lands on: the names that the canvas looks for around it, what the part itself does with the event, and a box that scrolls. */
interface Spot { readonly in: readonly string[]; readonly on?: (event: any) => void; readonly stops?: boolean; readonly box?: object }
const EMPTY: Spot = { in: [] }

/** A canvas with a reader at 0, 0 and a card at 1000, 0. The zoom is 1, so the screen and the canvas have the same coordinates. */
async function openCanvas() {
  const { FINGER_HANDLES, ResonanceCanvas, mount } = await bundled
  const page = openPage()
  const viewport = Object.assign(new EventTarget(), {
    clientWidth: 0, clientHeight: 0, contains: (el: unknown) => el !== null, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }),
    ownerDocument: Object.assign(new EventTarget(), { getSelection: () => selection }),
  })
  let selection: object | null = null
  const attributes = new Set<string>()
  const section = { ownerDocument: {}, dataset: {}, contains: () => true, toggleAttribute: (name: string, on: boolean) => { attributes[on ? 'add' : 'delete'](name) } }
  const sent: Mutation[] = []
  const material = {
    id: 'm1', code: 'M1', name: 'notes.md', format: 'markdown', mediaType: 'text/markdown', bytes: 8, presentation: 'expanded', articleAnnotationId: null,
    layout: { x: 0, y: 0, width: 680, height: 880, pinned: true },
  }
  const annotation = {
    id: 'a1', code: 'A1', author: 'model', revision: 1, pendingDeletion: false, text: 'A note', replyTo: [], anchor: null, createdAt: 1, updatedAt: 1,
    layout: { x: 1000, y: 0, pinned: true },
  }
  const activity = { run: { kind: 'idle' }, reasoning: '', focus: null, steps: [], turnCreatedIds: [], turnUpdatedIds: [] }
  interface Layouts { readonly reader?: object; readonly card?: object }
  let tell = (_layouts: Layouts) => {}
  let refusal: Error | null = null
  const draw = mount(ResonanceCanvas, {
    t: createTranslator('en'),
    api: {
      input: { kind: 'host' },
      async *watch() {
        for (let layouts: Layouts = {}; ; layouts = await new Promise<Layouts>((done) => { tell = done })) {
          yield { kind: 'snapshot', snapshot: {
            materials: [layouts.reader ? { ...material, layout: layouts.reader } : material],
            annotations: [layouts.card ? { ...annotation, layout: layouts.card } : annotation], activity,
          } }
        }
      },
      mutate: async (operation: Mutation) => {
        if (refusal) throw refusal
        sent.push(operation)
      },
    },
  }, (tree: unknown) => {
    all(tree, classed('resonance-canvas'))[0]!.ref.current = section
    all(tree, classed('rc-viewport'))[0]!.ref.current = viewport
  })
  const part = (found: (props: El['props']) => boolean) => all(draw(), found)[0]!
  const view = () => part(classed('rc-viewport'))
  const reader = () => part((props) => props.material?.id === 'm1' && 'onStartMove' in props)
  const card = () => part((props) => props.annotation?.id === 'a1')

  /** Goes through the page as in a browser: the gestures of the canvas, the viewport, the part itself, and the viewport again. Tells whether nothing stopped it. */
  const send = (type: 'PointerDown' | 'MouseDown' | 'Click', fields: object, { in: names, on, stops, box }: Spot) => {
    const target = Object.assign(box ?? {}, { closest: (selector: string) => (names.some((name) => `, ${selector}, `.includes(`, ${name}, `)) ? target : null) })
    const native = Object.assign(new Event(type.toLowerCase(), { cancelable: true }), fields)
    page.dispatchEvent(Object.defineProperty(native, 'target', { value: target }))
    let [through, prevented] = [!native.cancelBubble, native.defaultPrevented]
    const event = { ...fields, target, currentTarget: viewport, preventDefault() { prevented = true }, stopPropagation() { through = false } }
    if (through) view()[`on${type}Capture`](event)
    if (through) on?.(event)
    if (through && !stops) view()[`on${type}`]?.(event)
    if (type !== 'PointerDown') assert.equal(prevented, !through, 'handlers and links get the same clicks')
    return through
  }
  let pointerType = 'touch'
  const pointer = (type: string, pointerId: number, clientX = 0, clientY = 0) => {
    page.dispatchEvent(Object.assign(new Event(type), { pointerType, pointerId, clientX, clientY }))
  }
  const settle = () => new Promise((done) => { setImmediate(done) })
  draw()
  // The first snapshot arrives.
  await settle()
  return {
    sent, part, reader, card, attributes, settle,
    /** The server shows the card there, and the reader where it was or there. */
    async show(card: object, reader?: object) {
      tell({ card: { pinned: true, ...card }, ...(reader && { reader: { pinned: true, ...reader } }) })
      await settle()
    },
    /** From now on the server refuses every change. */
    refuse: () => { refusal = new Error('No.') },
    title: { in: ['.rc-reader-header'], on: (event) => reader().onStartMove('m1', event) } satisfies Spot,
    edge: { in: ['.rc-reader-resize'], on: (event) => reader().onStartResize('m1', event) } satisfies Spot,
    cardTitle: { in: ['.rc-annotation-node', FINGER_HANDLES], on: (event) => card().onStartMove('a1', event) } satisfies Spot,
    cardEdge: { in: ['.rc-annotation-node', FINGER_HANDLES], on: (event) => card().onStartResize('a1', event, 'width') } satisfies Spot,
    down: (id: number, x: number, y: number, spot = EMPTY) => send('PointerDown', {
      pointerType, pointerId: id, clientX: x, clientY: y, isPrimary: id === 1, button: 0, shiftKey: false,
    }, spot),
    move: (id: number, x: number, y: number) => pointer('pointermove', id, x, y),
    up: (id: number) => pointer('pointerup', id),
    cancel: (id: number) => pointer('pointercancel', id),
    /** The press of the mouse that comes before a click is what gives a field the focus. */
    click: (spot = EMPTY, detail = 1) => {
      const pressed = send('MouseDown', { detail }, { in: spot.in })
      assert.equal(send('Click', { detail }, spot), pressed)
      return pressed
    },
    select: (...lines: readonly object[]) => { selection = { type: 'Range', getRangeAt: () => ({ getClientRects: () => lines }) } },
    /** What moves from now on. */
    take: (next: 'mouse' | 'touch') => { pointerType = next },
    camera: () => part(classed('rc-world')).style.transform.replaceAll(/translate3d|px|scale|[(),]/g, '').split(' ').map(Number),
  }
}

test('a finger drags a reader by its title to the front, and the click that comes of it does nothing', async () => {
  const canvas = await openCanvas()
  for (const spot of [canvas.title, canvas.edge]) {
    canvas.down(1, 100, 100, spot)
    canvas.move(1, 107, 100)
    canvas.up(1)
  }
  assert.deepEqual([canvas.sent, canvas.click(canvas.title)], [[], true], 'a tap is never quite still')
  assert.equal(canvas.reader().front, true)

  canvas.down(1, 100, 100, canvas.title)
  canvas.move(1, 100, 110)
  canvas.up(2)
  canvas.move(1, 105, 112)
  canvas.move(2, 500, 500)
  canvas.up(1)
  assert.deepEqual([canvas.sent, canvas.camera()], [[{ kind: 'moveMaterial', materialId: 'm1', x: 5, y: 12 }], [0, 0, 0, 1]])
  assert.deepEqual([canvas.click(canvas.title), canvas.click(canvas.title, 0)], [false, true], 'only a key or a script still clicks')
  canvas.down(1, 500, 10, { in: ['.rc-hud-cluster'] })
  assert.equal(canvas.click({ in: ['.rc-hud-cluster'] }), true, 'the next tap is a new one')
})

test('a finger on an end of the selection moves no title that is under it, draws no frame, and still taps', async () => {
  const canvas = await openCanvas()
  canvas.select({ left: 110, right: 150, top: 40, bottom: 60 })
  const drag = (spot: Spot) => {
    canvas.down(1, 110, 20, spot)
    canvas.move(1, 110, 30)
    canvas.move(1, 110, 50)
    canvas.up(1)
    return [canvas.sent.splice(0).length, canvas.camera(), canvas.click(spot)]
  }
  assert.deepEqual(drag(canvas.title), [0, [0, 0, 0, 1], true])
  canvas.take('mouse')
  assert.deepEqual(drag({ ...canvas.title, in: ['.rc-reader-frame'] }), [1, [0, 0, 0, 1], true], 'a mouse takes no handles')
  canvas.take('touch')
  canvas.part((props) => 'aria-pressed' in props).onClick()
  assert.deepEqual(drag(canvas.title), [0, [0, 0, 0, 1], true], 'a frame would cost the tap its click')
  for (const names of [['.rc-reader-header', '.rc-world :is(a, button)'], ['.rc-reader-frame']]) {
    assert.equal(canvas.down(1, 110, 20, { in: names, stops: true }), true, 'what a finger does not drag still gets its press')
    canvas.up(1)
  }
})

test('a finger widens a reader or a card at its edge, and not by a tap or a drag that the system calls off', async () => {
  const canvas = await openCanvas()
  const drag = (spot: Spot, ...path: readonly number[]) => {
    canvas.down(1, 700, 10, spot)
    for (const x of path) canvas.move(1, x, 10)
  }
  const lift = (spot: Spot) => { canvas.up(1); return [canvas.sent.splice(0), canvas.click(spot)] as const }
  drag(canvas.edge, 720, 703)
  assert.deepEqual(lift(canvas.edge), [[{ kind: 'resizeMaterial', materialId: 'm1', width: 683, height: 880 }], false])
  drag(canvas.cardEdge, 707)
  assert.deepEqual(lift(canvas.cardEdge), [[], true])
  drag(canvas.cardEdge, 800)
  const [[resized], clicks] = lift(canvas.cardEdge)
  assert.deepEqual([resized?.kind, clicks], ['resizeAnnotation', false])

  for (const spot of [canvas.title, canvas.edge, canvas.cardTitle, canvas.cardEdge]) {
    drag(spot, 800, 900)
    canvas.cancel(1)
    assert.deepEqual(canvas.sent, [])
  }
})

test('a mouse drags sooner, and its clicks are its own', async () => {
  const canvas = await openCanvas()
  canvas.take('mouse')
  canvas.card().onFocus('a1')
  canvas.down(1, 1100, 10, { ...canvas.cardTitle, in: ['.rc-annotation-node'] })
  canvas.move(1, 1100, 15)
  canvas.up(1)
  assert.deepEqual([canvas.sent, canvas.camera()], [[{ kind: 'moveAnnotation', id: 'a1', x: 1000, y: 5 }], [0, 0, 0, 1]])
  // The click after a drag from one part to another goes to what is around both.
  assert.deepEqual([canvas.click(), canvas.card().focused], [true, true])
  canvas.down(1, 500, 500)
  assert.equal(canvas.card().focused, false, 'its press on the empty canvas clears the focus')
})

test('a card stays where people drop it until the server shows it there, or anything newer', async () => {
  const { card, cardTitle, down, move, part, refuse, settle, show, take, up } = await openCanvas()
  take('mouse')
  const at = () => [card().x, card().y]
  const drag = async (dx: number) => {
    down(1, 0, 0, cardTitle)
    move(1, dx, 0)
    up(1)
    const shown = at()
    await settle()
    return shown
  }
  assert.deepEqual(await drag(100), [1100, 0])
  await show({ x: 1000, y: 0 })
  assert.deepEqual(at(), [1100, 0], 'what was on its way before says nothing about it')
  assert.deepEqual(await drag(100), [1200, 0])
  await show({ x: 1100, y: 0 })
  assert.deepEqual(at(), [1200, 0], 'the first change has arrived, and the second has not')
  await show({ x: 1200, y: 0 })
  await show({ x: 500, y: 50 })
  assert.deepEqual(at(), [500, 50], 'nothing holds it any more')

  // The server only tells its latest state. What somebody did to the card a moment later is all that arrives.
  await drag(100)
  await show({ x: 300, y: 30 })
  assert.deepEqual(at(), [300, 30])
  await drag(100)
  part((props) => props['aria-label'] === 'Undo').onClick()
  assert.deepEqual(at(), [300, 30])
  await settle()
  await show({ x: 300, y: 30 })
  await show({ x: 310, y: 30 })
  assert.deepEqual(at(), [310, 30])

  refuse()
  assert.deepEqual([await drag(100), at()], [[410, 30], [310, 30]])
})

test('a reader stays where people drop it as well, and both keep the size that they give them', async () => {
  const { card, cardEdge, down, edge, move, part, reader, show, take, title, up } = await openCanvas()
  take('mouse')
  const drag = (spot: Spot, dx: number) => {
    down(1, 0, 0, spot)
    move(1, dx, 0)
    up(1)
  }
  const shown = () => [reader().x, reader().width, card().width]
  drag({ ...edge, in: ['.rc-reader-frame'] }, 100)
  drag(cardEdge, 50)
  const width = shown()[2]
  drag({ ...title, in: ['.rc-reader-frame'] }, 30)
  assert.deepEqual([shown(), width > 50], [[30, 780, width], true])
  await show({ x: 1000, y: 0, width }, { x: 30, y: 0, width: 780, height: 880 })
  await show({ x: 1000, y: 0, width: 400 }, { x: 5, y: 0, width: 700, height: 880 })
  assert.deepEqual(shown(), [5, 700, 400], 'nothing holds them any more')
  part((props) => props['aria-label'] === 'Undo').onClick()
  assert.equal(reader().x, 5, 'what is not on its way waits for the server')
})

test('a second finger drops what the first one drags', async () => {
  const canvas = await openCanvas()
  canvas.down(1, 1100, 0, canvas.cardTitle)
  canvas.move(1, 1100, 10)
  canvas.move(1, 1100, 20)
  assert.deepEqual(canvas.camera(), [0, 0, 0, 1])
  canvas.down(2, 1200, 20)
  canvas.move(2, 1150, 20)
  canvas.up(2)
  canvas.up(1)
  assert.deepEqual([canvas.sent, canvas.camera().at(-1)], [[], 0.5])
})

test('fingers on a picture that is open above the canvas leave the canvas alone', async () => {
  const { camera, down, move } = await openCanvas()
  const [before, picture] = [camera(), { in: ['dialog'] }]
  assert.deepEqual([down(1, 100, 100, picture), down(2, 200, 100, picture)], [true, true])
  move(1, 100, 300)
  move(2, 500, 300)
  assert.deepEqual(camera(), before)
})

test('from afar titles are there for a mouse only, and a finger scrolls nothing', async () => {
  const canvas = await openCanvas()
  /** Pinches to a part of the zoom, and tells what the canvas says then. */
  const pinchTo = (part: number) => {
    canvas.down(1, 0, 0)
    canvas.down(2, 100, 0)
    canvas.move(2, 100 * part, 0)
    canvas.up(2)
    canvas.up(1)
    return canvas.part((props) => 'data-far' in props)['data-far']
  }
  assert.deepEqual([pinchTo(0.5), pinchTo(0.99)], [undefined, true])
  canvas.take('mouse')
  canvas.move(1, 0, 0)
  assert.equal(canvas.attributes.has('data-mouse'), true, 'they are back before a mouse presses them')
  canvas.take('touch')
  const box = { scrollTop: 0, scrollHeight: 300, clientHeight: 100, contains: () => true, scrollTo() { assert.fail('there is nothing to read from afar') } }
  const [, before] = canvas.camera()
  // The handles of this selection are as small as the canvas, so they do not reach the finger.
  canvas.select({ left: 500, right: 600, top: 530, bottom: 540 })
  canvas.down(1, 500, 500, { in: ['.rc-reader-body'], box })
  assert.equal(canvas.attributes.has('data-mouse'), false)
  canvas.move(1, 500, 490)
  canvas.move(1, 500, 470)
  assert.equal(Math.round(canvas.camera()[1]! - before!), -20)
})

test('in selection mode a finger draws a frame, and the click that comes of a short one does not undo it', async () => {
  const canvas = await openCanvas()
  const card = { in: ['.rc-annotation-node'], on: ({ detail }) => { if (detail) canvas.card().onSelectToggle('a1') } } satisfies Spot
  canvas.part((props) => 'aria-pressed' in props).onClick()
  canvas.down(1, 1010, 10, card)
  canvas.move(1, 1010, 22)
  canvas.move(1, 1010, 24)
  canvas.up(1)
  assert.deepEqual([canvas.card().selected, canvas.camera()], [true, [0, 0, 0, 1]])
  canvas.click(card)
  assert.equal(canvas.card().selected, true)

  canvas.down(1, 1010, 10, card)
  canvas.move(1, 1010, 17)
  canvas.up(1)
  canvas.click(card)
  assert.equal(canvas.card().selected, false, 'a tap still toggles')

  // The buttons of a card keep the press to themselves.
  canvas.down(1, 1010, 10, { in: ['.rc-annotation-node', 'button'], stops: true })
  canvas.move(1, 1010, 22)
  canvas.move(1, 1010, 24)
  canvas.up(1)
  assert.deepEqual([canvas.card().selected, canvas.click({ in: ['button'] })], [true, false])

  // The edge of a reader begins a drag of its own.
  canvas.card().onSelectToggle('a1')
  canvas.down(1, 680, 10, canvas.edge)
  canvas.move(1, 1010, 22)
  canvas.move(1, 1010, 24)
  canvas.up(1)
  assert.deepEqual([canvas.card().selected, canvas.sent], [true, []])

  for (const spot of [{ in: ['.rc-hud-cluster'] }, { in: ['.rc-region-capture'] }]) {
    canvas.down(1, 1010, 10, spot)
    canvas.move(1, 1010, 22)
    canvas.up(1)
    assert.equal(canvas.click(spot), true, 'a slip on something else draws nothing')
  }
})

test('in selection mode a mouse draws a frame from anything but buttons and panels', async () => {
  const canvas = await openCanvas()
  canvas.take('mouse')
  canvas.part((props) => 'aria-pressed' in props).onClick()
  const frame = (spot: Spot) => {
    canvas.down(1, 990, 0, spot)
    canvas.move(1, 1010, 10)
    canvas.up(1)
    return canvas.card().selected
  }
  assert.deepEqual([frame({ in: ['button'] }), frame({ in: ['.rc-banner'] }), frame({ in: ['.rc-reader-frame'] })], [false, false, true])
})

test('a finger that taps the empty canvas clears the focus, and one that pans or uses the controls does not', async () => {
  const { FINGER_HANDLES } = await bundled
  const canvas = await openCanvas()
  const swipe = (spot: Spot) => {
    canvas.down(1, 500, 500, spot)
    canvas.move(1, 500, 510)
    canvas.move(1, 500, 530)
    canvas.up(1)
    canvas.click(spot)
    return [...canvas.camera(), canvas.card().focused]
  }
  canvas.card().onFocus('a1')
  assert.deepEqual(swipe(EMPTY), [0, 20, 0, 1, true])
  assert.deepEqual(swipe({ in: ['.rc-hud-cluster'] }), [0, 20, 0, 1, true])
  for (const name of ['.rc-region-capture', '.rc-reader-resize']) assert.deepEqual(swipe({ in: ['.rc-reader-frame', name] }), [0, 20, 0, 1, true])
  const pans = ['.rc-world :is(a, button)', '.rc-version-stepper', '.rc-node-actions', '.rc-reader-actions']
    .map((name) => swipe({ in: [FINGER_HANDLES, name], stops: true })[1])
  assert.deepEqual(pans, [40, 60, 80, 100], 'the buttons in a title are no handles, nor is what lies between them')
  assert.deepEqual(swipe({ in: ['.rc-inline-composer'] }), [0, 120, 0, 1, true], 'the reply composer lies on the canvas')
  const tap = (spot: Spot) => {
    canvas.down(1, 500, 500, spot)
    canvas.up(1)
    canvas.click(spot)
    return canvas.card().focused
  }
  assert.deepEqual([tap({ in: ['.rc-inline-composer'] }), tap(EMPTY)], [true, false])
})

test('a finger scrolls the text of a reader, a list of replies, and an editor, but not a card without focus', async () => {
  const canvas = await openCanvas()
  const swipe = (name: string) => {
    const box = { scrollTop: 0, scrollHeight: 300, clientHeight: 100, contains: () => true, scrollTo({ top }: { top: number }) { box.scrollTop = top } }
    canvas.down(1, 500, 500, { in: [name], box })
    canvas.move(1, 500, 490)
    canvas.move(1, 500, 470)
    canvas.up(1)
    return [box.scrollTop, canvas.camera()[1]]
  }
  const focused = '.rc-annotation-node:is([data-focused="true"], :has([data-focused="true"]))'
  for (const name of [focused, '.rc-reader-body', '.rc-reply-picker', 'textarea']) assert.deepEqual(swipe(name), [20, 0])
  assert.deepEqual(swipe('.rc-annotation-node'), [0, -20])
})

test('a card does not stay lit after a tap, although the pointer of a tap enters the card', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const canvas = await openCanvas()
  canvas.card().onHover('a1')
  canvas.card().onFocus('a1')
  assert.equal(canvas.card().lineageState, 'active')
  t.mock.timers.tick(50)
  canvas.card().onHover(null)
  canvas.down(1, 500, 500)
  canvas.up(1)
  canvas.click()
  t.mock.timers.tick(100)
  assert.equal(canvas.card().lineageState, 'normal')
})

test('a finger holds a card at its title and its edges once it has the focus, and nowhere in its editor', async () => {
  const { AnnotationNode, FINGER_HANDLES, mount } = await bundled
  const card = (await openCanvas()).card()
  const [, around, parts, except] = /^(\S+) :is\((.+)\):not\((\S+) \*\)$/.exec(FINGER_HANDLES)!
  const handles = ({ props, ...tree }: El) => (matches(props, around!) && !matches(props, except!)
    ? all({ ...tree, props }, (inner) => parts!.split(', ').some((part) => matches(inner, part))) : []).map(({ className }) => className)
  assert.deepEqual(handles(mount(AnnotationNode, card)()), [])

  let editors: readonly string[] = []
  const draw = mount(AnnotationNode, {
    ...card, focused: true, onOpenEditor: (id: string) => { editors = [...editors, id]; return () => { editors = editors.slice(1) } },
  })
  assert.deepEqual(handles(draw()), ['rc-node-header', 'rc-annotation-resize-width', 'rc-annotation-resize-height', 'rc-annotation-resize'])
  all(draw(), (props) => props['aria-label'] === 'Edit')[0]!.onClick()
  assert.equal(all(draw(), classed('rc-node-editor')).length, 1)
  assert.deepEqual([handles(draw()), editors], [[], ['a1']])
  all(draw(), classed('rc-textarea'))[0]!.onKeyDown({ key: 'Escape', preventDefault() {} })
  assert.deepEqual([all(draw(), classed('rc-node-editor')).length, editors], [0, []])
})

test('a second finger drops the region that the first one draws, and the next finger draws again', async () => {
  const { RegionCapture, mount } = await bundled
  const page = openPage()
  const regions: object[] = []
  const draw = mount(RegionCapture, { t: createTranslator('en'), instructions: 'help', onAdd: (rect: object) => regions.push(rect), cancel() {} })
  const board = { focus() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) }
  const finger = (step: 'Down' | 'Move' | 'Up', pointerId: number, at: number) => {
    const event = { pointerId, isPrimary: pointerId === 1, button: 0, clientX: at, clientY: at, currentTarget: board, preventDefault() {}, stopPropagation() {} }
    page.dispatchEvent(Object.assign(new Event(`pointer${step.toLowerCase()}`), { pointerId, isPrimary: event.isPrimary }))
    draw().props[`onPointer${step}`](event)
    return [all(draw(), classed('rc-region-preview')).length, regions.length]
  }
  finger('Down', 1, 0)
  assert.deepEqual(finger('Move', 1, 50), [1, 0])
  assert.deepEqual(finger('Down', 2, 90), [0, 0])
  finger('Move', 1, 75)
  assert.deepEqual(finger('Up', 1, 75), [0, 0])

  finger('Down', 1, 0)
  finger('Up', 1, 50)
  assert.deepEqual(regions, [{ x: 0, y: 0, width: 0.5, height: 0.5 }])
})

test('the button of a selection stands right above it, or on a phone clear of the menu there, and on the screen', async () => {
  const { selectionFabCoords } = await bundled
  const zoom = 0.5
  const rect = (left: number, top: number, width: number, height: number) => ({
    getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height }),
  })
  /** Where the button of a selection comes on a canvas of 400 by 700 pixels, over a text that begins left of it. The zoom controls begin at 552, and hints at `hint`. */
  const place = (coarse: boolean, left: number, top: number, { height = 10, mouse = false, hint = 544 } = {}) => {
    Object.assign(openPage(), { matchMedia: () => ({ matches: coarse }) })
    const docks: Record<string, object> = { '.rc-viewport-dock': rect(240, 552, 180, 36), '.rc-bottom-dock': rect(54, hint, 370, 44) }
    const viewport = { ...rect(40, 30, 400, 700), querySelectorAll: (names: string) => names.split(', ').map((name) => docks[name]) }
    const closest = (selector: string) => (mouse && selector.includes(':not([data-mouse])') ? null : viewport)
    const text = { ...rect(-200, 0, 800, 2000), offsetWidth: 800 / zoom, offsetHeight: 2000 / zoom, closest }
    const at = selectionFabCoords(rect(left, top, 50, height), text)
    return [at.left * zoom - 200, at.top * zoom]
  }
  assert.deepEqual([place(false, 60, 200), place(true, 60, 200, { mouse: true })], [[60, 200 - 32], [60, 200 - 32]], 'the mouse of a tablet included')
  assert.deepEqual([place(false, 60, 30), place(false, 590, 200)], [[60, 40 + 6], [600 - 96, 200 - 32]], 'below it at the top of a reader, and never past its edge')
  assert.deepEqual(place(true, 60, 240), [60, 250 + 68])
  assert.deepEqual([place(true, -150, 200)[0], place(true, 390, 200)[0]], [48, 312])
  assert.deepEqual(place(true, 60, 500), [60, 500 - 68 - 28], 'above, when there is no room below')
  assert.deepEqual([place(true, 60, 650), place(true, 60, 650, { hint: 690 })], [[60, 508], [60, 516]], 'and never under the docks')
  assert.deepEqual(place(true, 60, 650, { hint: 90 }), [60, 86], 'unless they leave no room below the bar at the top')
  assert.deepEqual(place(true, 60, 210, { height: 400 }), [60, 508], 'on the text, when the only room above is under the bar at the top')
})

/** A paper as PDF.js opens it. Each page has its text in chunks, or an error in place of them. */
const paper = (...pages: readonly (readonly object[][] | Error)[]) => ({
  numPages: pages.length, getOutline: async () => [],
  getPage: async (page: number) => {
    const chunks = pages[page - 1]!
    if (chunks instanceof Error) throw chunks
    const stream = () => new ReadableStream({ start(to) { for (const items of chunks) to.enqueue({ items }); to.close() } })
    // As in Safari, the stream can be read but not iterated.
    return { getViewport: () => ({ width: 600, height: 800 }), streamTextContent: () => Object.assign(stream(), { [Symbol.asyncIterator]: undefined }) }
  },
})

/** A reader that has opened a paper, or got an error in place of it, with as much of PDF.js as that takes. */
async function openPaper(document: object) {
  const { PdfViewer, ReaderToolbar, mount } = await bundled
  // Nobody types here, so the search need not wait for a pause.
  Object.assign(openPage(), { setTimeout: setImmediate, clearTimeout: clearImmediate })
  Object.assign(globalThis, { Worker: class { addEventListener() {} } })
  // All readers share the PDF.js that the first one loads, so the paper takes the place of its bytes.
  URL.createObjectURL = () => `data:text/javascript,${encodeURIComponent(`
    const open = async (paper) => { if (paper instanceof Error) throw paper; return paper }
    export const getDocument = ({ data }) => ({ promise: open(data), destroy: async () => {} }), PDFWorker = { create() {} }
  `)}`
  const t = createTranslator('en')
  let toolbar: any
  const draw = mount(PdfViewer, {
    t, material: { id: 'm1', bytes: 1 }, bytes: { slice: () => document }, readerX: 0, readerY: 0, readerWidth: 680, headerHeight: 0,
    camera: null, viewportSize: null, annotations: [], focusedAnnotationId: null, selectedIds: new Set(), lineageActiveIds: null, pulsedAnnotationId: null,
    focusRequest: null, readPdfAsset: async () => '', onReportBodyGeometry() {}, onPanToWorldRect() {}, onToolbarState(state: object) { toolbar = state },
  })
  for (let i = 0; i < 500 && draw().props.role === 'status'; i++) await new Promise((done) => setTimeout(done, 5))
  /** Types into the search field, and tells what stands beside it then. */
  const search = async (words: string) => {
    toolbar.setSearchOpen(true)
    toolbar.setSearchQuery(words)
    draw()
    await new Promise(setImmediate)
    draw()
    return all(mount(ReaderToolbar, { state: toolbar, t })(), (props) => /rc-search-status/.test(props.className))[0]!.children
  }
  return { draw, search }
}

test('the words of a page stay when a finger lifts, because Safari may select them only then', async () => {
  const { draw } = await openPaper(paper([]))
  const page = () => all(draw(), (props) => 'enableTextLayer' in props)[0]!
  const leave = (pointerType: string) => all(draw(), classed('rc-pdf-continuous'))[0]!.onPointerLeave({ pointerType })
  page().onPagePointerDown(1)
  leave('touch')
  assert.equal(page().enableTextLayer, true)
  leave('mouse')
  assert.equal(page().enableTextLayer, false)
})

test('a paper that cannot be opened says why', async () => {
  const { draw } = await openPaper(new Error('Invalid PDF structure.'))
  assert.equal(draw().props.children, 'Could not open material. (Invalid PDF structure.)')
})

test('a search finds words on every page, also where a stream cannot be iterated', async () => {
  const { search } = await openPaper(paper(
    [[{ str: 'Sparse', hasEOL: false }], [{ type: 'endMarkedContent' }, { str: 'atten-', hasEOL: true }], [{ str: 'tion', hasEOL: false }]],
    [[{ str: 'sparse attention', hasEOL: true }]],
  ))
  assert.deepEqual([await search('sparse attention'), await search('dense')], ['1/2', 'No matches'])
})

test('a search that cannot read a page does not say that the words are nowhere', async () => {
  const { search } = await openPaper(paper([[{ str: 'sparse', hasEOL: false }]], new Error('This page is damaged.')))
  assert.equal(await search('dense'), 'Search failed')
})

test('the marks of a document follow a wide table that scrolls under them', async () => {
  const { TextAndMarkdownViewer, mount } = await bundled
  openPage()
  let [left, scrollTable] = [50, () => {}]
  const ownerDocument = {
    addEventListener() {}, removeEventListener() {}, getSelection: () => null,
    createRange: () => ({ setStart() {}, setEnd() {}, getClientRects: () => [{ left, top: 10, width: 40, height: 10 }] }),
  }
  const surface = {
    ownerDocument, offsetWidth: 100, offsetHeight: 100, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    // The event does not bubble, so only a capturing listener hears of the table inside.
    addEventListener: (_type: 'scroll', listener: () => void, capture = false) => { if (capture) scrollTable = listener }, removeEventListener() {},
  }
  const draw = mount(TextAndMarkdownViewer, {
    t: createTranslator('en'), material: { id: 'm1', format: 'markdown' }, text: 'a table', bodyRef: { current: null }, onToolbarState() {},
    annotations: [{ id: 'a1', text: 'A note', anchor: { kind: 'text', start: 2, end: 7, quote: 'table' } }], selectedIds: new Set(), lineageActiveIds: null,
  }, (tree: unknown) => {
    all(tree, classed('rc-markdown-surface'))[0]!.ref.current = surface
    all(tree, (props) => 'contentRef' in props)[0]!.contentRef.current = { ownerDocument, childNodes: [{ nodeType: 3, data: 'a table' }] }
  })
  const marks = () => all(draw(), classed('rc-highlight-rect')).map(({ style }) => [style.left, style.width])
  assert.deepEqual(marks(), [[50, 40]])
  // Nothing of a mark shows beside the reader, but it stays there for its edge and for a jump to it.
  for (const [to, mark] of [[-10, [0, 30]], [-60, [0, 0]], [80, [80, 20]], [120, [100, 0]]] as const) {
    left = to
    scrollTable()
    assert.deepEqual(marks(), [mark])
  }
})
