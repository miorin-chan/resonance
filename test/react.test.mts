import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { build, buildSync, type Plugin } from 'esbuild'
import { LABELS, createTranslator } from '../dist/core/index.js'

function findElements(root: any, pred: (el: any) => boolean, out: any[] = []): any[] {
  if (!root || typeof root !== 'object') return out
  if (Array.isArray(root)) {
    for (const item of root) findElements(item, pred, out)
    return out
  }
  if (pred(root)) out.push(root)
  if (root.props?.children !== undefined) findElements(root.props.children, pred, out)
  return out
}

const hasClass = (cls: string) => (el: any) =>
  typeof el?.props?.className === 'string' && el.props.className.split(/\s+/).includes(cls)

function makeTranslator(dict: Record<string, string>) {
  return (key: string, vars?: Record<string, string | number>) => {
    const template = dict[key] ?? key
    if (!vars) return template
    return template.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match))
  }
}

function stubReactPlugin(options?: { readonly overlayExpandedFlag?: boolean }): Plugin {
  const useStateLine = options?.overlayExpandedFlag
    ? 'export const useState = (init) => [globalThis.__overlayExpanded && init === false ? true : (typeof init === "function" ? init() : init), () => {}];'
    : 'export const useState = (init) => [typeof init === "function" ? init() : init, () => {}];'
  return {
    name: 'stub-react',
    setup(b) {
      b.onResolve({ filter: /^react(\/jsx-runtime)?$/ }, (args) => ({ path: args.path, namespace: 'stub-react' }))
      b.onLoad({ filter: /.*/, namespace: 'stub-react' }, (args) => ({
        contents: args.path === 'react'
          ? [
              'export const cloneElement = (el, extra) => ({ ...el, props: { ...(el?.props ?? {}), ...extra } });',
              'export const createContext = (val) => ({ _currentValue: val, Provider: (p) => p.children });',
              'export const memo = (fn) => fn;',
              'export const startTransition = (fn) => fn();',
              'export const useCallback = (fn) => fn;',
              'export const useContext = (ctx) => ctx._currentValue;',
              'export const useEffect = () => {};',
              'export const useId = () => "id";',
              'export const useLayoutEffect = () => {};',
              'export const useMemo = (fn) => fn();',
              'export const useRef = (init) => ({ current: init });',
              useStateLine,
              'export const useSyncExternalStore = (_sub, getSnap) => getSnap();',
            ].join('\n')
          : 'export const jsx = (type, props, key) => ({ type, props, key }); export const jsxs = jsx; export const Fragment = "Fragment";',
        loader: 'js',
      }))
    },
  }
}

test('canvas sources preserve Rules of Hooks, memoization, GPU transforms, CSS invariants, and component contracts', async () => {
  const pdfViewerSrc = readFileSync(resolve(import.meta.dirname, '../src/react/ReaderFrame.tsx'), 'utf8')
  const pdfStart = pdfViewerSrc.indexOf('function PdfViewer(')
  const pdfReturn = pdfViewerSrc.indexOf('if (!pdf || !layout) return', pdfStart)
  const pdfReturnEnd = pdfViewerSrc.indexOf('return (', pdfReturn)
  assert.ok(pdfStart > 0 && pdfReturn > pdfStart && pdfReturnEnd > pdfReturn)
  const afterEarlyReturn = pdfViewerSrc.slice(pdfReturn, pdfReturnEnd)
  assert.equal(
    /\buse(?:State|Effect|LayoutEffect|Memo|Callback|Ref|Id|ResonancePrimitives)\s*\(/.test(afterEarlyReturn),
    false,
    'PdfViewer must not call React hooks after conditional early returns (Rules of Hooks #310)',
  )
  assert.match(pdfViewerSrc, /export const ReaderFrame = memo\(/, 'ReaderFrame must remain memoized')

  const annotationNodeSrc = readFileSync(resolve(import.meta.dirname, '../src/react/AnnotationNode.tsx'), 'utf8')
  assert.equal(annotationNodeSrc.includes('allAnnotations'), false, 'AnnotationNode must not depend on the full annotations list')
  assert.equal(annotationNodeSrc.includes('<Tooltip'), false, 'AnnotationNode must use native title instead of Tooltip portals per card')

  const canvasSrc = readFileSync(resolve(import.meta.dirname, '../src/react/ResonanceCanvas.tsx'), 'utf8')
  const readerStart = canvasSrc.indexOf('<ReaderFrame')
  const readerEnd = canvasSrc.indexOf('/>', readerStart)
  assert.ok(readerStart > 0 && readerEnd > readerStart)
  const readerJsx = canvasSrc.slice(readerStart, readerEnd)
  assert.equal(/\bon[A-Z]\w*=\{(?:async )?\(/.test(readerJsx), false, 'ReaderFrame must receive stable memoized callbacks')
  assert.equal(canvasSrc.includes('querySelectorAll'), false, 'Camera frames must not querySelectorAll inside .rc-world')
  assert.equal(canvasSrc.includes('<style>{canvasStyles}</style>'), false, 'Canvas styles must be injected once instead of remounting an inline <style>')
  assert.match(canvasSrc, /handleHoverAnnotation[\s\S]*?cameraMovingRef\.current/, 'Canvas must suppress hover lineage updates during camera motion')
  assert.match(canvasSrc, /if \(!ready [^\n]*gestureRef\.current[^\n]*isPanning\(\)[^\n]*\) return\n\s*const attempts/, 'Cards must not move clear of a reader while a pointer drags a card or the canvas')

  for (const panel of ['ReaderToolbar.tsx', 'SelectionBar.tsx', 'AnnotationIndex.tsx', 'MaterialsBackupPanel.tsx']) {
    const src = readFileSync(resolve(import.meta.dirname, '../src/react', panel), 'utf8')
    assert.ok(src.includes('= memo('), `${panel} must be memoized`)
  }
  assert.ok(pdfViewerSrc.includes('shouldRenderPdfBitmap') && pdfViewerSrc.includes('shouldMountPdfTextLayer'))
  assert.equal(pdfViewerSrc.includes('disableFontFace: false'), true)
  assert.equal(pdfViewerSrc.includes('disableFontFace: true'), false)
  assert.equal(pdfViewerSrc.includes("scratch.getContext('2d', { alpha: false })"), false)
  assert.equal(pdfViewerSrc.includes('renderPriority={visibility.centerDistSq}'), false)
  assert.equal(pdfViewerSrc.includes('setRenderZoom'), false)
  assert.ok(pdfViewerSrc.includes('onCameraMoveStartSubscribe') && pdfViewerSrc.includes('pauseAndCancelActive'))
  assert.ok(pdfViewerSrc.includes('docNearViewport') && pdfViewerSrc.includes('handleDownloadOriginal'))

  const canvasStyleSrc = readFileSync(resolve(import.meta.dirname, '../src/react/canvas-style.ts'), 'utf8')
  assert.equal(canvasStyleSrc.includes('backdrop-filter'), false)
  assert.equal(canvasStyleSrc.includes("data-moving='true'"), false)
  const ruleBlock = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const suffix = selector.endsWith(',') ? '[^{]*\\{' : '\\s*\\{'
    const matches = [...canvasStyleSrc.matchAll(new RegExp(`(?:^|\\n)${escaped}${suffix}([^}]*)\\}`, 'g'))]
    assert.ok(matches.length > 0, `Missing CSS rule for ${selector}`)
    return matches.map((m) => m[1]).join('\n')
  }
  const zIndexOf = (selector: string): number => {
    const match = ruleBlock(selector).match(/\bz-index:\s*(\d+)\s*;/)
    assert.ok(match, `Missing z-index for ${selector}`)
    return Number(match[1])
  }
  assert.match(ruleBlock('.resonance-canvas .rc-edges-layer'), /\bpointer-events:\s*none\s*;/)
  assert.match(ruleBlock('.resonance-canvas .rc-reader-frame'), /\bcontain:\s*layout\s+style\s*;/)
  assert.match(ruleBlock('.resonance-canvas .rc-viewport'), /\btouch-action:\s*none\s*;/)
  assert.match(ruleBlock('.resonance-canvas .rc-world *'), /\btouch-action:\s*none\s*;/, 'A box that scrolls must not hand fingers back to the browser')
  const coarseRules = canvasStyleSrc.split('\n@media (pointer: coarse) {')[1] ?? ''
  assert.match(coarseRules, / :is\(input, textarea\) \{\s*font-size: 16px;/, 'Safari zooms the page into a smaller field')
  assert.match(coarseRules, /:not\(\[data-mouse\]\) \.rc-selection-fab \{\s*transform: scale\(calc\(1 \/ var\(--canvas-zoom, 1\)\)\);/, 'A button that grows with the canvas would leave the screen')
  const raised = Number(coarseRules.match(/:not\(\[data-mouse\], \[data-selecting\]\) \.rc-reader-frame:has\(\.rc-selection-fab\) \{\s*z-index: (\d+);/)?.[1])
  assert.ok(raised > zIndexOf(".resonance-canvas .rc-annotation-node[data-editing='true']"), 'A card below the reader must not hide the button')
  for (const rules of [
    coarseRules.match(/:not\(\[data-mouse\]\) :is\(\.rc-pdf-continuous, \.rc-pdf-text-layer\) \{([^}]*)\}/)?.[1] ?? '',
    coarseRules.match(/\[data-selecting\]:not\(\[data-mouse\]\) \.rc-reader-body \* \{([^}]*)\}/)?.[1] ?? '',
    ruleBlock('.resonance-canvas .rc-region-capture'),
  ]) assert.match(rules, /\buser-select: none;/, 'A finger that rests before it pans, or draws a frame or a region, would select what is there')
  assert.match(
    coarseRules, /\[data-selecting\]:not\(\[data-mouse\]\) \.rc-viewport :is\(a, img\) \{\s*-webkit-touch-callout: none;\s*-webkit-user-drag: none;/,
    'Where a finger rests and then draws a frame, Safari would open its menu for a link or an image, or drag it away',
  )
  assert.match(coarseRules, /\[data-selecting\]:not\(\[data-mouse\]\) \.rc-selection-fab \{\s*display: none;/, 'The button would lie in the way of the frame')
  const far = coarseRules.match(/\[data-far\]:not\(\[data-mouse\]\) \.rc-world :is\(([^{]*)\) \{\s*pointer-events: none;/)?.[1] ?? ''
  for (const part of [
    '.rc-node-header', '.rc-article-head', '.rc-reader-header', "[role='separator']",
    '.rc-annotation-node :is(a, button):not(.rc-node-editor *)', '.rc-markdown-surface-content :is(a, button)',
  ]) assert.ok(far.includes(part), `From afar, ${part} leaves fingers to the canvas`)
  assert.ok(
    zIndexOf('.resonance-canvas .rc-region-capture') > zIndexOf('.resonance-canvas .rc-highlights-overlay'),
    'A region can start on a highlight',
  )
  const worldZ = zIndexOf('.resonance-canvas .rc-world')
  const edgesZ = zIndexOf('.resonance-canvas .rc-edges-layer')
  const hudZ = zIndexOf('.resonance-canvas .rc-hud-bar')
  assert.ok(edgesZ > worldZ && edgesZ < hudZ)
  assert.match(ruleBlock('.resonance-canvas .rc-annotation-resize'), /\bcursor:\s*nwse-resize\s*;/)
  assert.match(ruleBlock('.resonance-canvas .rc-annotation-resize-width'), /\bcursor:\s*ew-resize\s*;/)
  assert.match(ruleBlock('.resonance-canvas .rc-annotation-resize-height'), /\bcursor:\s*ns-resize\s*;/)
  assert.match(ruleBlock(".resonance-canvas .rc-annotation-node[data-custom-height='true'] .rc-node-body"), /\boverflow-y:\s*auto\s*;/)
  assert.match(ruleBlock(".resonance-canvas .rc-annotation-node[data-soft-folded='true'] .rc-node-body"), /\bmax-block-size:\s*440px\s*;[\s\S]*\boverflow:\s*hidden\s*;/)
  assert.match(canvasSrc, /\.rc-annotation-node\[data-focused="true"\]\[data-custom-height="true"\] \.rc-node-body/)
  assert.equal(/target\?\.closest\(['"]\.rc-node-body['"]\)/.test(canvasSrc), false)

  const tidyStart = canvasSrc.indexOf('const handleTidyLayout = useCallback(')
  const tidyEnd = canvasSrc.indexOf('\n  const createdTurnSet =', tidyStart)
  assert.ok(tidyStart > 0 && tidyEnd > tidyStart)
  assert.equal(/\b(?:updateCamera|fitBoundsCamera|focusTopReadableCamera)\b/.test(canvasSrc.slice(tidyStart, tidyEnd)), false)

  assert.ok(canvasSrc.includes('focusMaterialNearest') && canvasSrc.includes('findUpstreamMaterialAnchorAnnotation'))
  const focusPaperStart = canvasSrc.indexOf('const handleFocusPaper = useCallback(')
  const focusPaperEnd = canvasSrc.indexOf('\n  const handleEditAnnotation =', focusPaperStart)
  assert.ok(focusPaperStart > 0 && focusPaperEnd > focusPaperStart)
  assert.equal(/\bfocusMaterialTop\b/.test(canvasSrc.slice(focusPaperStart, focusPaperEnd)), false)
  const jumpMatStart = canvasSrc.indexOf('const handleJumpMaterial = useCallback(')
  const jumpMatEnd = canvasSrc.indexOf('\n  const handleCloseBackupPanel =', jumpMatStart)
  assert.ok(jumpMatStart > 0 && jumpMatEnd > jumpMatStart)
  assert.equal(/\bfocusMaterialTop\b/.test(canvasSrc.slice(jumpMatStart, jumpMatEnd)), false)

  const indexSrc = readFileSync(resolve(import.meta.dirname, '../src/react/AnnotationIndex.tsx'), 'utf8')
  assert.match(indexSrc, /className="rc-index-jump"[^>]*title=\{jumpTooltip\}/)
  assert.match(pdfViewerSrc, /className="rc-anchor-chip"[\s\S]*?title=\{t\('jumpTo'/)

  const edgesIdx = canvasSrc.indexOf('<EdgesLayer')
  const readerIdx = canvasSrc.indexOf('<ReaderFrame')
  const annIdx = canvasSrc.indexOf('<AnnotationNode')
  const hudIdx = canvasSrc.indexOf('className="rc-hud-bar"')
  assert.ok(readerIdx > 0 && annIdx > readerIdx && edgesIdx > annIdx && hudIdx > edgesIdx)
  assert.ok(canvasSrc.includes('registerCardMeasureElement') && canvasSrc.includes('rc-reader-resize-ghost'))
  assert.equal(canvasStyleSrc.includes("data-kind='anchor'"), false)
  assert.match(ruleBlock('.resonance-canvas .rc-source-jump-btn'), /\bcursor:\s*pointer\s*;/)
  assert.ok(canvasSrc.includes('hiddenExpandedArticleAnnotationIds'))
  assert.ok(canvasSrc.includes('hiddenArticleAnnotationIdsRef.current.has(ann.id)'))

  const annEnd = canvasSrc.indexOf('/>', annIdx)
  assert.ok(annEnd > annIdx)
  const annNodeJsx = canvasSrc.slice(annIdx, annEnd)
  assert.equal(/\bon[A-Z]\w*=\{(?:async )?\(/.test(annNodeJsx), false)
  assert.match(annNodeJsx, /onStartResize=\{handleStartResizeAnnotation\}/)
  assert.match(annNodeJsx, /onResetSize=\{handleResetAnnotationSize\}/)

  const nodeBodyRule = ruleBlock('.resonance-canvas .rc-node-body')
  assert.match(nodeBodyRule, /\buser-select:\s*none\s*;/)
  assert.equal(/\buser-select:\s*text\s*;/.test(nodeBodyRule), false)
  assert.equal(/\bmax-block-size:\s*360px\b/.test(nodeBodyRule), false)
  assert.equal(/\boverflow-y:\s*auto\b/.test(nodeBodyRule), false)
  assert.equal(/className="rc-node-body[^"]*"[^>]*data-no-drag/.test(annotationNodeSrc), false)
  assert.equal(/className="rc-node-quote"[^>]*data-no-drag/.test(annotationNodeSrc), false)
  assert.match(annotationNodeSrc, /if\s*\(focused\s*&&\s*target\.closest\('\.rc-node-body,\s*\.rc-node-quote'\)\)\s*return/)
  assert.match(annotationNodeSrc, /sel\.removeAllRanges\(\)/)

  // AnnotationNode rendering with standalone defaultResonancePrimitives
  const nodeBundle = await build({
    entryPoints: [resolve(import.meta.dirname, '../src/react/AnnotationNode.tsx')],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    plugins: [stubReactPlugin()],
  })
  const { AnnotationNode, FINGER_HANDLES } = await import(`data:text/javascript;base64,${Buffer.from(nodeBundle.outputFiles[0]!.text).toString('base64')}`)
  const expandedMat = {
    id: 'm1', code: 'M1', name: 'paper.pdf', format: 'pdf', mediaType: 'application/pdf',
    bytes: 1024, presentation: 'expanded', articleAnnotationId: 'a-proxy',
    layout: { x: 0, y: 0, width: 680, height: 880, pinned: true },
  }
  const collapsedMat = { ...expandedMat, presentation: 'collapsed' }
  const nodeT = createTranslator('en')
  const baseNodeProps = {
    x: 0, y: 0, selected: false, focused: false, selecting: false, lineageState: 'normal', turnBadge: null, busy: false,
    getReplyOptions: () => [],
    onSelectToggle: () => {}, onFocus: () => {}, onJumpToAnnotation: () => {}, onHover: () => {},
    onStartMove: () => {}, onStartResize: () => {}, onResetSize: () => {}, onStartReply: () => {},
    onJumpToAnchor: () => {}, onExpandMaterial: async () => {}, onEdit: async () => {},
    onKeep: async () => {}, onDelete: async () => {}, onMeasureHeight: () => {},
    t: nodeT,
  }
  const articleNote = {
    id: 'a2', code: 'A2', author: 'model', revision: 1, pendingDeletion: false,
    text: 'Overall argument note', replyTo: [],
    anchor: { kind: 'article', materialId: 'm1' },
    createdAt: 1, updatedAt: 1, layout: { x: 0, y: 0, pinned: true },
  }
  const singleMatTree = AnnotationNode({ ...baseNodeProps, annotation: articleNote, material: expandedMat, replyTargets: [], showMaterialCode: false })
  assert.equal(findElements(singleMatTree, hasClass('rc-source-jump-btn')).length, 1)
  assert.equal(singleMatTree.props.style.width, 320)

  const tableTree = AnnotationNode({
    ...baseNodeProps,
    annotation: { ...articleNote, text: '| Metric | Base | New |\n| --- | --- | --- |\n| Speed | 10ms | 4ms |' },
    material: expandedMat,
    replyTargets: [],
  })
  assert.equal(tableTree.props.style.width, 540)

  const proxyTree = AnnotationNode({
    ...baseNodeProps,
    annotation: { ...articleNote, id: 'a-proxy', code: 'A1' },
    material: collapsedMat,
    replyTargets: [],
    inPlaceCount: 2,
    sourceTargetActive: true,
  })
  assert.equal(proxyTree.props['data-article'], true)
  assert.equal(findElements(proxyTree, hasClass('rc-article-head')).length, 1)

  const rendersMarkdownText = (el: { type: unknown; props: Record<string, unknown> }) =>
    typeof el.type === 'function' &&
    findElements(
      (el.type as (p: Record<string, unknown>) => unknown)(el.props),
      (child) => typeof child.type === 'function' && (child.type as { displayName?: string }).displayName === 'MarkdownText',
    ).length > 0

  const lodTree = AnnotationNode({ ...baseNodeProps, annotation: articleNote, material: expandedMat, replyTargets: [], lodCompact: true, measuredHeight: 240 })
  assert.equal(findElements(lodTree, rendersMarkdownText).length, 0)
  const focusedLodTree = AnnotationNode({ ...baseNodeProps, annotation: articleNote, material: expandedMat, replyTargets: [], lodCompact: true, focused: true, measuredHeight: 240 })
  assert.equal(findElements(focusedLodTree, rendersMarkdownText).length, 1)

  // A finger moves and resizes only the focused card, and moves it only by its title. A mouse takes any card anywhere.
  const taken = (pointerType: string, focused: boolean) => {
    const holds: string[] = []
    let part = ''
    const card = AnnotationNode({
      ...baseNodeProps, annotation: { ...articleNote, id: 'a-proxy' }, material: expandedMat, replyTargets: [], focused,
      onStartMove: () => holds.push(part),
      onStartResize: (_id: string, _event: unknown, axis: string) => holds.push(axis),
    })
    const closest = (selector: string) => (selector === FINGER_HANDLES
      ? card.props['data-focused'] === true && FINGER_HANDLES.includes(`.${part}`)
      : selector.split(', ').includes(`.${part}`))
    const press = { button: 0, shiftKey: false, pointerType, target: { closest }, stopPropagation() {}, preventDefault() {} }
    for (part of ['rc-node-header', 'rc-article-head', 'rc-node-body']) {
      assert.ok(findElements(card, hasClass(part)).length > 0)
      card.props.onPointerDown(press)
    }
    for (const handle of findElements(card, (el) => /\brc-annotation-resize/.test(el?.props?.className))) handle.props.onPointerDown(press)
    return holds
  }
  assert.deepEqual(taken('touch', false), [])
  assert.deepEqual(taken('touch', true), ['rc-node-header', 'rc-article-head', 'width', 'height', 'both'])
  assert.deepEqual(taken('mouse', false), ['rc-node-header', 'rc-article-head', 'rc-node-body', 'width', 'height', 'both'])
})

test('PdfBitmapCache, MaterialBytesCache, PriorityRenderQueue, and SharedPdfWorkerPool manage budgets and leases', async () => {
  const runtimeBundle = buildSync({
    entryPoints: [resolve(import.meta.dirname, '../src/react/pdf-runtime.ts')],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
  })
  const { MaterialBytesCache, PdfBitmapCache, PriorityRenderQueue, SharedPdfWorkerPool } = await import(
    `data:text/javascript;base64,${Buffer.from(runtimeBundle.outputFiles[0]!.text).toString('base64')}`,
  )

  const bytesCache = new MaterialBytesCache(10)
  bytesCache.set('m1:4:a', 'm1', new Uint8Array([1, 2, 3, 4]))
  bytesCache.set('m2:4:b', 'm2', new Uint8Array([5, 6, 7, 8]))
  assert.ok(bytesCache.get('m1:4:a'))
  bytesCache.set('m3:4:c', 'm3', new Uint8Array([9, 10, 11, 12]))
  assert.equal(bytesCache.get('m2:4:b'), undefined)
  bytesCache.deleteByMaterialId('m1')
  assert.equal(bytesCache.get('m1:4:a'), undefined)

  const closed: string[] = []
  const mkBmp = (name: string) => ({ close() { closed.push(name) } })
  const bmpCache = new PdfBitmapCache({ fullMaxBytes: 200, thumbMaxBytes: 100 })
  bmpCache.set('doc1:p1', { bitmap: mkBmp('p1'), width: 10, height: 2, zoom: 1, byteSize: 80 }, 'full')
  bmpCache.set('doc1:p2', { bitmap: mkBmp('p2'), width: 10, height: 2, zoom: 1, byteSize: 80 }, 'full')
  assert.ok(bmpCache.get('doc1:p1', 'full'))
  bmpCache.set('doc1:p3', { bitmap: mkBmp('p3'), width: 10, height: 2, zoom: 1, byteSize: 80 }, 'full')
  assert.deepEqual(closed, ['p2'])
  bmpCache.clearDoc('doc1')
  assert.equal(bmpCache.stats().fullCount, 0)

  let paused = true
  const queue = new PriorityRenderQueue({ concurrency: 1, isPaused: () => paused })
  const order: string[] = []
  const ac = new AbortController()
  const pFar = queue.enqueue(500).then((release: () => void) => { order.push('far'); release() })
  const pAbort = queue.enqueue(10, ac.signal)
  const pNear = queue.enqueue(5).then((release: () => void) => { order.push('near'); release() })
  ac.abort('cancelled')
  await assert.rejects(pAbort, /cancelled/)
  paused = false
  queue.notifyResume()
  await Promise.all([pFar, pNear])
  assert.deepEqual(order, ['near', 'far'])

  let createdWorkers = 0
  let disposedWorkers = 0
  const pool = new SharedPdfWorkerPool({
    idleMs: 30,
    createEntry: () => {
      const id = ++createdWorkers
      return {
        worker: { id } as any,
        onError: () => () => {},
        dispose() { disposedWorkers++ },
      }
    },
  })
  const lease1 = pool.acquire({} as any)
  const lease2 = pool.acquire({} as any)
  assert.equal(lease1.worker, lease2.worker)
  lease1.release()
  lease2.release()
  for (let i = 0; i < 20 && pool.hasWorker; i++) await new Promise((r) => setTimeout(r, 10))
  assert.equal(pool.hasWorker, false)
  assert.equal(disposedWorkers, 1)
})

test('createActivityStore isolates reasoning deltas and ActivityDrawer collapses cleanly', async () => {
  const bundle = await build({
    entryPoints: [
      resolve(import.meta.dirname, '../src/react/activity-store.ts'),
      resolve(import.meta.dirname, '../src/react/ResonanceOverlay.tsx'),
    ],
    outdir: 'out',
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    plugins: [stubReactPlugin({ overlayExpandedFlag: true })],
  })
  const storeOut = bundle.outputFiles.find((f) => f.path.endsWith('activity-store.js'))!
  const overlayOut = bundle.outputFiles.find((f) => f.path.endsWith('ResonanceOverlay.js'))!
  const { createActivityStore } = await import(`data:text/javascript;base64,${Buffer.from(storeOut.text).toString('base64')}`)
  const { ActivityDrawer } = await import(`data:text/javascript;base64,${Buffer.from(overlayOut.text).toString('base64')}`)

  const store = createActivityStore(20)
  let metaCalls = 0
  let summaryCalls = 0
  let reasoningCalls = 0
  store.subscribeMeta(() => { metaCalls++ })
  store.subscribeSummary(() => { summaryCalls++ })
  store.subscribeReasoning(() => { reasoningCalls++ })

  store.update({
    run: { kind: 'running', id: 'run-1' },
    reasoning: '',
    focus: { kind: 'thinking', annotationIds: [] },
    steps: [{ callId: 'c1', tool: 'read_material', status: 'done', detail: { kind: 'read-material', materialCode: 'M1', page: 3 }, materialId: 'm1', page: 3 }],
    turnCreatedIds: [],
    turnUpdatedIds: [],
  })
  store.applyReasoningDelta('run-1', 'Step 1: ')
  store.applyReasoningDelta('run-1', 'analyze M1 ')
  store.applyReasoningDelta('run-1', 'and tail trim')
  assert.equal(metaCalls, 1)
  assert.equal(summaryCalls, 2)
  assert.equal(reasoningCalls, 3)
  assert.equal(store.getReasoning().length, 20)

  const t = (k: string, params?: Record<string, string | number>) => (k === 'jumpTo' ? `Jump to ${params?.target}` : k)
  ;(globalThis as any).__overlayExpanded = false
  const collapsedTree = ActivityDrawer({ activityStore: store, dismissedRunId: null, onDismiss: () => {}, onStop: async () => {}, onJumpToTarget: () => {}, t })
  assert.equal(findElements(collapsedTree, hasClass('rc-activity-body')).length, 0)

  ;(globalThis as any).__overlayExpanded = true
  try {
    const expandedTree = ActivityDrawer({ activityStore: store, dismissedRunId: null, onDismiss: () => {}, onStop: async () => {}, onJumpToTarget: () => {}, t })
    assert.equal(findElements(expandedTree, hasClass('rc-activity-body')).length, 1)
    const stepButtons = findElements(expandedTree, hasClass('rc-step-jump'))
    assert.equal(stepButtons.length, 1)
    assert.equal(stepButtons[0].props.title, 'Jump to stepReadMaterialPage')
  } finally {
    delete (globalThis as any).__overlayExpanded
  }
})

test('MaterialsBackupPanel, ReaderToolbar, inline contexts, author colors, styles, KaTeX, and custom primitives work', async () => {
  const uiBundle = await build({
    entryPoints: [
      resolve(import.meta.dirname, '../src/react/MaterialsBackupPanel.tsx'),
      resolve(import.meta.dirname, '../src/react/ReaderToolbar.tsx'),
      resolve(import.meta.dirname, '../src/react/AnnotationNode.tsx'),
      resolve(import.meta.dirname, '../src/react/AnnotationIndex.tsx'),
      resolve(import.meta.dirname, '../src/react/ReaderFrame.tsx'),
      resolve(import.meta.dirname, '../src/react/canvas-style.ts'),
      resolve(import.meta.dirname, '../src/react/ResonanceCanvas.tsx'),
    ],
    outdir: 'out',
    splitting: false,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    plugins: [stubReactPlugin()],
  })
  const load = async (file: string) => {
    const out = uiBundle.outputFiles.find((f) => f.path.endsWith(file))!
    return import(`data:text/javascript;base64,${Buffer.from(out.text).toString('base64')}`)
  }
  const { MaterialsBackupPanel } = await load('MaterialsBackupPanel.js')
  const { ReaderToolbar } = await load('ReaderToolbar.js')
  const { AnnotationNode } = await load('AnnotationNode.js')
  const { AnnotationIndex } = await load('AnnotationIndex.js')
  const { ReaderFrame, collectRenderedMarkdownSegments } = await load('ReaderFrame.js')
  const { canvasStyles, ensureCanvasStyles, removeCanvasStyles } = await load('canvas-style.js')
  const { ResonanceCanvas } = await load('ResonanceCanvas.js')

  const t = (key: string, params?: Record<string, string | number>) => (key === 'jumpTo' ? `Jump to ${params?.target}` : key)
  const paper = { id: 'm1', code: 'M1', name: 'paper.pdf', format: 'pdf', mediaType: 'application/pdf', bytes: 2048, presentation: 'expanded', layout: { x: 0, y: 0, width: 680, height: 880, pinned: true } }
  const materialsPanel = (material: object) => MaterialsBackupPanel({
    materials: [material],
    materialJumpTooltips: new Map([['m1', 'Jump to M1 paper.pdf · A2 · p.3']]),
    busy: false, error: null,
    onBackup: async () => {}, onRemoveBackup: async () => {}, onJump: () => {}, onClose: () => {}, t,
  })
  const backupTree = materialsPanel({ ...paper, backupState: 'global' })
  assert.equal(findElements(backupTree, (el) => el.type?.displayName === 'Button').length, 2, 'One original, or all of them')
  assert.equal(findElements(materialsPanel(paper), (el) => el.type?.displayName === 'Button').length, 0, 'Originals that live in the workspace need no backup')
  const backupTooltips = findElements(backupTree, (el) => el.type?.displayName === 'Tooltip' && findElements(el.props.children, hasClass('rc-index-jump')).length > 0)
  assert.equal(backupTooltips.length, 1)
  assert.equal(backupTooltips[0].props.label, 'Jump to M1 paper.pdf · A2 · p.3')

  const toolbarTree = ReaderToolbar({
    state: { kind: 'markdown', materialId: 'm1', code: 'M1', name: 'notes.md', mode: 'rendered', setMode: () => {}, requestCollapse: () => {} },
    showMaterialName: true,
    onFocusPaper: () => {},
    t,
  })
  const paperTooltips = findElements(toolbarTree, (el) => el.type?.displayName === 'Tooltip' && findElements(el.props.children, hasClass('rc-toolbar-paper')).length > 0)
  assert.equal(paperTooltips.length, 1)
  assert.equal(paperTooltips[0].props.label, 'Jump to M1 notes.md')

  // A finger on a reader may only pan the canvas or move the reader, so the reader answers to a tap
  const answers: boolean[] = []
  const reader = ReaderFrame({
    material: { id: 'm1', code: 'M1', name: 'notes.md', format: 'markdown', mediaType: 'text/markdown', bytes: 8, presentation: 'expanded', layout: { x: 0, y: 0, width: 680, height: 880, pinned: true } },
    x: 0, y: 0, width: 680, height: 880, annotations: [], focusedAnnotationId: null, selectedIds: new Set(), lineageActiveIds: null,
    focusRequest: null, dim: false, camera: null, viewportSize: null, t,
    onInteract: (_id: string, clearFocus: boolean) => { answers.push(clearFocus) },
  })
  const touchReader = (pointerType: string, part: string, { stopped = false, detail = 1 } = {}) => {
    const target = { closest: (selector: string) => selector.split(', ').includes(part) }
    reader.props.onPointerDownCapture()
    if (!stopped) reader.props.onPointerDown({ pointerType, target })
    const pressed = answers.splice(0)
    reader.props.onClick({ target, detail })
    return [pressed, answers.splice(0)]
  }
  assert.deepEqual(touchReader('touch', '.rc-reader-body'), [[], [true]])
  assert.deepEqual(touchReader('touch', '.rc-reader-header'), [[], [true]], 'the title may start a pinch or a drag')
  assert.deepEqual(touchReader('touch', '.rc-reader-actions', { stopped: true }), [[], []], 'buttons keep their taps to themselves')
  assert.deepEqual(touchReader('touch', '.rc-reader-body', { detail: 0 }), [[], []], 'the click of a key is not the tap that a finger still owes')
  assert.deepEqual(touchReader('mouse', '.rc-reader-body'), [[true], []])
  assert.deepEqual(touchReader('mouse', '.rc-text-mark'), [[false], []], 'a press on a highlight leaves the focus to its click')

  // Multi-version stepper & inline contexts
  const tEn = makeTranslator(LABELS.en)
  const selectedCalls: Array<[string, number, number]> = []
  const multiVersions = [
    { version: 1, author: 'user', text: 'v1 note', replyTo: [], anchor: null, createdAt: 1 },
    { version: 2, author: 'model', text: '$$E = mc^2$$', replyTo: [], anchor: null, createdAt: 2, turn: 1 },
  ]
  const v2Ann = {
    id: 'a1', code: 'A1', author: 'model', revision: 2, activeVersion: 2, pendingDeletion: false,
    text: multiVersions[1]!.text, replyTo: [], anchor: null, createdAt: 1, updatedAt: 2,
    versions: multiVersions, layout: { x: 0, y: 0, pinned: true },
  }
  const v2Tree = AnnotationNode({
    annotation: v2Ann,
    x: 0, y: 0, selected: false, focused: false, selecting: false, lineageState: 'normal', turnBadge: null, busy: false,
    material: undefined, replyTargets: [], getReplyOptions: () => [],
    onSelectToggle: () => {}, onFocus: () => {}, onJumpToAnnotation: () => {}, onHover: () => {},
    onStartMove: () => {}, onStartResize: () => {}, onResetSize: () => {}, onStartReply: () => {},
    onJumpToAnchor: () => {}, onExpandMaterial: async () => {}, onEdit: async () => {},
    onSelectVersion: async (id: string, rev: number, ver: number) => { selectedCalls.push([id, rev, ver]) },
    onKeep: async () => {}, onDelete: async () => {}, onMeasureHeight: () => {},
    t: tEn,
  })
  assert.equal(findElements(v2Tree, hasClass('rc-version-label'))[0].props.children, 'v2/2')
  const stepBtns = findElements(v2Tree, hasClass('rc-version-step-btn'))
  stepBtns[0].props.onClick({ stopPropagation() {} })
  assert.deepEqual(selectedCalls, [['a1', 2, 1]])

  const indexTree = AnnotationIndex({
    annotations: [v2Ann],
    materialsById: new Map(),
    selectedIds: new Set(),
    focusedId: null,
    turnIds: new Set(),
    inlinedIds: new Set(['a1']),
    inlinedHostCounts: new Map([['a1', 2]]),
    onToggleSelect: () => {}, onSelectMany: () => {}, onDeselectMany: () => {},
    onJump: () => {}, onPopOutInline: () => {}, onClose: () => {}, t: tEn,
  })
  assert.equal(findElements(indexTree, hasClass('rc-inline-badge'))[0].props.children, 'Inlined ×2')

  // KaTeX TeX annotation projection
  const textNode = (data: string) => ({ nodeType: 3, data })
  const elemNode = (nodeName: string, classes: string[], childNodes: any[], attrs: Record<string, string> = {}, textContent?: string) => ({
    nodeType: 1, nodeName, textContent: textContent ?? null, childNodes,
    classList: { contains: (c: string) => classes.includes(c) },
    getAttribute: (name: string) => attrs[name] ?? null,
  })
  const inlineKatex = elemNode('SPAN', ['katex'], [
    elemNode('SPAN', ['katex-mathml'], [elemNode('ANNOTATION', [], [], { encoding: 'application/x-tex' }, 'E = mc^2')]),
    elemNode('SPAN', ['katex-html'], [textNode('E=mc2')]),
  ])
  const projected = collectRenderedMarkdownSegments(elemNode('DIV', [], [elemNode('P', [], [textNode('Since '), inlineKatex])]))
  assert.equal(projected.full, 'Since $E = mc^2$')

  assert.match(canvasStyles, /\.resonance-canvas \{[^}]*\bdirection: ltr;/, 'the camera counts from the left on every page')
  assert.match(canvasStyles, /\bdisplay: revert;[^]*\.resonance-canvas \[hidden\] \{\n  display: none;/, 'the reset of the canvas must not bring back what is hidden')
  assert.equal(canvasStyles.replace(/-webkit-user-select: (\w+); user-select: \1;/g, '').includes('user-select'), false, 'Safari only knows -webkit-user-select')

  // A host may set any part of the theme or none, and every part does something
  const [set, used] = [/^\s*(--rc-[\w-]+):/gm, /var\((--rc-[\w-]+)\)/g].map((pattern) => new Set(Array.from(canvasStyles.matchAll(pattern), ([, name]) => name)))
  assert.deepEqual([[...used!].filter((name) => !set!.has(name)), [...set!].filter((name) => !used!.has(name))], [[], []])

  // Scripts and styles talk about the same lengths, and a length that a script reads has to be a number of pixels
  const scripts = ['ResonanceCanvas.tsx', 'Composer.tsx']
    .map((name) => readFileSync(resolve(import.meta.dirname, '../src/react', name), 'utf8')).join('\n')
  const [read, written] = [/getPropertyValue\('(--rc-[\w-]+)'\)/g, /setProperty\('(--rc-[\w-]+)'/g]
    .map((pattern) => Array.from(scripts.matchAll(pattern), ([, name]) => name!))
  assert.deepEqual([read, written], [['--rc-inset-bottom'], ['--rc-composer-height']])
  for (const name of read!) assert.match(canvasStyles, new RegExp(`@property ${name} \\{\\s*syntax: ['"]<length>['"]`))
  for (const name of written!) assert.ok(canvasStyles.includes(`var(${name}`), name)

  // The styles come once into every document, beside those of the page
  const openDocument = () => ({
    adoptedStyleSheets: ['the page'] as any[],
    defaultView: { CSSStyleSheet: class { text = ''; replaceSync(text: string) { this.text = text } } },
  })
  const [doc, popup] = [openDocument(), openDocument()]
  for (const canvasDocument of [doc, doc, popup]) ensureCanvasStyles(canvasDocument)
  removeCanvasStyles(doc)
  assert.deepEqual(doc.adoptedStyleSheets, ['the page'])
  ensureCanvasStyles(doc)
  for (const { adoptedStyleSheets: [first, sheet, ...more] } of [doc, popup]) {
    assert.deepEqual([first, sheet.text === canvasStyles, more], ['the page', true, []])
  }

  // A host brings its own components, its place in the layout, and either an input box or a way to submit
  const customButton = Object.assign((props: any) => ({ type: 'CustomButton', props }), { displayName: 'CustomButton' })
  const dummyApi = {
    input: { kind: 'host', async retry() {} },
    async *watch() {},
    async mutate() {},
    async readMaterial() { return new Uint8Array() },
    async readPdfAsset() { return new Uint8Array() },
    async replaceMaterial() {},
    async summon() {},
    async stop() {},
  }
  const hosted = { '--resonance-inset-bottom': '152px', flex: '1 1 0' }
  const hostedCanvas = ResonanceCanvas({ api: dummyApi, t: tEn, primitives: { Button: customButton }, style: hosted })
  assert.equal(hostedCanvas.props.value.Button, customButton)
  assert.equal(hostedCanvas.props.children.props.style, hosted)
  assert.equal(hostedCanvas.props.children.props.onDrop, undefined, 'Files belong to the input box of the host')
  const isInputBox = (el: any) => typeof el.props.setFiles === 'function'
  assert.equal(findElements(hostedCanvas, isInputBox).length, 0)
  const ownCanvas = ResonanceCanvas({ api: { ...dummyApi, input: { kind: 'canvas', async submit() {} } }, t: tEn })
  assert.equal(typeof ownCanvas.props.children.props.onDrop, 'function')
  assert.equal(findElements(ownCanvas, isInputBox).length, 1)
})
