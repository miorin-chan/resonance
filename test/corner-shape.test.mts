import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

/** Full-round radii that are not followed by `corner-shape: round`. */
const unpaired = (source: string) =>
  source.match(/border-?radius:\s*'?(?:50%|999px)(?!'?[;,]\s*corner-?shape:\s*'?round)[^\n]*/gi) ?? []

test('full-round shapes opt out of the smooth corners a host theme may give every element', async () => {
  assert.equal(unpaired('.dot { border-radius: 50%; }').length, 1)
  assert.equal(unpaired("{ borderRadius: '999px', width: 6 }").length, 1)
  assert.deepEqual(unpaired('.dot { border-radius: 50%; corner-shape: round; }'), [])
  assert.deepEqual(unpaired("{ borderRadius: '999px', cornerShape: 'round' }"), [])
  const source = await readFile(new URL('../src/react/canvas-style.ts', import.meta.url), 'utf8')
  assert.match(source, /corner-shape: round/)
  assert.deepEqual(unpaired(source), [])
})
