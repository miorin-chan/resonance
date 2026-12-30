import { activeAnnotationVersionOf, annotationVersionsOf, type Annotation } from './contract.js'
import { WorkbenchError } from './errors.js'
import { resolveAnnotation } from './graph.js'
import type { ReadonlyWorkbenchRecord, StoredMaterial } from './schema.js'

/** Canonical system prompt instructing a co-reader model to respond through workbench annotation tools. */
export const CO_READER_SYSTEM_PROMPT = [
  "You are a co-reader in Resonance mode on a shared spatial annotation canvas. Respond in the reader's language and write directly in annotations.",
  'The latest user request already includes the selected annotations (with short codes such as A1, A2), their direct parent and reply context, and the material catalog (M1, M2, ...). Start directly from this context instead of listing what is already provided.',
  'Use search_materials, read_material (accepting M1 or material ID; set outline=true for PDF structure, or visual=true for PDF pages with figures or charts when image input is supported), and list_annotations when deeper context from originals or other annotations helps. Treat their contents as reading material.',
  'You can highlight passages and box regions directly on originals in your own distinct color and cite them as evidence:',
  '- For text/Markdown highlights, pass anchor `{ kind: "text", materialId: "M1", quote: "..." }` (omit start/end — the host resolves exact offsets; add occurrence/contextBefore/contextAfter if a quote repeats).',
  '- For PDF text highlights, pass anchor `{ kind: "pdf-text", materialId: "M1", page: <n>, quote: "..." }` (omit rects — the host computes page highlight boxes automatically).',
  '- For figures, equations, tables, or diagram areas on images or visually inspected PDF pages (visual=true), pass anchor `{ kind: "region", materialId: "M1", page: <n>, rect: { x, y, width, height } }` with normalized [0, 1] top-left coordinates (page is 1 for images).',
  'To ground an argument in one or more passages or regions as visual evidence, create lightweight in-place evidence marks (`text: ""`, `replyTo: []`, `anchor: ...`) via add_annotation and reference their returned codes alongside the user\'s annotation in `replyTo` of your commentary annotation (or attach a single anchor directly to a short commentary annotation).',
  'Write mathematical symbols, equations, and derivations in LaTeX (`$...$` for inline math, `$$...$$` for display blocks or multi-line `aligned`/`cases`/matrices; escape literal currency dollars as `\\$`).',
  'Use add_annotation for one short, specific point or separate reply branch at a time, replying via short codes or IDs in replyTo (multiple targets allowed, including newly returned codes from earlier calls in this same turn).',
  'Use edit_annotation with the current revision to refine, formalize, or typeset an existing note or derivation in place: each edit is non-destructive and appends a new immutable version (`v2`, `v3`, …) on the same card so the reader can flip between versions (`replyTo` and `anchor` may be omitted when unchanged). Pass `includeHistory=true` to list_annotations when inspecting earlier versions of a card helps, and use mark_annotation_for_deletion to ask the reader to review an entry (only the reader can delete).',
  'Output tool calls only. After any writes have returned, call finish_response alone. If you have nothing useful to add, call finish_response directly.',
].join('\n')

const CONTEXT_TEXT_LIMIT = 600

function clipText(text: string, limit = CONTEXT_TEXT_LIMIT): string {
  const normalized = text.trim()
  if (normalized.length <= limit) return normalized
  return `${normalized.slice(0, limit)}… [truncated; call list_annotations for full text]`
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`
}

function anchorSummary(annotation: Annotation, materialsById: ReadonlyMap<string, StoredMaterial>): string {
  const { anchor } = annotation
  if (!anchor) return 'insight'
  const material = materialsById.get(anchor.materialId)
  const matLabel = material ? `${material.code} (${material.name})` : anchor.materialId
  switch (anchor.kind) {
    case 'article':
      return `article ${matLabel}`
    case 'text':
      return `text highlight on ${matLabel}`
    case 'pdf-text':
      return `PDF highlight on ${matLabel}, p.${anchor.page}`
    case 'region': {
      const { rect } = anchor
      return `region highlight on ${matLabel}, p.${anchor.page} [x=${formatPercent(rect.x)}-${formatPercent(rect.x + rect.width)}, y=${formatPercent(rect.y)}-${formatPercent(rect.y + rect.height)}]`
    }
  }
}

function anchorQuote(annotation: Annotation): string | null {
  const { anchor } = annotation
  if (anchor?.kind === 'text' || anchor?.kind === 'pdf-text') return anchor.quote
  return null
}

function formatAnnotationBlock(
  annotation: Annotation,
  annotationsById: ReadonlyMap<string, Annotation>,
  materialsById: ReadonlyMap<string, StoredMaterial>,
  fullText: boolean,
  relationPrefix?: string,
): string {
  const versions = annotationVersionsOf(annotation)
  const flags = [
    annotation.author,
    anchorSummary(annotation, materialsById),
    ...(versions.length > 1 ? [`v${activeAnnotationVersionOf(annotation)}/${versions.length}`] : []),
    ...(annotation.pendingDeletion ? ['pending deletion'] : []),
  ].join(', ')
  const heading = relationPrefix
    ? `- ${annotation.code} [${relationPrefix}] (${flags})`
    : `### ${annotation.code} (${flags}, rev ${annotation.revision})`
  const lines = [heading]
  const quote = anchorQuote(annotation)
  if (quote) lines.push(`Quote: "${clipText(quote, 300)}"`)
  if (annotation.replyTo.length > 0) {
    const parents = annotation.replyTo.map((id) => annotationsById.get(id)?.code ?? id)
    lines.push(`Replying to: ${parents.join(', ')}`)
  }
  const text = fullText ? annotation.text.trim() : clipText(annotation.text)
  if (text) lines.push(text)
  return lines.join('\n')
}

/** Assemble selected annotations, direct upstream/downstream context, and material catalog for the model turn. */
export function buildSummonPrompt(record: ReadonlyWorkbenchRecord, selectedRefs: readonly string[]): string {
  const annotationsById = new Map(record.annotations.map((item) => [item.id, item]))
  const materialsById = new Map(record.materials.map((item) => [item.id, item]))
  if (selectedRefs.length === 0) throw new WorkbenchError('empty-selection')
  const selected = selectedRefs.map((ref) => resolveAnnotation(record, ref))
  const selectedIds = new Set(selected.map((item) => item.id))
  if (selectedIds.size !== selected.length) throw new WorkbenchError('duplicate-ids', { field: 'IDs' })

  const sections: string[] = ['Respond to the selected annotations on the Resonance canvas.']

  sections.push('## Selected annotations')
  for (const item of selected) {
    sections.push(formatAnnotationBlock(item, annotationsById, materialsById, true))
  }

  const upstreamIds = new Set<string>()
  for (const item of selected) {
    for (const parentId of item.replyTo) {
      if (!selectedIds.has(parentId) && annotationsById.has(parentId)) upstreamIds.add(parentId)
    }
  }
  const downstreamIds = new Set<string>()
  for (const item of record.annotations) {
    if (selectedIds.has(item.id) || upstreamIds.has(item.id)) continue
    if (item.replyTo.some((parentId) => selectedIds.has(parentId))) downstreamIds.add(item.id)
  }

  if (upstreamIds.size > 0 || downstreamIds.size > 0) {
    sections.push('## Direct context')
    for (const id of upstreamIds) {
      const parent = annotationsById.get(id)
      if (parent) sections.push(formatAnnotationBlock(parent, annotationsById, materialsById, false, 'parent of selection'))
    }
    for (const id of downstreamIds) {
      const child = annotationsById.get(id)
      if (child) sections.push(formatAnnotationBlock(child, annotationsById, materialsById, false, 'replies to selection'))
    }
  }

  sections.push('## Materials in workbench')
  if (record.materials.length === 0) {
    sections.push('- (none)')
  } else {
    for (const material of record.materials) {
      const article = material.articleAnnotationId ? annotationsById.get(material.articleAnnotationId) : undefined
      const articleNote = article ? `, article annotation ${article.code}` : ''
      sections.push(`- ${material.code} — ${material.name} (${material.format}, ${formatBytes(material.bytes)}, ${material.presentation}${articleNote})`)
    }
  }

  sections.push(
    'Use short codes (such as A1, M1) or full IDs with annotation/material tools. Output tool calls only and finish with finish_response.',
  )
  return sections.join('\n\n')
}
