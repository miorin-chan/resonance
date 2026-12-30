import { memo, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { BYTE_LIMIT, MAX_FILES, MAX_TEXT, type Submission } from '../core/contract.js'
import { WorkbenchError } from '../core/errors.js'
import { formatWorkbenchError, type Translate } from '../core/format.js'
import { useResonancePrimitives } from './primitives.js'

export interface ComposerProps {
  /** What people have attached, dropped or pasted, and not sent yet. */
  readonly files: readonly File[]
  /** Whether files hang over the canvas, ready to be dropped. */
  readonly dropping: boolean
  readonly setFiles: Dispatch<SetStateAction<readonly File[]>>
  onSubmit(submission: Submission): Promise<void>
  t: Translate
}

/** `crypto.randomUUID` is missing on pages that come over plain HTTP. */
function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

function checkSubmission({ text, files }: Submission): void {
  if (files.length > MAX_FILES) {
    throw new WorkbenchError('too-many-files', { max: MAX_FILES })
  }
  if (files.some((file) => file.size > BYTE_LIMIT)) {
    throw new WorkbenchError('file-too-large')
  }
  if (text.length > MAX_TEXT) {
    throw new WorkbenchError('text-too-long', { max: MAX_TEXT })
  }
}

function AttachIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
      <path d="M8 3v10M3 8h10" />
    </svg>
  )
}

function SendIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 13V3.5M3.8 7.5L8 3.3l4.2 4.2" />
    </svg>
  )
}

/** The input box of a canvas whose host has none: it puts notes and files on the canvas and calls no model. */
export const Composer = memo(function Composer({ files, dropping, setFiles, onSubmit, t }: ComposerProps) {
  const { CloseIcon, FileTypeIcon, Tooltip } = useResonancePrimitives()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ readonly submission: Submission; readonly reason: unknown } | null>(null)
  const boxRef = useRef<HTMLFormElement | null>(null)
  const textRef = useRef<HTMLTextAreaElement | null>(null)
  const pickerRef = useRef<HTMLInputElement | null>(null)

  const fitText = () => {
    const field = textRef.current
    if (!field) return
    field.style.blockSize = 'auto'
    // Without a box, as in a tab that is still hidden, there is nothing to measure.
    if (field.scrollHeight > 0) field.style.blockSize = `${field.scrollHeight}px`
  }
  useLayoutEffect(fitText, [text])

  useLayoutEffect(() => {
    const box = boxRef.current
    const canvas = box?.closest<HTMLElement>('.resonance-canvas')
    if (!box || !canvas) return
    const observer = new ResizeObserver((entries) => {
      // The canvas has got its styles, has come into sight, or has another width.
      if (entries.some(({ target }) => target === canvas)) fitText()
      // Everything else at the bottom edge moves up by the height of this box.
      canvas.style.setProperty('--rc-composer-height', `${box.offsetHeight + 12}px`)
    })
    observer.observe(canvas)
    observer.observe(box)
    return () => {
      observer.disconnect()
      canvas.style.removeProperty('--rc-composer-height')
    }
  }, [])

  const attach = (added: readonly File[]) => setFiles((prev) => [...prev, ...added])
  const empty = !text.trim() && files.length === 0
  // Files that were dropped meanwhile do not hide that nothing has been saved.
  const failed = failure?.submission.text === text && failure.submission.files.every((file) => files.includes(file)) ? failure : null

  async function send() {
    if (busy || empty) return
    // The same content keeps its id: a host may have saved it although its answer got lost.
    const submission = failed?.submission.files.length === files.length ? failed.submission : { id: randomId(), text, files }
    setBusy(true)
    setFailure(null)
    try {
      checkSubmission(submission)
      await onSubmit(submission)
      setText('')
      setFiles((prev) => prev.filter((file) => !submission.files.includes(file)))
    } catch (reason) {
      setFailure({ submission, reason })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      ref={boxRef}
      className="rc-composer"
      data-dropping={dropping || undefined}
      onPointerDown={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      {files.length > 0 && (
        <ul className="rc-composer-files">
          {files.map((file, index) => (
            <li key={`${index}:${file.name}`} className="rc-composer-file">
              <FileTypeIcon path={file.name} size={14} />
              <span className="rc-composer-file-name">{file.name}</span>
              <button
                type="button"
                className="rc-icon-btn"
                aria-label={t('composerDetach', { name: file.name })}
                disabled={busy}
                onClick={(e) => {
                  setFiles((prev) => prev.filter((other) => other !== file))
                  // The button goes away. A key that pressed it leaves the focus here, and a finger opens no keyboard.
                  if (e.detail === 0) textRef.current?.focus()
                }}
              >
                <CloseIcon size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="rc-composer-row">
        <input
          ref={pickerRef}
          className="rc-file-picker"
          type="file"
          multiple
          hidden
          onChange={(e) => {
            attach([...(e.currentTarget.files ?? [])])
            e.currentTarget.value = ''
          }}
        />
        <Tooltip label={t('composerAttach')}>
          <button
            type="button"
            className="rc-composer-btn"
            aria-label={t('composerAttach')}
            disabled={busy}
            onClick={() => pickerRef.current?.click()}
          >
            <AttachIcon />
          </button>
        </Tooltip>
        <textarea
          ref={textRef}
          className="rc-composer-text"
          rows={1}
          value={text}
          readOnly={busy}
          placeholder={t('composerPlaceholder')}
          aria-label={t('composerPlaceholder')}
          onChange={(e) => setText(e.currentTarget.value)}
          onPaste={(e) => {
            const { files: pasted, types } = e.clipboardData
            // Cells of a spreadsheet come with a picture of themselves, but people paste them for what they say.
            if (busy || pasted.length === 0 || (types.includes('text/plain') && types.includes('text/html'))) return
            e.preventDefault()
            attach([...pasted])
          }}
          onKeyDown={(e) => {
            // Safari reports the key that ends an IME composition only by this code.
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return
            // On a phone the key starts a new line, as in every other text there.
            if (!e.metaKey && !e.ctrlKey && matchMedia('(pointer: coarse)').matches) return
            e.preventDefault()
            void send()
          }}
        />
        <Tooltip label={t('composerSend')}>
          <button type="submit" className="rc-composer-btn rc-composer-send" aria-label={t('composerSend')} disabled={busy || empty}>
            <SendIcon />
          </button>
        </Tooltip>
      </div>
      {failed && <p className="rc-error-text" role="alert">{formatWorkbenchError(failed.reason, 'saveMaterialsError', t)}</p>}
    </form>
  )
})
