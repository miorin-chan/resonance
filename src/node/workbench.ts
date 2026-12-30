import { MAX_FILES, MAX_TEXT, sameAnchor } from '../core/contract.js'
import type { Annotation, AnnotationInput, MaterialCode, Mutation, WatchEvent } from '../core/contract.js'
import { classifyWorkbenchError, WorkbenchError } from '../core/errors.js'
import {
  addAnnotation, addMaterial, applyLayout, checkAnnotation, deleteAnnotation, editAnnotation, markAnnotationDeletion,
  moveAnnotation, moveMaterial, presentAnnotation, presentMaterial, replaceMaterial, resizeAnnotation, resizeMaterial,
  resolveAnnotation, resolveMaterial, selectAnnotationVersion,
} from '../core/graph.js'
import { applyResolvedMentions, scanFileMentions } from '../core/mentions.js'
import type { StoredMaterial, WorkbenchRecord } from '../core/schema.js'
import { ActivityTracker } from './activity.js'
import {
  backupMaterialToWorkspace, createDirectoryBlobStore, describeOriginal, hostFile, inspectMaterialBackupState,
  readOriginal, removeFromWorkspace, removeWorkspaceCopy, resolveCandidateFile, saveOriginal,
  type BlobRef, type MaterialBlobStore, type OriginalSource, type ResolvedHostFile,
} from './materials.js'
import { PdfWorkerClient } from './pdf-worker-client.js'
import { Responses, type Responder } from './responses.js'
import { WorkbenchStore, type WorkbenchFileIO } from './store.js'
import { createWorkbenchTools, type WorkbenchToolSpec } from './tools.js'

/** One view of a canvas. Sessions in the same folder share the canvas; each has a model activity of its own. */
export interface WorkbenchSession {
  /**
   * Belongs to one folder: under the same id, two canvases would show, refuse and stop each other's responses.
   * Has to outlive a reload of the page, or people can no longer stop a response that is still running.
   */
  readonly id: string
  /** The workspace that the canvas belongs to, as an absolute path. Never take it from a request. */
  readonly cwd: string
}

/** What a person sends to the canvas in one go. What the input box of the canvas sends is one. */
export interface SubmissionRequest {
  /** A UUID. A submission is saved once, however often it arrives. */
  readonly id: string
  /** Becomes a note, unless it is blank. */
  readonly text: string
  /** Files to save, or originals that are already in `blobs`. */
  readonly files: readonly (OriginalSource | BlobRef)[]
}

export interface WorkbenchOptions {
  /** The folder of a workspace that holds its canvas. `.resonance` by default. */
  readonly dirName?: string
  /**
   * Where originals live, if not in that folder.
   * With such a store, people can back originals up into the folder, and clear those copies again.
   */
  readonly blobs?: MaterialBlobStore
  /**
   * Opens `@path` in the text of a submission as a file of this machine and puts it on the canvas.
   * Only for hosts where everyone who can submit something may read whatever this process can.
   */
  readonly fileMentions?: boolean
  /**
   * Where the module `@miorin/resonance/node/pdf-worker` is, for servers that have this package in their bundle.
   * It has to be bundled as an entry of its own, and like the server as an ES module.
   * Beside the server's bundle, as `pdf-worker.js`, it is found by itself.
   */
  readonly pdfWorkerUrl?: URL
  /** How the file of a canvas is read and written. Only tests need another way. */
  readonly io?: WorkbenchFileIO
}

/** The server side of a canvas: its record, its originals, and what a model does with them. */
export class Workbench {
  readonly store: WorkbenchStore
  readonly activity: ActivityTracker
  /** The tools that a model reads and writes the canvas with, for hosts that run their own responses. */
  readonly tools: readonly WorkbenchToolSpec[]
  private readonly blobs: MaterialBlobStore | undefined
  private readonly fileMentions: boolean
  private readonly pdfWorker: PdfWorkerClient
  private readonly responses: Responses

  constructor({ dirName = '.resonance', blobs, fileMentions = false, pdfWorkerUrl, io }: WorkbenchOptions = {}) {
    this.store = new WorkbenchStore(dirName, io)
    this.blobs = blobs
    this.fileMentions = fileMentions
    this.pdfWorker = new PdfWorkerClient({ workerUrl: pdfWorkerUrl })
    this.activity = new ActivityTracker((sessionId) => this.store.notifySession(sessionId))
    this.tools = createWorkbenchTools({
      store: this.store,
      activity: this.activity,
      pdfWorker: this.pdfWorker,
      readOriginal: (cwd, material, signal) => this.original(cwd, material, signal),
    })
    this.responses = new Responses(this)
  }

  /** The canvas and the activity of a session, whenever one of them changes. */
  watch({ id, cwd }: WorkbenchSession, signal: AbortSignal): AsyncIterable<WatchEvent> {
    return this.store.watch(id, cwd, this.activity.watcher(id), signal, (material) => (
      inspectMaterialBackupState(this.store.attachmentsDir(cwd), this.blobs, material)
    ))
  }

  async readMaterial(cwd: string, materialId: string, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    return this.original(cwd, resolveMaterial(await this.store.read(cwd, signal), materialId), signal)
  }

  /** Puts a note and files on the canvas: all of a submission, or nothing. */
  async submit(cwd: string, { id, text, files }: SubmissionRequest, signal: AbortSignal): Promise<void> {
    if ((await this.store.read(cwd, signal)).submissions.includes(id)) return
    if (files.length > MAX_FILES) throw new WorkbenchError('too-many-files', { max: MAX_FILES })
    await this.withFiles(cwd, files, signal, (originals, save) => this.store.update(cwd, signal, async (record) => {
      if (record.submissions.includes(id)) return false
      const mentions = this.fileMentions ? await this.resolveMentions(text, cwd, signal) : []
      const paths = [...new Set(mentions.map((mention) => mention.path))]
      if (originals.length + paths.length > MAX_FILES) throw new WorkbenchError('too-many-files', { max: MAX_FILES })
      const firstCode = record.nextMaterialSeq + originals.length
      const codes = new Map(paths.map((path, index) => [path, `M${firstCode + index}` as MaterialCode]))
      const note = applyResolvedMentions(text, mentions.map(({ start, end, path }) => ({ start, end, code: codes.get(path)! })))
      if (note.length > MAX_TEXT) throw new WorkbenchError('text-too-long', { max: MAX_TEXT })
      for (const original of originals) addMaterial(record, describeOriginal(original))
      for (const path of paths) addMaterial(record, describeOriginal(await save(hostFile(path, signal))))
      if (note.trim()) addAnnotation(record, { text: note, replyTo: [], anchor: null }, 'user')
      record.submissions.push(id)
      return true
    }))
  }

  /** Gives a material another original and keeps its place, its code, and its notes. */
  async replaceMaterial(cwd: string, materialId: string, file: OriginalSource | BlobRef, signal: AbortSignal): Promise<void> {
    await this.withFiles(cwd, [file], signal, ([original]) => this.store.update(cwd, signal, (record) => {
      replaceMaterial(record, materialId, describeOriginal(original!))
      return true
    }))
  }

  /** Changes the canvas for a person. Check what comes from a page with the `mutation` schema first. */
  async mutate(cwd: string, operation: Mutation, signal: AbortSignal): Promise<void> {
    switch (operation.kind) {
      case 'backupToWorkspace':
        return this.backUp(cwd, operation.materialId, signal)
      case 'removeWorkspaceBackup':
        return this.removeBackups(cwd, operation.materialId, signal)
      default:
        return this.store.update(cwd, signal, (record) => this.change(record, operation, cwd, signal))
    }
  }

  /**
   * Has a model answer the selected notes, for hosts that call a model themselves.
   * Returns once the response has started, which is all that `signal` can end. How it goes on shows in the activity.
   */
  async summon(
    session: WorkbenchSession, selection: readonly string[], responder: Responder, signal: AbortSignal,
  ): Promise<void> {
    await this.responses.start(session, selection, responder, signal)
  }

  /** Ends the response that `summon` has started, whatever the responder still does. */
  stop(sessionId: string): void {
    this.responses.stop(sessionId)
  }

  /** Ends every stream and response, and the thread that reads PDFs, which can keep a process alive for half a minute. */
  async close(): Promise<void> {
    this.responses.close()
    await Promise.all([this.store.close(), this.pdfWorker.close()])
  }

  private async change(
    record: WorkbenchRecord,
    operation: Exclude<Mutation, { kind: 'backupToWorkspace' | 'removeWorkspaceBackup' }>,
    cwd: string,
    signal: AbortSignal,
  ): Promise<void> {
    switch (operation.kind) {
      case 'add':
        await this.checkInput(record, operation.annotation, cwd, signal)
        addAnnotation(record, operation.annotation, 'user', {
          preferredPosition: operation.position,
          size: operation.size,
        })
        return
      case 'edit':
        await this.checkInput(record, operation.annotation, cwd, signal, resolveAnnotation(record, operation.id, operation.revision))
        editAnnotation(record, operation.id, operation.revision, operation.annotation, { author: 'user' })
        return
      case 'selectVersion':
        selectAnnotationVersion(record, operation.id, operation.revision, operation.version)
        return
      case 'delete':
        deleteAnnotation(record, operation.id, operation.revision)
        return
      case 'markDeletion':
      case 'keep':
        markAnnotationDeletion(record, operation.id, operation.revision, operation.kind === 'markDeletion')
        return
      case 'presentAnnotation':
        presentAnnotation(record, operation.id, operation.presentation)
        return
      case 'present':
        presentMaterial(record, operation.materialId, operation.presentation, operation.excerpt)
        return
      case 'moveMaterial':
        moveMaterial(record, operation.materialId, operation.x, operation.y)
        return
      case 'resizeMaterial':
        resizeMaterial(record, operation.materialId, operation.width, operation.height)
        return
      case 'moveAnnotation':
        moveAnnotation(record, operation.id, operation.x, operation.y)
        return
      case 'resizeAnnotation':
        resizeAnnotation(record, operation.id, operation.width, operation.height)
        return
      case 'applyLayout':
        applyLayout(record, operation.materials, operation.annotations)
        return
    }
  }

  /** Checks what a person writes. The tools of the model find the place of a quote by themselves. */
  private async checkInput(
    record: WorkbenchRecord, input: AnnotationInput, cwd: string, signal: AbortSignal, existing?: Annotation,
  ): Promise<void> {
    const sameAnchorAsBefore = existing !== undefined && sameAnchor(existing.anchor, input.anchor)
    checkAnnotation(record, input, existing?.id, sameAnchorAsBefore)
    if (sameAnchorAsBefore || input.anchor?.kind !== 'text') return
    const { materialId, start, end, quote } = input.anchor
    const bytes = await this.original(cwd, resolveMaterial(record, materialId), signal)
    if (new TextDecoder().decode(bytes).slice(start, end) !== quote) {
      throw new WorkbenchError('quote-mismatch')
    }
  }

  private async backUp(cwd: string, materialId: string | undefined, signal: AbortSignal): Promise<void> {
    const blobs = this.outsideStore()
    await this.forOriginals(cwd, materialId, signal, async (material, dir) => {
      await backupMaterialToWorkspace(dir, blobs, material, signal)
    })
  }

  private async removeBackups(cwd: string, materialId: string | undefined, signal: AbortSignal): Promise<void> {
    const blobs = this.outsideStore()
    await this.forOriginals(cwd, materialId, signal, (material, dir) => removeWorkspaceCopy(dir, blobs, material, signal))
  }

  /** Does something with one or all originals of a canvas, and has everyone look at them again. */
  private async forOriginals(
    cwd: string, materialId: string | undefined, signal: AbortSignal,
    change: (material: StoredMaterial, dir: string) => Promise<void>,
  ): Promise<void> {
    await this.store.serial(cwd, signal, async () => {
      const record = await this.store.read(cwd, signal)
      const materials = materialId === undefined ? record.materials : [resolveMaterial(record, materialId)]
      let changed = 0
      let missing: unknown = null
      try {
        for (const material of materials) {
          try {
            await change(material, this.store.attachmentsDir(cwd))
            changed++
          } catch (error) {
            // One lost original does not stand in the way of the others.
            if (classifyWorkbenchError(error)?.code !== 'material-source-missing') throw error
            missing ??= error
          }
        }
      } finally {
        this.store.notifyWorkspace(cwd)
      }
      if (changed === 0 && missing !== null) throw missing
    })
  }

  /** Without a store outside of the folder, the copy in the folder is the only one there is. */
  private outsideStore(): MaterialBlobStore {
    if (this.blobs === undefined) throw new Error('The originals of this workbench live in its folder.')
    return this.blobs
  }

  private original(cwd: string, material: StoredMaterial, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    return readOriginal(this.store.attachmentsDir(cwd), this.blobs, material, signal)
  }

  /** Saves files for a change. If it fails or needs none of them, those in the folder of the canvas are taken away again. */
  private async withFiles(
    cwd: string,
    files: readonly (OriginalSource | BlobRef)[],
    signal: AbortSignal,
    change: (originals: readonly BlobRef[], save: (file: OriginalSource) => Promise<BlobRef>) => Promise<boolean>,
  ): Promise<void> {
    const dir = this.store.attachmentsDir(cwd)
    const saved: BlobRef[] = []
    let taken = false
    const save = async (file: OriginalSource) => {
      const original = await saveOriginal(this.blobs ?? createDirectoryBlobStore(dir), file, signal)
      saved.push(original)
      return original
    }
    try {
      const originals: BlobRef[] = []
      for (const file of files) originals.push('attachmentId' in file ? file : await save(file))
      taken = await change(originals, save)
    } finally {
      if (!taken && this.blobs === undefined) await Promise.all(saved.map((original) => removeFromWorkspace(dir, original)))
    }
  }

  private async resolveMentions(
    text: string, cwd: string, signal: AbortSignal,
  ): Promise<(ResolvedHostFile & { readonly start: number })[]> {
    const mentions = []
    for (const candidate of scanFileMentions(text)) {
      const file = await resolveCandidateFile(candidate, cwd)
      signal.throwIfAborted()
      if (file) mentions.push({ ...file, start: candidate.start })
    }
    return mentions
  }
}
