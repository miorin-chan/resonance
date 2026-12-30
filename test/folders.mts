import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Goes away with the process, and not with a test: what a failed test has started could still write into its folder.
const root = mkdtempSync(join(realpathSync(tmpdir()), 'resonance-'))
process.once('exit', () => rmSync(root, { recursive: true, force: true }))

/** A new empty folder for as long as the tests of this file run. */
export const folder = (): string => mkdtempSync(join(root, 'canvas-'))
