import type { CSSProperties } from 'react'

/** The look of the canvas without a host's theme. Every value follows the `color-scheme` of the page. */
export const THEME_DEFAULTS = {
  /** The canvas itself, the text of a document, and what people type into. */
  'background': 'light-dark(#ffffff, #151517)',
  /** Cards, readers, and the bars above the canvas. */
  'surface': 'light-dark(#fafafa, #212123)',
  /** What lies deeper: the desk under the pages of a PDF, titles of readers, quoted notes. */
  'sunken': 'light-dark(#ebeef2, #151517)',
  'text': 'light-dark(#0f1115, #f9fafb)',
  'text-secondary': 'light-dark(#61666b, #cfd3d6)',
  /** Also the lines between notes. */
  'text-tertiary': 'light-dark(#81858c, #adb2b8)',
  'border': 'light-dark(rgb(0 0 0 / 10%), rgb(255 255 255 / 12%))',
  'border-soft': 'light-dark(rgb(0 0 0 / 4%), rgb(255 255 255 / 6%))',
  'hover': 'light-dark(rgb(38 49 72 / 6%), rgb(255 255 255 / 8%))',
  /** Focus, buttons, and whatever is switched on. */
  'accent': 'light-dark(#4176e6, #7aaaff)',
  'accent-soft': 'light-dark(#e4edfd, #34415b)',
  'link': 'light-dark(#4176e6, #7aaaff)',
  /** Selected notes. */
  'selected': 'light-dark(#f5f6f7, #2a2b2e)',
  'selected-border': '#adb2b8',
  /** Selected words on the page of a PDF. */
  'text-selection': 'color-mix(in srgb, #3b82f6 40%, transparent)',
  'danger': 'light-dark(#d92d2d, #f25a5a)',
  'danger-soft': 'light-dark(rgb(236 19 19 / 5%), rgb(242 90 90 / 15%))',
  'success': '#22c55e',
  'warning': '#d97706',
  /** Cards and bars. */
  'shadow': '0 0 0 0.5px light-dark(rgb(0 0 0 / 14%), rgb(255 255 255 / 18%)), 0 2px 10px light-dark(rgb(20 24 32 / 6%), rgb(0 0 0 / 30%))',
  /** Panels and menus that lie above everything else. */
  'shadow-raised': '0 0 0 0.5px light-dark(rgb(0 0 0 / 14%), rgb(255 255 255 / 18%)), 0 8px 28px light-dark(rgb(20 24 32 / 14%), rgb(0 0 0 / 50%))',
  'radius': '12px',
  'font-family': 'inherit',
  'font-size': '14px',
} as const

/** Every variable that changes the look. A host that maps all of its own theme can ask the compiler with `satisfies`. */
export type ResonanceTheme = Readonly<Record<`--resonance-${keyof typeof THEME_DEFAULTS}`, string>>

/** Where the canvas goes in the layout of its host, and what the host changes about its look. */
export type ResonanceStyle = CSSProperties & Partial<ResonanceTheme> & {
  /** How much of the bottom edge the host covers with something of its own, as a CSS length. */
  readonly '--resonance-inset-bottom'?: string
}
