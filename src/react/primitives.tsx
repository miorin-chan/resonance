import {
  cloneElement, createContext, useContext,
  type ButtonHTMLAttributes, type ComponentType, type CSSProperties, type ForwardRefExoticComponent,
  type JSX, type ReactElement, type ReactNode, type RefAttributes,
} from 'react'
import type { MarkdownLabels } from '../core/format.js'

export type ButtonVariant = 'primary' | 'ghost' | 'outline' | 'toolbar'

export type ButtonProps = {
  readonly variant?: ButtonVariant
  readonly size?: 'md' | 'sm'
  readonly icon?: ReactNode
  readonly className?: string | undefined
  readonly children?: ReactNode
} & ButtonHTMLAttributes<HTMLButtonElement> & RefAttributes<HTMLButtonElement>

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right'

export interface TooltipProps {
  readonly label: string | (() => string)
  readonly shortcutKeys?: readonly string[] | undefined
  readonly side?: TooltipSide
  readonly align?: 'center' | 'end'
  readonly portal?: boolean
  readonly disabled?: boolean
  readonly children: ReactElement
}

export interface MarkdownTextProps {
  readonly text: string
  readonly streaming?: boolean
  readonly labels: MarkdownLabels
  readonly variant?: 'body' | 'compact'
  readonly omitHtml?: boolean
  readonly textInteractionSource?: boolean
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
  readonly path: string
  readonly size?: number | undefined
  readonly className?: string | undefined
}

export type StateDotState = 'done' | 'warning' | 'ongoing' | 'error' | 'idle'

export interface StateDotProps {
  readonly state: StateDotState
  readonly size?: number | undefined
  readonly className?: string | undefined
  readonly appearance?: 'dot' | 'step'
}

export interface TextShimmerProps {
  readonly children: ReactNode
  readonly active?: boolean | undefined
  readonly className?: string | undefined
  readonly contentClassName?: string | undefined
}

export interface IconProps {
  readonly size?: number | undefined
  readonly className?: string | undefined
}

export type IconComponent = (props: IconProps) => JSX.Element

export interface ResonancePrimitives {
  readonly Button: ForwardRefExoticComponent<ButtonProps> | ComponentType<ButtonProps>
  readonly Tooltip: (props: TooltipProps) => JSX.Element
  readonly MarkdownText: ComponentType<MarkdownTextProps>
  readonly ImageLightbox: (props: ImageLightboxProps) => ReactNode
  readonly FileTypeIcon: (props: FileTypeIconProps) => ReactNode
  readonly fileSizeText: (bytes: number) => string
  readonly StateDot: (props: StateDotProps) => JSX.Element
  readonly TextShimmer: ComponentType<TextShimmerProps>
  readonly IconBranchOutlineRegular: IconComponent
  readonly IconCheckOutlineRegular: IconComponent
  readonly IconChevronDownOutlineRegular: IconComponent
  readonly IconChevronUpOutlineRegular: IconComponent
  readonly IconCloseOutlineRegular: IconComponent
  readonly IconDeliverDocRegular: IconComponent
  readonly IconDownloadOutlineRegular: IconComponent
  readonly IconDragHandleOutlineRegular: IconComponent
  readonly IconEditOutlineRegular: IconComponent
  readonly IconFlatListOutlineRegular: IconComponent
  readonly IconFullscreenOutlineRegular: IconComponent
  readonly IconGoalOutlineRegular: IconComponent
  readonly IconLayersOutlineRegular: IconComponent
  readonly IconListPenOutlineRegular: IconComponent
  readonly IconSearchOutlineRegular: IconComponent
  readonly IconSparkleRegular: IconComponent
  readonly IconStopFillRegular: IconComponent
  readonly IconThinkOutlineRegular: IconComponent
  readonly IconTrashOutlineRegular: IconComponent
}

function defaultFileSizeText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

function DefaultButton(
  { variant = 'ghost', size = 'md', icon, className, children, type = 'button', ...rest }: ButtonProps,
): JSX.Element {
  return (
    <button
      type={type}
      data-variant={variant}
      data-size={size}
      className={className}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}
DefaultButton.displayName = 'Button'

function DefaultTooltip({ label, disabled, children }: TooltipProps): JSX.Element {
  if (disabled) return children
  const title = typeof label === 'function' ? label() : label
  return cloneElement(children as ReactElement<{ title?: string }>, { title })
}
DefaultTooltip.displayName = 'Tooltip'

function DefaultMarkdownText({ text }: MarkdownTextProps): JSX.Element {
  return <div style={{ whiteSpace: 'pre-wrap' }}>{text}</div>
}
DefaultMarkdownText.displayName = 'MarkdownText'

function DefaultImageLightbox({ src, alt, labels, onClose }: ImageLightboxProps): JSX.Element {
  return (
    <div
      role="dialog"
      aria-label={labels.dialog}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(0, 0, 0, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <img
        src={src}
        alt={alt}
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '92vw', maxHeight: '90vh', objectFit: 'contain' }}
      />
      <button
        type="button"
        aria-label={labels.close}
        onClick={onClose}
        style={{ position: 'fixed', top: 16, right: 16 }}
      >
        ×
      </button>
    </div>
  )
}
DefaultImageLightbox.displayName = 'ImageLightbox'

function DefaultFileTypeIcon({ path, size = 16, className }: FileTypeIconProps): JSX.Element {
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
      className={className}
      data-file-ext={ext}
    >
      <path d="M3.5 2h6l3 3v9h-9z" strokeLinejoin="round" />
      <path d="M9.5 2v3h3" strokeLinejoin="round" />
    </svg>
  )
}
DefaultFileTypeIcon.displayName = 'FileTypeIcon'

function DefaultStateDot({ state, size = 8, className }: StateDotProps): JSX.Element {
  const color = state === 'error'
    ? 'var(--dsw-alias-state-error-primary, #dc2626)'
    : state === 'warning'
      ? 'var(--dsw-alias-state-warning-primary, #d97706)'
      : state === 'done'
        ? 'var(--dsw-alias-state-success-primary, #16a34a)'
        : state === 'ongoing'
          ? 'var(--dsw-alias-state-business-primary, #3b82f6)'
          : 'var(--dsw-alias-label-tertiary, #94a3b8)'
  const dotStyle: CSSProperties & { readonly cornerShape?: 'round' } = {
    display: 'inline-block',
    width: size,
    height: size,
    borderRadius: '50%',
    cornerShape: 'round',
    background: color,
    flexShrink: 0,
  }
  return (
    <span
      className={className}
      data-state={state}
      aria-hidden="true"
      style={dotStyle}
    />
  )
}
DefaultStateDot.displayName = 'StateDot'

function DefaultTextShimmer({ children, className, contentClassName }: TextShimmerProps): JSX.Element {
  return (
    <span className={className}>
      <span className={contentClassName}>{children}</span>
    </span>
  )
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

/** Zero-host fallback UI primitives so ResonanceCanvas can render outside DSH (e.g. standalone web/CLI). */
export const defaultResonancePrimitives: ResonancePrimitives = {
  Button: DefaultButton,
  Tooltip: DefaultTooltip,
  MarkdownText: DefaultMarkdownText,
  ImageLightbox: DefaultImageLightbox,
  FileTypeIcon: DefaultFileTypeIcon,
  fileSizeText: defaultFileSizeText,
  StateDot: DefaultStateDot,
  TextShimmer: DefaultTextShimmer,
  IconBranchOutlineRegular: makeIcon('IconBranchOutlineRegular', 'M5 3v10M5 10c0-2 6-1.5 6-4.5M5 3a1.5 1.5 0 1 0 0 .01M5 13a1.5 1.5 0 1 0 0 .01M11 4.5a1.5 1.5 0 1 0 0 .01'),
  IconCheckOutlineRegular: makeIcon('IconCheckOutlineRegular', 'M3 8.5l3.2 3.2L13 4.8'),
  IconChevronDownOutlineRegular: makeIcon('IconChevronDownOutlineRegular', 'M4 6l4 4 4-4'),
  IconChevronUpOutlineRegular: makeIcon('IconChevronUpOutlineRegular', 'M4 10l4-4 4 4'),
  IconCloseOutlineRegular: makeIcon('IconCloseOutlineRegular', 'M4 4l8 8M12 4l-8 8'),
  IconDeliverDocRegular: makeIcon('IconDeliverDocRegular', 'M3.5 2h6l3 3v9h-9zM9.5 2v3h3'),
  IconDownloadOutlineRegular: makeIcon('IconDownloadOutlineRegular', 'M8 2.5v8M5 7.5l3 3 3-3M3 13h10'),
  IconDragHandleOutlineRegular: makeIcon('IconDragHandleOutlineRegular', 'M5.5 4h.01M10.5 4h.01M5.5 8h.01M10.5 8h.01M5.5 12h.01M10.5 12h.01'),
  IconEditOutlineRegular: makeIcon('IconEditOutlineRegular', 'M3 13l2.2-.6L12.5 5.1 10.9 3.5 3.6 10.8z'),
  IconFlatListOutlineRegular: makeIcon('IconFlatListOutlineRegular', 'M3 4h10M3 8h10M3 12h7'),
  IconFullscreenOutlineRegular: makeIcon('IconFullscreenOutlineRegular', 'M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3'),
  IconGoalOutlineRegular: makeIcon('IconGoalOutlineRegular', 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'),
  IconLayersOutlineRegular: makeIcon('IconLayersOutlineRegular', 'M8 2.5L2.5 5.5 8 8.5l5.5-3zM2.5 8.5L8 11.5l5.5-3M2.5 11.5L8 14.5l5.5-3'),
  IconListPenOutlineRegular: makeIcon('IconListPenOutlineRegular', 'M3 4h8M3 8h6M3 12h5M10.5 12.5l2.8-2.8'),
  IconSearchOutlineRegular: makeIcon('IconSearchOutlineRegular', 'M7.2 2.8a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8zM10.6 10.6L13.5 13.5'),
  IconSparkleRegular: makeIcon('IconSparkleRegular', 'M8 2l1.4 4.6L14 8l-4.6 1.4L8 14l-1.4-4.6L2 8l4.6-1.4z'),
  IconStopFillRegular: makeIcon('IconStopFillRegular', 'M4 4h8v8H4z', true),
  IconThinkOutlineRegular: makeIcon('IconThinkOutlineRegular', 'M8 2.5a4.5 4.5 0 0 0-2.5 8.2V12h5v-1.3A4.5 4.5 0 0 0 8 2.5zM6 13.5h4'),
  IconTrashOutlineRegular: makeIcon('IconTrashOutlineRegular', 'M3.5 4.5h9M6 4.5V3h4v1.5M5 4.5l.5 8.5h5l.5-8.5'),
}

export const ResonancePrimitivesContext = createContext<ResonancePrimitives>(defaultResonancePrimitives)

export function ResonancePrimitivesProvider({
  value,
  children,
}: {
  readonly value?: Partial<ResonancePrimitives>
  readonly children: ReactNode
}): JSX.Element {
  const parent = useContext(ResonancePrimitivesContext)
  const merged = value ? { ...parent, ...value } : parent
  return <ResonancePrimitivesContext.Provider value={merged}>{children}</ResonancePrimitivesContext.Provider>
}

export function useResonancePrimitives(): ResonancePrimitives {
  return useContext(ResonancePrimitivesContext)
}
