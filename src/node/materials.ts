import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { constants, copyFile, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { BYTE_LIMIT, type MaterialBackupState } from '../core/contract.js'
import { WorkbenchError } from '../core/errors.js'
import type { MaterialDraft } from '../core/graph.js'
import { mentionFallbackPaths, type FileMentionCandidate } from '../core/mentions.js'
import type { StoredMaterial } from '../core/schema.js'

/** A stored original. A picture may come with its type and size. */
export type BlobRef = Pick<StoredMaterial, 'attachmentId' | 'name' | 'bytes' | 'image'>

/** Where originals live. */
export interface MaterialBlobStore {
  /** If the original is gone, this fails with the code `ENOENT`, like the read of any file. */
  read(ref: BlobRef, signal: AbortSignal): AsyncIterable<Uint8Array>
  save(file: { readonly name: string; readonly data: AsyncIterable<Uint8Array> }, signal: AbortSignal): Promise<BlobRef>
  /** The file of an original on this machine, to copy it quickly and to see whether it is still there. */
  hostPath?(ref: BlobRef): string | undefined
}

/** A file that is still to be saved. A `File` of the web is one. */
export interface OriginalSource {
  readonly name: string
  stream(): AsyncIterable<Uint8Array> | ReadableStream<Uint8Array>
}

/**
 * The file of an original in a folder. A store may use any ids: some look like paths, some are too long for a file name,
 * and `A` and `a` are the same file on many disks.
 */
function fileIn(dir: string, { attachmentId }: Pick<BlobRef, 'attachmentId'>): string {
  const name = attachmentId.replace(/[^a-z\d._-]|\.+$/gu, (part) => Buffer.from(part).toString('hex').replace(/../g, '%$&'))
  return join(dir, name.length <= 200 ? name : createHash('sha256').update(attachmentId).digest('hex'))
}

/** Writes a file, whole or not at all. */
async function placeFile(path: string, write: (path: string) => Promise<void>): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temp = `${path}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await write(temp)
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}

/** Keeps originals as the files of one folder. */
export function createDirectoryBlobStore(dir: string): MaterialBlobStore {
  const root = resolve(dir)
  return {
    async *read(ref, signal) {
      yield* createReadStream(fileIn(root, ref), { signal })
    },
    async save({ name, data }, signal) {
      const attachmentId = randomUUID()
      const path = fileIn(root, { attachmentId })
      await placeFile(path, (temp) => writeFile(temp, data, { flag: 'wx', signal }))
      return { attachmentId, name, bytes: (await stat(path)).size }
    },
    hostPath: (ref) => fileIn(root, ref),
  }
}

type FileKind = Pick<MaterialDraft, 'format' | 'mediaType'>
const markdown: FileKind = { format: 'markdown', mediaType: 'text/markdown' }
const text: FileKind = { format: 'text', mediaType: 'text/plain' }
const FILE_KINDS: Readonly<Record<string, FileKind>> = {
  '.pdf': { format: 'pdf', mediaType: 'application/pdf' },
  '.md': markdown,
  '.markdown': markdown,
  '.txt': text,
  '.rst': text,
  '.tex': text,
  '.csv': text,
  '.tsv': text,
  '.json': text,
  '.xml': text,
  '.html': text,
  '.htm': text,
  '.log': text,
  '.png': { format: 'image', mediaType: 'image/png' },
  '.jpeg': { format: 'image', mediaType: 'image/jpeg' },
  '.jpg': { format: 'image', mediaType: 'image/jpeg' },
  '.webp': { format: 'image', mediaType: 'image/webp' },
  '.gif': { format: 'image', mediaType: 'image/gif' },
}
const OTHER_FILE: FileKind = { format: 'file', mediaType: 'application/octet-stream' }

/** No file has a longer name, but a request can say so, and every prompt repeats the names of the originals. */
function shortName(name: string): string {
  // A character may take two places in a string, and half of one is no text.
  return name.length <= 255 ? name : `${name.slice(0, 239).replace(/[\uD800-\uDBFF]$/, '')}…${extname(name).slice(0, 15)}`
}

/** Tells from its name how the canvas shows a stored original, unless it is known to be a picture. */
export function describeOriginal({ attachmentId, name: fullName, bytes, image }: BlobRef): MaterialDraft {
  if (bytes > BYTE_LIMIT) throw new WorkbenchError('file-too-large')
  const name = shortName(fullName)
  if (image !== undefined) return { attachmentId, name, bytes, image, format: 'image', mediaType: image.mediaType }
  const extension = extname(name).toLowerCase()
  return { attachmentId, name, bytes, ...(FILE_KINDS[extension] ?? OTHER_FILE) }
}

function isMissingFile(error: unknown): boolean {
  const code = (error as { readonly code?: unknown } | null)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/** Reads all of an original, which has to be as long as it was when it was saved. */
async function readWhole(blobs: MaterialBlobStore, material: StoredMaterial, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(material.bytes)
  let length = 0
  try {
    for await (const chunk of blobs.read(material, signal)) {
      if (length + chunk.byteLength <= bytes.byteLength) bytes.set(chunk, length)
      length += chunk.byteLength
    }
  } catch (error) {
    if (!signal.aborted && isMissingFile(error)) throw new WorkbenchError('material-source-missing')
    throw error
  }
  signal.throwIfAborted()
  if (length !== bytes.byteLength) throw new WorkbenchError('file-length-changed')
  return bytes
}

/** Reads an original from the folder of its workspace, or else from the store outside of it, if there is one. */
export async function readOriginal(
  dir: string, blobs: MaterialBlobStore | undefined, material: StoredMaterial, signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  try {
    return await readWhole(createDirectoryBlobStore(dir), material, signal)
  } catch (error) {
    if (blobs === undefined || !(error instanceof WorkbenchError) || error.code !== 'material-source-missing') throw error
  }
  return readWhole(blobs, material, signal)
}

function hostPathOf(blobs: MaterialBlobStore, material: StoredMaterial): string | undefined {
  try {
    return blobs.hostPath?.(material)
  } catch {
    return undefined
  }
}

/** Without a store outside of the workspace there is nothing to back up, so an original is there or it is missing. */
export async function inspectMaterialBackupState(
  dir: string, blobs: MaterialBlobStore | undefined, material: StoredMaterial,
): Promise<MaterialBackupState | undefined> {
  if ((await sizeOfFile(fileIn(dir, material))) === material.bytes) return blobs === undefined ? undefined : 'workspace'
  if (blobs === undefined) return 'missing'
  const hostPath = hostPathOf(blobs, material)
  return hostPath !== undefined && (await sizeOfFile(hostPath)) === null ? 'missing' : 'global'
}

export async function backupMaterialToWorkspace(
  dir: string, blobs: MaterialBlobStore, material: StoredMaterial, signal: AbortSignal,
): Promise<'already-backed-up' | 'cloned' | 'copied'> {
  signal.throwIfAborted()
  const path = fileIn(dir, material)
  if ((await sizeOfFile(path)) === material.bytes) return 'already-backed-up'
  const hostPath = hostPathOf(blobs, material)
  const cloned = hostPath !== undefined && (await sizeOfFile(hostPath)) === material.bytes
  await placeFile(path, async (temp) => {
    if (cloned) await copyFile(hostPath, temp, constants.COPYFILE_FICLONE)
    else await writeFile(temp, await readWhole(blobs, material, signal), { flag: 'wx' })
    signal.throwIfAborted()
  })
  return cloned ? 'cloned' : 'copied'
}

/** Takes an original out of the folder of its workspace. */
export async function removeFromWorkspace(dir: string, original: Pick<BlobRef, 'attachmentId'>): Promise<void> {
  await rm(fileIn(dir, original), { force: true })
}

/** Takes the copy of an original out of the folder of its workspace, unless the store has lost its own. */
export async function removeWorkspaceCopy(
  dir: string, blobs: MaterialBlobStore, material: StoredMaterial, signal: AbortSignal,
): Promise<void> {
  try {
    for await (const _ of blobs.read(material, signal)) break
  } catch (error) {
    if (!signal.aborted && isMissingFile(error)) throw new WorkbenchError('material-source-missing')
    throw error
  }
  await removeFromWorkspace(dir, material)
}

const NO_FILE_CODES = new Set(['ENOENT', 'ENOTDIR', 'ENAMETOOLONG', 'EINVAL'])

async function sizeOfFile(path: string): Promise<number | null> {
  try {
    const info = await stat(path)
    return info.isFile() ? info.size : null
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code && NO_FILE_CODES.has(code)) return null
    throw error
  }
}

export interface ResolvedHostFile {
  readonly path: string
  readonly end: number
}

function hostPathFrom(cwd: string, raw: string): string {
  return isAbsolute(raw) || /^[A-Za-z]:[/\\]/.test(raw) || raw.startsWith('\\\\') ? raw : resolve(cwd, raw)
}

/**
 * Resolve a scanned `@file` mention against the workspace root.
 * Returns `null` when the token does not point to an existing regular file.
 */
export async function resolveCandidateFile(candidate: FileMentionCandidate, cwd: string): Promise<ResolvedHostFile | null> {
  const attempts = [
    { raw: candidate.path, end: candidate.end },
    ...(candidate.quoted ? [] : mentionFallbackPaths(candidate.path).map((raw) => ({ raw, end: candidate.start + 1 + raw.length }))),
  ]
  for (const { raw, end } of attempts) {
    const path = hostPathFrom(cwd, raw)
    const size = await sizeOfFile(path)
    if (size === null) continue
    if (size > BYTE_LIMIT) throw new WorkbenchError('file-too-large')
    return { path, end }
  }
  return null
}

/** A file of this machine, to be saved as an original. */
export function hostFile(path: string, signal: AbortSignal): OriginalSource {
  return { name: basename(path), stream: () => createReadStream(path, { signal }) }
}

/** Saves a file of at most 20 MiB. */
export async function saveOriginal(blobs: MaterialBlobStore, source: OriginalSource, signal: AbortSignal): Promise<BlobRef> {
  signal.throwIfAborted()

  async function* limited(): AsyncIterable<Uint8Array> {
    let total = 0
    // Node iterates over the streams of the web too, which TypeScript's browser types leave out.
    for await (const chunk of source.stream() as AsyncIterable<Uint8Array>) {
      signal.throwIfAborted()
      total += chunk.byteLength
      if (total > BYTE_LIMIT) throw new WorkbenchError('file-too-large')
      yield chunk
    }
  }

  return blobs.save({ name: source.name, data: limited() }, signal)
}
