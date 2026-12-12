import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  addAnnotation, addMaterial, emptyRecord, scanFileMentions, WorkbenchError,
} from '../dist/core/index.js'
import {
  ActivityTracker, backupMaterialToWorkspace, createDirectoryBlobStore, createWorkbenchTools,
  describeFile, ingestHostFile, inspectMaterialBackupState, locatePdfTextItems,
  PdfWorkerClient, readOriginal, readPdfAsset, removeMaterialWorkspaceBackup,
  resolveCandidateFile, resolveTextQuoteSpan, storedWorkbenchDocument,
  WORKBENCH_TOOL_NAMES, workbenchFilePath, WorkbenchStore, workspaceAttachmentPath, workspaceKey,
} from '../dist/node/index.js'

const signal = new AbortController().signal

function buildTestPdf(page1Text: string, page2Text: string, includeOutlines = false): Uint8Array<ArrayBuffer> {
  const esc = (s: string) => s.replace(/([()\\])/g, '\\$1')
  const stream1 = `BT /F1 12 Tf 72 720 Td (${esc(page1Text)}) Tj ET`
  const stream2 = `BT /F1 12 Tf 72 720 Td (${esc(page2Text)}) Tj ET`
  const objects = [
    includeOutlines
      ? '1 0 obj\n<< /Type /Catalog /Pages 2 0 R /Outlines 8 0 R >>\nendobj\n'
      : '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `6 0 obj\n<< /Length ${Buffer.byteLength(stream1, 'latin1')} >>\nstream\n${stream1}\nendstream\nendobj\n`,
    `7 0 obj\n<< /Length ${Buffer.byteLength(stream2, 'latin1')} >>\nstream\n${stream2}\nendstream\nendobj\n`,
    ...(includeOutlines
      ? [
          '8 0 obj\n<< /Type /Outlines /First 9 0 R /Last 10 0 R /Count 2 >>\nendobj\n',
          '9 0 obj\n<< /Title (1. Introduction) /Parent 8 0 R /Next 10 0 R /Dest [3 0 R /XYZ 0 792 null] >>\nendobj\n',
          '10 0 obj\n<< /Title (2. Appendix Proof) /Parent 8 0 R /Prev 9 0 R /Dest [4 0 R /XYZ 0 792 null] >>\nendobj\n',
        ]
      : []),
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'))
    pdf += obj
  }
  const xrefPos = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`
  const encoded = Buffer.from(pdf, 'latin1')
  return Uint8Array.from(encoded)
}

test('WorkbenchStore persists versioned records under default and custom dirName with fingerprint caching', async (t) => {
  const workspace = mkdtempSync(join(tmpdir(), 'resonance-node-store-'))
  t.after(() => rmSync(workspace, { recursive: true, force: true }))

  assert.throws(() => workspaceKey('relative/dir'), (err: unknown) => err instanceof WorkbenchError && err.code === 'workspace-required')

  let diskReads = 0
  const store = new WorkbenchStore({
    fingerprint: async (p, s) => {
      const { stat } = await import('node:fs/promises')
      try {
        const st = await stat(p, { bigint: true })
        s?.throwIfAborted()
        return `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`
      } catch (error) {
        if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null
        throw error
      }
    },
    async read(filePath, readSignal) {
      diskReads++
      const { defaultWorkbenchFileIO } = await import('../dist/node/index.js')
      return defaultWorkbenchFileIO.read(filePath, readSignal)
    },
    async write(filePath, record) {
      const { defaultWorkbenchFileIO } = await import('../dist/node/index.js')
      return defaultWorkbenchFileIO.write(filePath, record)
    },
  })
  t.after(() => store.close())

  const initial = await store.read(workspace, signal)
  assert.equal(initial.annotations.length, 0)
  assert.equal(diskReads, 0)

  await Promise.all([
    store.update(workspace, signal, (record) => addAnnotation(record, { text: 'First', replyTo: [], anchor: null }, 'user')),
    store.update(workspace, signal, (record) => addAnnotation(record, { text: 'Second', replyTo: [], anchor: null }, 'user')),
  ])
  const after = await store.read(workspace, signal)
  assert.equal(after.annotations.length, 2)
  assert.equal(diskReads, 0)

  const defaultFile = workbenchFilePath(workspace)
  assert.equal(existsSync(defaultFile), true)
  const parsed = storedWorkbenchDocument.parse(JSON.parse(readFileSync(defaultFile, 'utf8')))
  assert.equal(parsed.version, 1)
  assert.equal(parsed.record.annotations.length, 2)

  // Custom dirName isolates standalone CLI/MCP workspaces cleanly
  const customStore = new WorkbenchStore(undefined, { dirName: '.resonance' })
  t.after(() => customStore.close())
  await customStore.update(workspace, signal, (record) => addAnnotation(record, { text: 'Custom', replyTo: [], anchor: null }, 'user'))
  assert.equal(existsSync(workbenchFilePath(workspace, '.resonance')), true)
  assert.equal((await customStore.read(workspace, signal)).annotations.length, 1)

  // Corrupt JSON rejects on read
  writeFileSync(defaultFile, '{bad-json')
  await assert.rejects(() => store.read(workspace, signal))
})

test('createDirectoryBlobStore, readOriginal, workspace backups, and @file ingestion work end to end', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'resonance-node-blobs-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const blobDir = join(root, 'blobs')
  const workspace = join(root, 'workspace')
  mkdirSync(workspace, { recursive: true })

  const blobs = createDirectoryBlobStore(blobDir)
  const sourcePath = join(workspace, 'notes.md')
  const sourceText = '# Resonance\nLemma 1 holds for all x > 0.\n'
  writeFileSync(sourcePath, sourceText)

  const candidates = scanFileMentions('Please inspect @notes.md.')
  assert.equal(candidates.length, 1)
  const resolved = await resolveCandidateFile(candidates[0]!, workspace)
  assert.ok(resolved)
  assert.equal(resolved.path, sourcePath)

  const ref = await ingestHostFile(blobs, resolved.path, signal)
  const record = emptyRecord()
  const material = addMaterial(record, describeFile(ref))

  assert.equal(await inspectMaterialBackupState(blobs, material, workspace), 'global')
  const readFromGlobal = await readOriginal(blobs, material, signal, workspace)
  assert.equal(new TextDecoder().decode(readFromGlobal), sourceText)

  const backupResult = await backupMaterialToWorkspace(blobs, material, workspace, signal)
  assert.ok(backupResult === 'cloned' || backupResult === 'copied')
  assert.equal(await inspectMaterialBackupState(blobs, material, workspace), 'workspace')
  assert.equal(await backupMaterialToWorkspace(blobs, material, workspace, signal), 'already-backed-up')

  // Traversal attachmentId is safely skipped
  assert.equal(workspaceAttachmentPath(workspace, '../escape'), null)

  // Removing global copy keeps workspace backup readable
  rmSync(join(blobDir, material.attachmentId))
  const readFromBackup = await readOriginal(blobs, material, signal, workspace)
  assert.equal(new TextDecoder().decode(readFromBackup), sourceText)

  // Removing workspace copy now reports missing source cleanly
  assert.equal(await removeMaterialWorkspaceBackup(material, workspace), true)
  assert.equal(await inspectMaterialBackupState(blobs, material, workspace), 'missing')
  await assert.rejects(
    () => readOriginal(blobs, material, signal, workspace),
    (err: unknown) => err instanceof WorkbenchError && err.code === 'material-source-missing',
  )
})

test('readPdfAsset, PdfWorkerClient, quote resolvers, ActivityTracker, and createWorkbenchTools run standalone', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'resonance-node-tools-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const workspace = join(root, 'workspace')
  const blobDir = join(root, 'blobs')
  mkdirSync(workspace, { recursive: true })

  // PDF asset serving & traversal protection
  const displayBytes = await readPdfAsset('display', 'pdf.mjs', signal)
  assert.ok(displayBytes.byteLength > 1000)
  const displaySource = new TextDecoder().decode(displayBytes)
  assert.equal(displaySource.includes('globalThis.pdfjsLib ='), false)
  await assert.rejects(() => readPdfAsset('cmaps', '../package.json', signal))

  // Quote resolution helpers
  const span = resolveTextQuoteSpan('alpha beta alpha beta', 'alpha', { occurrence: 2 })
  assert.deepEqual(span, { start: 11, end: 16, quote: 'alpha' })
  const pdfBoxes = locatePdfTextItems(
    [{ str: 'Theorem 2 holds.', transform: [12, 0, 0, 12, 72, 700], width: 100, height: 12, hasEOL: false }],
    { width: 612, height: 792, transform: [1, 0, 0, -1, 0, 792] },
    'Theorem 2',
  )
  assert.ok(pdfBoxes && pdfBoxes.rects.length === 1)

  // Full standalone workbench tools flow (store + blobs + PdfWorkerClient + ActivityTracker)
  const store = new WorkbenchStore()
  const blobs = createDirectoryBlobStore(blobDir)
  const pdfWorker = new PdfWorkerClient({ idleMs: 2_000 })
  const notifications: string[] = []
  const activity = new ActivityTracker((sid) => notifications.push(sid))
  t.after(async () => {
    activity.dispose()
    await Promise.all([store.close(), pdfWorker.close()])
  })

  const mdPath = join(workspace, 'notes.md')
  writeFileSync(mdPath, '# Proof Notes\nTheorem 1 establishes convergence.\n')
  const pdfPath = join(workspace, 'paper.pdf')
  writeFileSync(pdfPath, buildTestPdf('Introduction discusses Theorem 1 clearly.', 'Appendix Proof concludes Lemma 9.', true))

  const mdRef = await ingestHostFile(blobs, mdPath, signal)
  const pdfRef = await ingestHostFile(blobs, pdfPath, signal)
  await store.update(workspace, signal, (record) => {
    addMaterial(record, describeFile(mdRef))
    addMaterial(record, describeFile(pdfRef))
  })

  const specs = createWorkbenchTools({ store, blobs, pdfWorker, activity })
  assert.deepEqual(specs.map((s) => s.name), [...WORKBENCH_TOOL_NAMES])
  const byName = new Map(specs.map((s) => [s.name, s]))

  activity.startRun('sess-1', 'run-1')
  activity.onStreamFrame('sess-1', { type: 'chunk', chunk: { type: 'reasoning-delta', text: 'Checking M1 and M2' } })
  const snap1 = activity.snapshotWithCursor('sess-1')
  assert.equal(snap1.activity.reasoning, 'Checking M1 and M2')

  let concluded = false
  const ctx = {
    cwd: workspace,
    signal,
    sessionId: 'sess-1',
    turn: 1,
    concludeTurn: () => { concluded = true },
  }

  const mats = await byName.get('list_materials')!.execute({ outline: true }, ctx) as { items: Array<Record<string, unknown>> }
  assert.equal(mats.items.length, 2)
  assert.equal(mats.items[1]!.pages, 2)
  assert.equal((mats.items[1]!.outline as unknown[]).length, 2)

  const searchRes = await byName.get('search_materials')!.execute({ query: 'Theorem 1' }, ctx) as { matches: unknown[] }
  assert.equal(searchRes.matches.length, 2)

  const readPdf = await byName.get('read_material')!.execute({ materialId: 'M2', page: 2, outline: true }, ctx) as { text: string; pages: number }
  assert.equal(readPdf.pages, 2)
  assert.match(readPdf.text, /Lemma 9/)

  const mark = await byName.get('add_annotation')!.execute({
    text: '',
    replyTo: [],
    anchor: { kind: 'text', materialId: 'M1', quote: 'Theorem 1 establishes convergence.' },
  }, ctx) as { id: string; code: string; revision: number }
  assert.equal(mark.code, 'A1')

  const pdfMark = await byName.get('add_annotation')!.execute({
    text: '',
    replyTo: [],
    anchor: { kind: 'pdf-text', materialId: 'M2', page: 1, quote: 'Theorem 1' },
  }, ctx) as { code: string }
  assert.equal(pdfMark.code, 'A2')

  const comment = await byName.get('add_annotation')!.execute({
    text: 'Consistent across M1 and M2: $x > 0$.',
    replyTo: ['A1', 'A2'],
    anchor: null,
  }, ctx) as { id: string; code: string; revision: number; version: number; totalVersions: number }
  assert.equal(comment.code, 'A3')
  assert.equal(comment.version, 1)

  const edited = await byName.get('edit_annotation')!.execute({
    id: 'A3',
    revision: comment.revision,
    annotation: { text: 'Refined derivation: $$x > 0$$.' },
  }, ctx) as { revision: number; version: number; totalVersions: number }
  assert.equal(edited.version, 2)
  assert.equal(edited.totalVersions, 2)

  const listed = await byName.get('list_annotations')!.execute({ ids: ['A3'], includeHistory: true }, ctx) as {
    items: Array<{ versions: unknown[]; activeVersion: number; totalVersions: number }>
  }
  assert.equal(listed.items[0]!.versions.length, 2)
  assert.equal(listed.items[0]!.activeVersion, 2)

  const flagged = await byName.get('mark_annotation_for_deletion')!.execute({
    id: 'A3',
    revision: edited.revision,
    pending: true,
  }, ctx) as { pendingDeletion: boolean }
  assert.equal(flagged.pendingDeletion, true)

  const done = await byName.get('finish_response')!.execute({}, ctx) as { completed: boolean }
  assert.equal(done.completed, true)
  assert.equal(concluded, true)
  assert.ok(notifications.length > 0)
})
