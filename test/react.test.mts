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
  assert.equal(canvasSrc.includes('.backgroundPosition'), false, 'Dot grid backdrop must translate on GPU rather than repainting backgroundPosition')
  assert.equal(canvasSrc.includes('querySelectorAll'), false, 'Camera transform loop must not querySelectorAll inside .rc-world')
  assert.equal(canvasSrc.includes("world.style.setProperty('--rc-zoom'"), false, 'Camera transform loop must not mutate --rc-zoom on .rc-world')
  assert.equal(canvasSrc.includes('<style>{canvasStyles}</style>'), false, 'Canvas styles must be injected once instead of remounting an inline <style>')
  assert.match(canvasSrc, /handleHoverAnnotation[\s\S]*?cameraMovingRef\.current/, 'Canvas must suppress hover lineage updates during camera motion')

  for (const panel of ['ReaderToolbar.tsx', 'SelectionBar.tsx', 'AnnotationIndex.tsx', 'MaterialsBackupPanel.tsx']) {
    const src = readFileSync(resolve(import.meta.dirname, '../src/react', panel), 'utf8')
    assert.ok(src.includes('= memo('), `${panel} must be memoized`)
  }
  assert.ok(pdfViewerSrc.includes('shouldRenderPdfBitmap') && pdfViewerSrc.includes('shouldMountPdfTextLayer'))
  assert.equal(pdfViewerSrc.includes('disableFontFace: false'), true)
  assert.equal(pdfViewerSrc.includes('disableFontFace: true'), false)
  assert.equal(pdfViewerSrc.includes("scratch.getContext('2d', { alpha: false })"), false)
  assert.ok(canvasSrc.includes('snapToDevicePixel'))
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
  assert.match(ruleBlock('.dsh-resonance-canvas .rc-edges-layer'), /\bpointer-events:\s*none\s*;/)
  assert.match(ruleBlock('.dsh-resonance-canvas .rc-reader-frame'), /\bcontain:\s*layout\s+style\s*;/)
  const worldZ = zIndexOf('.dsh-resonance-canvas .rc-world')
  const edgesZ = zIndexOf('.dsh-resonance-canvas .rc-edges-layer')
  const hudZ = zIndexOf('.dsh-resonance-canvas .rc-hud-bar')
  assert.ok(edgesZ > worldZ && edgesZ < hudZ)
  assert.match(ruleBlock('.dsh-resonance-canvas .rc-annotation-resize'), /\bcursor:\s*nwse-resize\s*;/)
  assert.match(ruleBlock('.dsh-resonance-canvas .rc-annotation-resize-width'), /\bcursor:\s*ew-resize\s*;/)
  assert.match(ruleBlock('.dsh-resonance-canvas .rc-annotation-resize-height'), /\bcursor:\s*ns-resize\s*;/)
  assert.match(ruleBlock(".dsh-resonance-canvas .rc-annotation-node[data-custom-height='true'] .rc-node-body"), /\boverflow-y:\s*auto\s*;/)
  assert.match(ruleBlock(".dsh-resonance-canvas .rc-annotation-node[data-soft-folded='true'] .rc-node-body"), /\bmax-block-size:\s*440px\s*;[\s\S]*\boverflow:\s*hidden\s*;/)
  assert.match(canvasSrc, /\.rc-annotation-node\[data-focused="true"\]\[data-custom-height="true"\] \.rc-node-body/)
  assert.equal(/target\?\.closest\(['"]\.rc-node-body['"]\)/.test(canvasSrc), false)

  const tidyStart = canvasSrc.indexOf('const handleTidyLayout = useCallback(')
  const tidyEnd = canvasSrc.indexOf('\n  const createdTurnSet =', tidyStart)
  assert.ok(tidyStart > 0 && tidyEnd > tidyStart)
  assert.equal(/\b(?:updateCamera|fitBoundsCamera|focusTopReadableCamera)\b/.test(canvasSrc.slice(tidyStart, tidyEnd)), false)

  assert.ok(canvasSrc.includes('focusNearestMaterialCamera') && canvasSrc.includes('findUpstreamMaterialAnchorAnnotation'))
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
  assert.match(ruleBlock('.dsh-resonance-canvas .rc-source-jump-btn'), /\bcursor:\s*pointer\s*;/)
  assert.ok(canvasSrc.includes('hiddenExpandedArticleAnnotationIds'))
  assert.ok(canvasSrc.includes('hiddenArticleAnnotationIdsRef.current.has(ann.id)'))

  const annEnd = canvasSrc.indexOf('/>', annIdx)
  assert.ok(annEnd > annIdx)
  const annNodeJsx = canvasSrc.slice(annIdx, annEnd)
  assert.equal(/\bon[A-Z]\w*=\{(?:async )?\(/.test(annNodeJsx), false)
  assert.match(annNodeJsx, /onStartResize=\{handleStartResizeAnnotation\}/)
  assert.match(annNodeJsx, /onResetSize=\{handleResetAnnotationSize\}/)

  const nodeBodyRule = ruleBlock('.dsh-resonance-canvas .rc-node-body')
  assert.match(nodeBodyRule, /\buser-select:\s*none\s*;/)
  assert.equal(/\buser-select:\s*text\s*;/.test(nodeBodyRule), false)
  assert.equal(/\bmax-block-size:\s*360px\b/.test(nodeBodyRule), false)
  assert.equal(/\boverflow-y:\s*auto\b/.test(nodeBodyRule), false)
  assert.equal(/className="rc-node-body[^"]*"[^>]*data-no-drag/.test(annotationNodeSrc), false)
  assert.equal(/className="rc-node-quote"[^>]*data-no-drag/.test(annotationNodeSrc), false)
  assert.match(annotationNodeSrc, /if\s*\(focused\s*&&\s*target\.closest\('\.rc-node-body,\s*\.rc-node-quote'\)\)\s*return/)
  assert.match(annotationNodeSrc, /sel\.removeAllRanges\(\)/)

  // EdgesLayer & AnnotationNode rendering with standalone defaultResonancePrimitives
  const edgesBundle = await build({
    entryPoints: [resolve(import.meta.dirname, '../src/react/EdgesLayer.tsx')],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    plugins: [stubReactPlugin()],
  })
  const { EdgesLayer, buildReplyEdges } = await import(`data:text/javascript;base64,${Buffer.from(edgesBundle.outputFiles[0]!.text).toString('base64')}`)
  const a1Box = { x: 0, y: 0, width: 100, height: 60 }
  const a2Box = { x: 200, y: 0, width: 100, height: 60 }
  const a3Box = { x: 200, y: 120, width: 100, height: 60 }
  const edgeEl = EdgesLayer({
    annotations: [
      { id: 'a1', code: 'A1', author: 'user', text: '1', anchor: null, replyTo: [], revision: 1, pendingDeletion: false, createdAt: 1, updatedAt: 1, layout: { x: 0, y: 0, pinned: true } },
      { id: 'a2', code: 'A2', author: 'model', text: '2', anchor: null, replyTo: ['a1'], revision: 1, pendingDeletion: false, createdAt: 2, updatedAt: 2, layout: { x: 200, y: 0, pinned: true } },
      { id: 'a3', code: 'A3', author: 'model', text: '3', anchor: null, replyTo: ['a1'], revision: 1, pendingDeletion: false, createdAt: 3, updatedAt: 3, layout: { x: 200, y: 120, pinned: true } },
    ],
    annotationAnchorBoxes: new Map([['a1', a1Box], ['a2', a2Box], ['a3', a3Box]]),
    lineageEdges: new Set(['reply:a1->a2']),
    viewportWidth: 1000,
    viewportHeight: 800,
    cameraRef: { current: { x: 0, y: 0, zoom: 1 } },
  })
  assert.equal(edgeEl.type, 'canvas')
  assert.equal(edgeEl.props.className, 'rc-edges-layer')
  const renderedPaths = buildReplyEdges(
    [
      { id: 'a1', code: 'A1', author: 'user', text: '1', anchor: null, replyTo: [], revision: 1, pendingDeletion: false, createdAt: 1, updatedAt: 1, layout: { x: 0, y: 0, pinned: true } },
      { id: 'a2', code: 'A2', author: 'model', text: '2', anchor: null, replyTo: ['a1'], revision: 1, pendingDeletion: false, createdAt: 2, updatedAt: 2, layout: { x: 200, y: 0, pinned: true } },
      { id: 'a3', code: 'A3', author: 'model', text: '3', anchor: null, replyTo: ['a1'], revision: 1, pendingDeletion: false, createdAt: 3, updatedAt: 3, layout: { x: 200, y: 120, pinned: true } },
    ],
    new Map([['a1', a1Box], ['a2', a2Box], ['a3', a3Box]]),
    new Set(['reply:a1->a2']),
  )
  assert.deepEqual(renderedPaths.map((p: any) => p.state), ['dimmed', 'active'])

  const nodeBundle = await build({
    entryPoints: [resolve(import.meta.dirname, '../src/react/AnnotationNode.tsx')],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    plugins: [stubReactPlugin()],
  })
  const { AnnotationNode } = await import(`data:text/javascript;base64,${Buffer.from(nodeBundle.outputFiles[0]!.text).toString('base64')}`)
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
  const { collectRenderedMarkdownSegments } = await load('ReaderFrame.js')
  const { STYLE_ATTR, canvasStyles, ensureCanvasStyles, removeCanvasStyles } = await load('canvas-style.js')
  const { ResonanceCanvas } = await load('ResonanceCanvas.js')

  const t = (key: string, params?: Record<string, string | number>) => (key === 'jumpTo' ? `Jump to ${params?.target}` : key)
  const backupTree = MaterialsBackupPanel({
    materials: [{ id: 'm1', code: 'M1', name: 'paper.pdf', format: 'pdf', mediaType: 'application/pdf', bytes: 2048, presentation: 'expanded', layout: { x: 0, y: 0, width: 680, height: 880, pinned: true } }],
    materialJumpTooltips: new Map([['m1', 'Jump to M1 paper.pdf · A2 · p.3']]),
    busy: false, error: null,
    onBackup: async () => {}, onRemoveBackup: async () => {}, onJump: () => {}, onClose: () => {}, t,
  })
  const backupTooltips = findElements(backupTree, (el) => el.type?.displayName === 'Tooltip' && el.props.portal === true && findElements(el.props.children, hasClass('rc-index-jump')).length > 0)
  assert.equal(backupTooltips.length, 1)
  assert.equal(backupTooltips[0].props.label, 'Jump to M1 paper.pdf · A2 · p.3')

  const toolbarTree = ReaderToolbar({
    state: { kind: 'markdown', materialId: 'm1', code: 'M1', name: 'notes.md', mode: 'rendered', setMode: () => {}, requestCollapse: () => {} },
    showMaterialName: true,
    onFocusPaper: () => {},
    t,
  })
  const paperTooltips = findElements(toolbarTree, (el) => el.type?.displayName === 'Tooltip' && el.props.portal === true && findElements(el.props.children, hasClass('rc-toolbar-paper')).length > 0)
  assert.equal(paperTooltips.length, 1)
  assert.equal(paperTooltips[0].props.label, 'Jump to M1 notes.md')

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

  // Stylesheet refresh & removal
  assert.equal(STYLE_ATTR, 'data-dsh-resonance-styles')
  const elements: any[] = []
  const doc = {
    head: { appendChild: (el: any) => { elements.push(el); return el } },
    createElement: (tagName: string) => {
      const attrs = new Map<string, string>()
      const el = {
        tagName, attrs, textContent: '' as string | null,
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        remove: () => { const i = elements.indexOf(el); if (i >= 0) elements.splice(i, 1) },
      }
      return el
    },
    querySelector: (sel: string) => (sel === `style[${STYLE_ATTR}]` ? elements[0] ?? null : null),
  }
  ensureCanvasStyles(doc as any)
  assert.equal(elements.length, 1)
  assert.equal(elements[0].textContent, canvasStyles)
  removeCanvasStyles(doc as any)
  assert.equal(elements.length, 0)

  // ResonanceCanvas supports standalone defaults and custom primitives override + composerOverlay toggle
  const customButton = Object.assign((props: any) => ({ type: 'CustomButton', props }), { displayName: 'CustomButton' })
  const dummyApi = {
    async *watch() {},
    async mutate() {},
    async readMaterial() { return new Uint8Array() },
    async readPdfAsset() { return new Uint8Array() },
    async replaceMaterial() {},
    async summon() {},
    async stop() {},
  }
  const standaloneCanvas = ResonanceCanvas({ sessionId: 's-standalone', api: dummyApi, t: tEn, composerOverlay: false })
  assert.equal(standaloneCanvas.props.children.props['data-conversation-composer-overlay'], undefined)
  const injectedCanvas = ResonanceCanvas({ sessionId: 's-dsh', api: dummyApi, t: tEn, primitives: { Button: customButton } })
  assert.equal(injectedCanvas.props.value.Button, customButton)
  assert.equal(injectedCanvas.props.children.props['data-conversation-composer-overlay'], '')
})
