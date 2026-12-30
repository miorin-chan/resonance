/** Everything a workbench can refuse, with the sentence for models and logs. People read the labels of their language. */
const MESSAGES = {
  'workspace-required': 'Open a Resonance session inside a workspace directory.',
  'material-not-found': 'This original does not belong to the current workbench.',
  'material-source-missing': 'The original file is missing.',
  'annotation-not-found': 'This annotation is no longer in the workbench.',
  'annotation-version-not-found': 'This annotation version does not exist.',
  'annotation-conflict': 'This annotation has changed. Review its latest revision.',
  'insight-empty': 'An insight needs text or an original position.',
  'self-reply': 'An annotation cannot reply to itself.',
  'reply-cycle': 'Annotations cannot form a reply cycle.',
  'anchor-format-mismatch': 'The position does not match the original format.',
  'article-anchor-fixed': 'The article annotation stays linked to its original.',
  'quote-mismatch': 'The quoted text does not match the original.',
  'too-many-files': 'A submission can include at most {max} attachments.',
  'text-too-long': 'An insight must be at most {max} characters.',
  'file-too-large': 'Each original must be 20 MiB or smaller.',
  'file-length-changed': 'The original file length changed.',
  'empty-selection': 'Select at least one annotation.',
  'duplicate-ids': '{field} must be distinct.',
  'response-busy': 'Wait for the current response or stop it first.',
  'no-active-response': 'The workbench has no active response.',
  'no-tool-calls': 'The model returned no tool calls. Use annotation tools and finish_response.',
  'pdf-page-out-of-range': 'This PDF has {pages} pages.',
  'rect-out-of-bounds': 'The rectangle must be inside the page.',
  'text-span-mismatch': 'The text span must match the quote length.',
  'annotation-inline-unsupported': 'This annotation cannot be inlined.',
  // What only a host can say about its own connections, sessions and uploads.
  'workbench-unavailable': 'The Resonance workbench is unavailable.',
  'owner-only': 'Only its owner can open this workbench.',
  'wrong-session': 'Open a Resonance session.',
  'tools-unavailable': 'The Resonance tools are unavailable.',
  'pending-messages': 'Clear pending chat messages before summoning the model.',
  'retry-while-busy': 'Wait for the current turn to finish before retrying the save.',
  'staged-upload-missing': 'The uploaded file is no longer available. Please upload it again.',
} as const

export type WorkbenchErrorCode = keyof typeof MESSAGES
export const WORKBENCH_ERROR_CODES = Object.keys(MESSAGES) as readonly WorkbenchErrorCode[]

/** The numbers and names that the sentence of an error mentions. */
export type WorkbenchErrorParams = Readonly<Record<string, string | number>>

export interface ClassifiedWorkbenchError {
  readonly code: WorkbenchErrorCode
  readonly params?: WorkbenchErrorParams
}

export class WorkbenchError extends Error {
  readonly code: WorkbenchErrorCode
  readonly params?: WorkbenchErrorParams

  constructor(code: WorkbenchErrorCode, params?: WorkbenchErrorParams, options?: ErrorOptions) {
    super(MESSAGES[code].replace(/\{(\w+)\}/g, (name, key: string) => String(params?.[key] ?? name)), options)
    this.name = 'WorkbenchError'
    this.code = code
    if (params !== undefined) this.params = params
  }
}

function isErrorParams(value: unknown): value is WorkbenchErrorParams {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  return Object.values(value).every((v) => typeof v === 'string' || typeof v === 'number')
}

/**
 * What a `WorkbenchError` says, or `null` for any other error.
 * One that comes from a server is recognized too, as long as it still has its `code` and `params`.
 */
export function classifyWorkbenchError(error: unknown): ClassifiedWorkbenchError | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null
  const { code, params } = error as { readonly code: unknown; readonly params?: unknown }
  if (typeof code !== 'string' || !Object.hasOwn(MESSAGES, code)) return null
  return { code: code as WorkbenchErrorCode, ...(isErrorParams(params) ? { params } : {}) }
}
