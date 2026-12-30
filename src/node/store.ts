import { randomBytes } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { z } from 'zod'
import type { MaterialBackupState, WatchEvent, WorkbenchSnapshot } from '../core/contract.js'
import { emptyRecord } from '../core/graph.js'
import {
  workbenchRecord, type ReadonlyWorkbenchRecord, type StoredMaterial, type WorkbenchRecord,
} from '../core/schema.js'
import type { WatchSessionEvent } from './activity.js'

const STORAGE_VERSION = 1

export const storedWorkbenchDocument = z.strictObject({
  version: z.literal(STORAGE_VERSION),
  record: workbenchRecord,
})

/** The folder that a path leads to. Under two names it would have two queues, and one change would undo another. */
export function workspaceKey(cwd: string): string {
  if (!isAbsolute(cwd)) throw new TypeError(`The folder of a canvas has to be an absolute path: ${cwd}`)
  return realPath(resolve(cwd))
}

function realPath(path: string): string {
  try {
    return realpathSync.native(path)
  } catch {
    // What does not exist yet has its place in a folder that does.
    const parent = dirname(path)
    return parent === path ? path : join(realPath(parent), basename(path))
  }
}

export interface WorkbenchFileIO {
  fingerprint?(filePath: string, signal?: AbortSignal): Promise<string | null>
  read(filePath: string, signal?: AbortSignal): Promise<WorkbenchRecord | undefined>
  write(filePath: string, record: WorkbenchRecord): Promise<void>
}

export const defaultWorkbenchFileIO: WorkbenchFileIO = {
  async fingerprint(filePath, signal) {
    signal?.throwIfAborted()
    try {
      const st = await stat(filePath, { bigint: true })
      signal?.throwIfAborted()
      return `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return null
      throw error
    }
  },
  async read(filePath, signal) {
    let raw: string
    try {
      raw = await readFile(filePath, { encoding: 'utf8', signal })
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return undefined
      throw error
    }
    return storedWorkbenchDocument.parse(JSON.parse(raw)).record
  },
  async write(filePath, record) {
    const validated = workbenchRecord.parse(record)
    await mkdir(dirname(filePath), { recursive: true })
    const temp = `${filePath}.${randomBytes(6).toString('hex')}.tmp`
    const payload = `${JSON.stringify({ version: STORAGE_VERSION, record: validated }, null, 2)}\n`
    try {
      await writeFile(temp, payload, { encoding: 'utf8', flag: 'wx' })
      await rename(temp, filePath)
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined)
      throw error
    }
  },
}

interface WorkspaceProjectionData {
  readonly materials: WorkbenchSnapshot['materials']
  readonly annotations: WorkbenchSnapshot['annotations']
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

/** Serialize changes per workspace and publish committed records alongside session-scoped updates. */
export class WorkbenchStore {
  private readonly pending = new Map<string, Promise<void>>()
  private readonly recordCache = new Map<string, { readonly fingerprint: string | null; readonly record: ReadonlyWorkbenchRecord }>()
  private readonly workspaceGenerations = new Map<string, number>()
  private readonly workspaceProjections = new Map<string, {
    readonly gen: number
    readonly promise: Promise<WorkspaceProjectionData>
  }>()
  private readonly workspaceListeners = new Map<string, Set<() => void>>()
  private readonly sessionListeners = new Map<string, Set<() => void>>()
  private readonly lifetime = new AbortController()

  /** The canvas and its originals are in the folder `dirName` of a workspace. */
  constructor(private readonly dirName: string, private readonly io: WorkbenchFileIO = defaultWorkbenchFileIO) {}

  /** The folder with the originals that a workspace keeps itself. */
  attachmentsDir(cwd: string): string {
    return join(workspaceKey(cwd), this.dirName, 'attachments')
  }

  /** What is on a canvas. To change it, use `update`. */
  async read(cwd: string, signal?: AbortSignal): Promise<ReadonlyWorkbenchRecord> {
    const key = workspaceKey(cwd)
    const filePath = this.filePath(key)
    if (!this.io.fingerprint) {
      return (await this.io.read(filePath, signal)) ?? emptyRecord()
    }
    const fp = await this.io.fingerprint(filePath, signal)
    signal?.throwIfAborted()
    const cached = this.recordCache.get(key)
    if (cached && cached.fingerprint === fp) return cached.record
    const record = fp === null
      ? emptyRecord()
      : (await this.io.read(filePath, signal)) ?? emptyRecord()
    signal?.throwIfAborted()
    this.recordCache.set(key, { fingerprint: fp, record })
    return record
  }

  async serial<T>(cwd: string, signal: AbortSignal, operation: () => T | Promise<T>): Promise<T> {
    const key = workspaceKey(cwd)
    const result = (this.pending.get(key) ?? Promise.resolve()).then(() => {
      this.lifetime.signal.throwIfAborted()
      signal.throwIfAborted()
      return operation()
    })
    const tail = result.then(() => undefined, () => undefined)
    this.pending.set(key, tail)
    try {
      return await result
    } finally {
      if (this.pending.get(key) === tail) this.pending.delete(key)
    }
  }

  async update<T>(
    cwd: string,
    signal: AbortSignal,
    change: (draft: WorkbenchRecord) => T | Promise<T>,
  ): Promise<T> {
    return this.serial(cwd, signal, async () => {
      const key = workspaceKey(cwd)
      const filePath = this.filePath(key)
      const current = await this.read(cwd, signal)
      const draft = structuredClone(current) as WorkbenchRecord
      const value = await change(draft)
      signal.throwIfAborted()
      this.lifetime.signal.throwIfAborted()
      await this.io.write(filePath, draft)
      if (this.io.fingerprint) {
        try {
          const fp = await this.io.fingerprint(filePath)
          this.recordCache.set(key, { fingerprint: fp, record: structuredClone(draft) })
        } catch {
          this.recordCache.delete(key)
        }
      }
      this.notifyWorkspace(cwd)
      return value
    })
  }

  notifyWorkspace(cwd: string): void {
    const key = workspaceKey(cwd)
    this.workspaceGenerations.set(key, (this.workspaceGenerations.get(key) ?? 0) + 1)
    this.workspaceProjections.delete(key)
    for (const listener of this.workspaceListeners.get(key) ?? []) listener()
  }

  notifySession(sessionId: string): void {
    for (const listener of this.sessionListeners.get(sessionId) ?? []) listener()
  }

  async *watch(
    sessionId: string,
    cwd: string,
    readSession: (everything: boolean) => WatchSessionEvent | null,
    callerSignal: AbortSignal,
    backupState: (material: StoredMaterial) => Promise<MaterialBackupState | undefined>,
  ): AsyncIterable<WatchEvent> {
    const key = workspaceKey(cwd)
    const signal = AbortSignal.any([callerSignal, this.lifetime.signal])
    signal.throwIfAborted()
    const wsListeners = this.workspaceListeners.get(key) ?? new Set<() => void>()
    this.workspaceListeners.set(key, wsListeners)
    const sessListeners = this.sessionListeners.get(sessionId) ?? new Set<() => void>()
    this.sessionListeners.set(sessionId, sessListeners)

    let recordDirty = true
    let sessionDirty = true
    let cachedData: {
      readonly materials: WorkbenchSnapshot['materials']
      readonly annotations: WorkbenchSnapshot['annotations']
    } | undefined
    let wake: (() => void) | undefined
    const onWorkspaceChange = () => {
      recordDirty = true
      wake?.()
    }
    const onSessionChange = () => {
      sessionDirty = true
      wake?.()
    }
    // Also when nobody asks for the next event any more, which leaves the rest of this function waiting for good.
    const leave = () => {
      if (!wsListeners.delete(onWorkspaceChange)) return
      signal.removeEventListener('abort', leave)
      if (wsListeners.size === 0) {
        this.workspaceListeners.delete(key)
        this.workspaceProjections.delete(key)
      }
      sessListeners.delete(onSessionChange)
      if (sessListeners.size === 0) this.sessionListeners.delete(sessionId)
      wake?.()
    }
    wsListeners.add(onWorkspaceChange)
    sessListeners.add(onSessionChange)
    signal.addEventListener('abort', leave)
    try {
      while (!signal.aborted) {
        if (!recordDirty && !sessionDirty) await new Promise<void>((resolve) => { wake = resolve })
        wake = undefined
        if (signal.aborted) return
        if (recordDirty || cachedData === undefined) {
          recordDirty = false
          const targetGen = this.workspaceGenerations.get(key) ?? 0
          let projected: WorkspaceProjectionData
          try {
            projected = await raceAbort(this.loadWorkspaceProjection(key, cwd, targetGen, backupState), signal)
          } catch (error) {
            if (signal.aborted) return
            throw error
          }
          if (signal.aborted) return
          cachedData = projected
          sessionDirty = false
          const full = readSession(true)
          if (full?.kind === 'session') {
            yield {
              kind: 'snapshot',
              snapshot: {
                materials: cachedData.materials,
                annotations: cachedData.annotations,
                activity: full.activity,
                ...(full.inputError === undefined ? {} : { inputError: full.inputError }),
              },
            }
          }
          continue
        }
        sessionDirty = false
        const event = readSession(false)
        if (event !== null) yield event
      }
    } finally {
      leave()
    }
  }

  private loadWorkspaceProjection(
    key: string,
    cwd: string,
    gen: number,
    backupState: (material: StoredMaterial) => Promise<MaterialBackupState | undefined>,
  ): Promise<WorkspaceProjectionData> {
    const existing = this.workspaceProjections.get(key)
    if (existing?.gen === gen) return existing.promise
    const promise = (async () => {
      const record = await this.read(cwd, this.lifetime.signal)
      this.lifetime.signal.throwIfAborted()
      const materials = await Promise.all(record.materials.map(async ({ attachmentId, image, ...material }, index) => {
        const state = await backupState(record.materials[index]!)
        return state !== undefined ? { ...material, backupState: state } : material
      }))
      this.lifetime.signal.throwIfAborted()
      return { materials, annotations: record.annotations }
    })()
    const entry = { gen, promise }
    this.workspaceProjections.set(key, entry)
    void promise.catch(() => {
      if (this.workspaceProjections.get(key) === entry) this.workspaceProjections.delete(key)
    })
    return promise
  }

  private filePath(key: string): string {
    return join(key, this.dirName, 'workbench.json')
  }

  async close(): Promise<void> {
    this.lifetime.abort()
    this.workspaceProjections.clear()
    this.recordCache.clear()
    await Promise.all(this.pending.values())
  }
}
