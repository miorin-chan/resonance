import {
  cloneElement, createContext, useContext,
  type ButtonHTMLAttributes, type ComponentType, type ForwardRefExoticComponent,
  type JSX, type ReactElement, type ReactNode, type RefAttributes,
} from 'react'
import type { MarkdownLabels } from '../core/format.js'

export type ButtonProps = {
  readonly variant?: 'primary' | 'ghost' | 'outline'
  readonly size?: 'md' | 'sm'
} & ButtonHTMLAttributes<HTMLButtonElement> & RefAttributes<HTMLButtonElement>

export interface TooltipProps {
  /** A function if the text changes while the tooltip shows. */
  readonly label: string | (() => string)
  readonly shortcutKeys?: readonly string[] | undefined
  readonly children: ReactElement
}

export interface MarkdownTextProps {
  readonly text: string
  /** Whether more of the text is still coming in. */
  readonly streaming?: boolean
  readonly labels: MarkdownLabels
  readonly variant?: 'body' | 'compact'
}

export interface ImageLightboxLabels {
  readonly dialog: string
  readonly close: string
}

export interface ImageLightboxProps {
  readonly src: string
  readonly alt: string
  readonly labels: ImageLightboxLabels
  readonly onClose: () => void
}

export interface FileTypeIconProps {
  /** The name of the file, whose ending says what it is. */
  readonly path: string
  readonly size?: number | undefined
}

export type StateDotState = 'done' | 'warning' | 'ongoing' | 'error' | 'idle'

export interface StateDotProps {
  readonly state: StateDotState
  readonly size?: number | undefined
}

export interface TextShimmerProps {
  readonly children: ReactNode
  readonly active?: boolean | undefined
  readonly className?: string | undefined
}

export interface IconProps {
  readonly size?: number | undefined
  readonly className?: string | undefined
}

export type IconComponent = (props: IconProps) => JSX.Element

/** The components that the canvas is drawn with. */
export interface ResonancePrimitives {
  readonly Button: ForwardRefExoticComponent<ButtonProps> | ComponentType<ButtonProps>
  /** Has to show its text outside of the canvas, which cuts off what goes beyond its edge. */
  readonly Tooltip: (props: TooltipProps) => JSX.Element
  /**
   * Shows notes and Markdown originals, which may come from anyone. It must leave HTML in them out, and pictures
   * from other servers too: their addresses can carry away what a model has read.
   * The canvas finds selections and highlights in the DOM that this makes.
   * Formulas are found only as KaTeX renders them by default, with the source beside the picture.
   */
  readonly MarkdownText: ComponentType<MarkdownTextProps>
  /** Is drawn inside a moved and scaled box, so it has to take the top layer of the page, or a portal. */
  readonly ImageLightbox: (props: ImageLightboxProps) => ReactNode
  readonly FileTypeIcon: (props: FileTypeIconProps) => ReactNode
  readonly fileSizeText: (bytes: number) => string
  readonly StateDot: (props: StateDotProps) => JSX.Element
  readonly TextShimmer: ComponentType<TextShimmerProps>
  readonly BranchIcon: IconComponent
  readonly CheckIcon: IconComponent
  readonly ChevronDownIcon: IconComponent
  readonly ChevronUpIcon: IconComponent
  readonly CloseIcon: IconComponent
  readonly DocumentIcon: IconComponent
  readonly DownloadIcon: IconComponent
  readonly DragHandleIcon: IconComponent
  readonly EditIcon: IconComponent
  readonly ListIcon: IconComponent
  readonly FullscreenIcon: IconComponent
  readonly TargetIcon: IconComponent
  readonly LayersIcon: IconComponent
  readonly NotesIcon: IconComponent
  readonly SearchIcon: IconComponent
  readonly SparkleIcon: IconComponent
  readonly StopIcon: IconComponent
  readonly ThinkIcon: IconComponent
  readonly TrashIcon: IconComponent
}

function defaultFileSizeText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

function DefaultButton(
  { variant = 'ghost', size = 'md', className, type = 'button', ...rest }: ButtonProps,
): JSX.Element {
  return (
    <button
      type={type}
      data-variant={variant}
      data-size={size}
      className={className === undefined ? 'rc-btn' : `rc-btn ${className}`}
      {...rest}
    />
  )
}
DefaultButton.displayName = 'Button'

function DefaultTooltip({ label, children }: TooltipProps): JSX.Element {
  const title = typeof label === 'function' ? label() : label
  return cloneElement(children as ReactElement<{ title?: string }>, { title })
}
DefaultTooltip.displayName = 'Tooltip'

function DefaultMarkdownText({ text }: MarkdownTextProps): JSX.Element {
  return <div style={{ whiteSpace: 'pre-wrap' }}>{text}</div>
}
DefaultMarkdownText.displayName = 'MarkdownText'

/** Opens above the page. What happens there must not reach the canvas, which holds the dialog. */
function openLightbox(dialog: HTMLDialogElement | null): void {
  if (!dialog || dialog.open) return
  dialog.showModal()
  for (const type of ['wheel', 'pointerdown', 'keydown'] as const) {
    dialog.addEventListener(type, (event) => event.stopPropagation())
  }
}

function DefaultImageLightbox({ src, alt, labels, onClose }: ImageLightboxProps): JSX.Element {
  return (
    <dialog
      ref={openLightbox}
      className="rc-lightbox"
      aria-label={labels.dialog}
      // Closed like this, and not only taken away, a dialog gives the focus back to what opened it.
      onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}
      onClose={onClose}
    >
      <img src={src} alt={alt} />
      <button type="button" className="rc-lightbox-close" aria-label={labels.close} onClick={(e) => e.currentTarget.closest('dialog')!.close()}>
        ×
      </button>
    </dialog>
  )
}
DefaultImageLightbox.displayName = 'ImageLightbox'

function DefaultFileTypeIcon({ path, size = 16 }: FileTypeIconProps): JSX.Element {
  const ext = path.includes('.') ? path.slice(path.lastIndexOf('.') + 1).toUpperCase().slice(0, 4) : 'FILE'
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      aria-hidden="true"
      data-file-ext={ext}
    >
      <path d="M3.5 2h6l3 3v9h-9z" strokeLinejoin="round" />
      <path d="M9.5 2v3h3" strokeLinejoin="round" />
    </svg>
  )
}
DefaultFileTypeIcon.displayName = 'FileTypeIcon'

function DefaultStateDot({ state, size = 8 }: StateDotProps): JSX.Element {
  return <span className="rc-state-dot" data-state={state} aria-hidden="true" style={{ inlineSize: size }} />
}
DefaultStateDot.displayName = 'StateDot'

function DefaultTextShimmer({ children, className }: TextShimmerProps): JSX.Element {
  return <span className={className}>{children}</span>
}
DefaultTextShimmer.displayName = 'TextShimmer'

function makeIcon(name: string, d: string, fill = false): IconComponent {
  const Icon: IconComponent = ({ size = 16, className }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill={fill ? 'currentColor' : 'none'}
      stroke={fill ? 'none' : 'currentColor'}
      strokeWidth={fill ? undefined : '1.4'}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={d} />
    </svg>
  )
  Object.defineProperty(Icon, 'displayName', { value: name, configurable: true })
  return Icon
}

/** What the canvas is drawn with where a host brings nothing of its own. Markdown shows as plain text. */
export const defaultResonancePrimitives: ResonancePrimitives = {
  Button: DefaultButton,
  Tooltip: DefaultTooltip,
  MarkdownText: DefaultMarkdownText,
  ImageLightbox: DefaultImageLightbox,
  FileTypeIcon: DefaultFileTypeIcon,
  fileSizeText: defaultFileSizeText,
  StateDot: DefaultStateDot,
  TextShimmer: DefaultTextShimmer,
  BranchIcon: makeIcon('BranchIcon', 'M5 3v10M5 10c0-2 6-1.5 6-4.5M5 3a1.5 1.5 0 1 0 0 .01M5 13a1.5 1.5 0 1 0 0 .01M11 4.5a1.5 1.5 0 1 0 0 .01'),
  CheckIcon: makeIcon('CheckIcon', 'M3 8.5l3.2 3.2L13 4.8'),
  ChevronDownIcon: makeIcon('ChevronDownIcon', 'M4 6l4 4 4-4'),
  ChevronUpIcon: makeIcon('ChevronUpIcon', 'M4 10l4-4 4 4'),
  CloseIcon: makeIcon('CloseIcon', 'M4 4l8 8M12 4l-8 8'),
  DocumentIcon: makeIcon('DocumentIcon', 'M3.5 2h6l3 3v9h-9zM9.5 2v3h3'),
  DownloadIcon: makeIcon('DownloadIcon', 'M8 2.5v8M5 7.5l3 3 3-3M3 13h10'),
  DragHandleIcon: makeIcon('DragHandleIcon', 'M5.5 4h.01M10.5 4h.01M5.5 8h.01M10.5 8h.01M5.5 12h.01M10.5 12h.01'),
  EditIcon: makeIcon('EditIcon', 'M3 13l2.2-.6L12.5 5.1 10.9 3.5 3.6 10.8z'),
  ListIcon: makeIcon('ListIcon', 'M3 4h10M3 8h10M3 12h7'),
  FullscreenIcon: makeIcon('FullscreenIcon', 'M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3'),
  TargetIcon: makeIcon('TargetIcon', 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'),
  LayersIcon: makeIcon('LayersIcon', 'M8 2.5L2.5 5.5 8 8.5l5.5-3zM2.5 8.5L8 11.5l5.5-3M2.5 11.5L8 14.5l5.5-3'),
  NotesIcon: makeIcon('NotesIcon', 'M3 4h8M3 8h6M3 12h5M10.5 12.5l2.8-2.8'),
  SearchIcon: makeIcon('SearchIcon', 'M7.2 2.8a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8zM10.6 10.6L13.5 13.5'),
  SparkleIcon: makeIcon('SparkleIcon', 'M8 2l1.4 4.6L14 8l-4.6 1.4L8 14l-1.4-4.6L2 8l4.6-1.4z'),
  StopIcon: makeIcon('StopIcon', 'M4 4h8v8H4z', true),
  ThinkIcon: makeIcon('ThinkIcon', 'M8 2.5a4.5 4.5 0 0 0-2.5 8.2V12h5v-1.3A4.5 4.5 0 0 0 8 2.5zM6 13.5h4'),
  TrashIcon: makeIcon('TrashIcon', 'M3.5 4.5h9M6 4.5V3h4v1.5M5 4.5l.5 8.5h5l.5-8.5'),
}

export const ResonancePrimitivesContext = createContext<ResonancePrimitives>(defaultResonancePrimitives)

export function useResonancePrimitives(): ResonancePrimitives {
  return useContext(ResonancePrimitivesContext)
}
