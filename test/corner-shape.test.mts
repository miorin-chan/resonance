import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { test } from 'node:test'

/** Full-round radii that are not followed by `corner-shape: round`. */
const unpaired = (source: string) =>
  source.match(/border-?radius:\s*'?(?:50%|999px)(?!'?[;,]\s*corner-?shape:\s*'?round)[^\n]*/gi) ?? []

async function listReactSourceFiles(dir: URL): Promise<URL[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const out: URL[] = []
  for (const entry of entries) {
    const child = new URL(entry.isDirectory() ? `${entry.name}/` : entry.name, dir)
    if (entry.isDirectory()) out.push(...await listReactSourceFiles(child))
    else if (/\.(?:tsx?|css)$/.test(entry.name)) out.push(child)
  }
  return out.sort((a, b) => a.href.localeCompare(b.href))
}

test('full-round shapes opt out of the smooth corners a host theme may give every element', async () => {
  assert.equal(unpaired('.dot { border-radius: 50%; }').length, 1)
  assert.equal(unpaired("{ borderRadius: '999px', width: 6 }").length, 1)
  assert.deepEqual(unpaired('.dot { border-radius: 50%; corner-shape: round; }'), [])
  assert.deepEqual(unpaired("{ borderRadius: '999px', cornerShape: 'round' }"), [])
  const files = await listReactSourceFiles(new URL('../src/react/', import.meta.url))
  assert.ok(files.some(file => file.pathname.endsWith('/primitives.tsx')), 'expected primitives.tsx to be scanned')
  let sawRound = false
  for (const file of files) {
    const source = await readFile(file, 'utf8')
    if (/corner-?shape:\s*'?round/.test(source)) sawRound = true
    assert.deepEqual(unpaired(source), [], `unpaired full-round radius in ${file.pathname}`)
  }
  assert.ok(sawRound, 'expected corner-shape: round declarations in src/react/')
})

test('composer-overlay canvas self-declares overlay sizing without relying on host attribute rules', async () => {
  const source = await readFile(new URL('../src/react/canvas-style.ts', import.meta.url), 'utf8')
  const match = source.match(/\.dsh-resonance-canvas\[data-conversation-composer-overlay\]\s*\{([^}]*)\}/)
  assert.ok(match, 'expected overlay selector rule in canvas-style.ts')
  assert.match(match[1]!, /z-index:\s*1\b/)
  assert.match(match[1]!, /flex:\s*1 1 0\b/)
  assert.match(match[1]!, /min-height:\s*0\b/)
  assert.match(match[1]!, /margin-block:\s*1px calc\(-1 \* var\(--dsh-composer-height, 152px\)\)/)
  assert.match(match[1]!, /overflow:\s*hidden\b/)
})
