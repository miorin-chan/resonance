import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'esbuild'

/** React for one component: its hooks remember, and its effects run when their inputs change. The components inside it are not rendered. */
const REACT = `
  let cells, at, effects, dirty
  const cell = (make) => cells[at++] ??= make()
  const renewed = (memo, deps) => { const same = deps && memo.deps?.every((dep, i) => Object.is(dep, deps[i])); memo.deps = deps; return !same }
  export const mount = (component, props, attach = () => {}) => {
    const own = []
    return () => {
      for (let round = 0; ; round++) {
        if (round === 50) throw new Error('The component changes its state in every round')
        cells = own; at = 0; effects = []; dirty = false
        const tree = component(props)
        attach(tree)
        for (const run of effects) run()
        if (!dirty) return tree
      }
    }
  }
  export const useRef = (current) => cell(() => ({ current }))
  export const useState = (init) => {
    const state = cell(() => ({ value: typeof init === 'function' ? init() : init }))
    return [state.value, state.set ??= (next) => {
      const value = typeof next === 'function' ? next(state.value) : next
      if (!Object.is(value, state.value)) { state.value = value; dirty = true }
    }]
  }
  export const useMemo = (make, deps) => { const memo = cell(() => ({})); if (renewed(memo, deps)) memo.value = make(); return memo.value }
  export const useCallback = (fn, deps) => useMemo(() => fn, deps)
  export const useEffect = (run, deps) => { const memo = cell(() => ({})); if (renewed(memo, deps)) effects.push(() => { memo.stop?.(); memo.stop = run() }) }
  export const useLayoutEffect = useEffect
  export const useContext = (context) => context.value
  export const useSyncExternalStore = (_subscribe, read) => read()
  export const useId = () => 'id'
  export const createContext = (value) => ({ value })
  export const memo = (component) => component
  export const startTransition = (run) => run()
  export const cloneElement = (element) => element
`
const JSX = 'export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx; export const Fragment = "fragment"'

/** Loads components of the canvas with this React. `contents` says which ones, as a module beside them. */
export async function bundle(contents: string): Promise<any> {
  const { outputFiles } = await build({
    stdin: { contents: `${contents}; export { mount } from 'react'`, resolveDir: resolve(import.meta.dirname, '../src/react') },
    bundle: true, format: 'esm', platform: 'neutral', write: false,
    plugins: [{
      name: 'live-react',
      setup(b) {
        b.onResolve({ filter: /^react(\/jsx-runtime)?$/ }, ({ path }) => ({ path, namespace: 'live-react' }))
        b.onLoad({ filter: /.*/, namespace: 'live-react' }, ({ path }) => ({ contents: path === 'react' ? REACT : JSX }))
        // Parts that are nobody's business but their own file's, and the tests'.
        for (const [file, parts] of [
          [/ReaderFrame\.tsx$/, 'PdfViewer, RegionCapture, selectionFabCoords, TextAndMarkdownViewer'], [/AnnotationNode\.tsx$/, 'InlineContextItem'],
        ] as const) {
          b.onLoad({ filter: file }, async ({ path }) => ({ contents: `${await readFile(path, 'utf8')}\nexport { ${parts} }`, loader: 'tsx' }))
        }
      },
    }],
  })
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0]!.text).toString('base64')}`)
}

export interface El { readonly type: unknown; readonly props: Record<string, any> }
/** Every element whose props are the ones to find, as deep as the component itself draws. */
export const all = (node: any, found: (props: El['props']) => boolean): El['props'][] => (Array.isArray(node) ? node.flatMap((child) => all(child, found))
  : node?.props ? [...(found(node.props) ? [node.props] : []), ...all(node.props.children, found)] : [])
export const classed = (name: string) => (props: El['props']) => props.className === name

/** Puts a window with what the canvas asks of it in the place of the last one. */
export const openPage = () => {
  const page = Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, requestAnimationFrame: (run: () => void) => { run(); return 0 }, cancelAnimationFrame() {},
  })
  return Object.assign(globalThis, {
    window: page, ResizeObserver: class { observe() {} disconnect() {} }, getComputedStyle: () => ({ overflowX: 'auto', overflowY: 'auto', getPropertyValue: () => '' }),
    CSS: { supports: () => true },
  }).window
}
