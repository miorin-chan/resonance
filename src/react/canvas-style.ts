import { THEME_DEFAULTS } from './theme.js'

const themeVariables = Object.entries(THEME_DEFAULTS)
  .map(([name, value]) => `--rc-${name}: var(--resonance-${name}, ${value});`)
  .join('\n  ')

/** Safari only knows `-webkit-user-select`, so every `user-select` gets a twin. */
export const canvasStyles: string = `
/* What covers the bottom edge. As a length, scripts read it in pixels, whatever unit the host gives it in. */
@property --rc-inset-bottom {
  syntax: '<length>';
  inherits: true;
  initial-value: 0px;
}

.resonance-canvas {
  ${themeVariables}
  --rc-inset-bottom: calc(var(--resonance-inset-bottom, 0px) + var(--rc-composer-height, 0px));
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-block-size: 0;
  min-inline-size: 0;
  block-size: 100%;
  overflow: clip;
  container-type: inline-size;
  background: var(--rc-background);
  color: var(--rc-text);
  font-family: var(--rc-font-family);
  font-size: var(--rc-font-size);
  font-weight: 400;
  line-height: 1.5;
  letter-spacing: normal;
  /* The camera counts from the left, and so do the languages of the labels, whatever the page does. */
  direction: ltr;
  text-align: start;
  isolation: isolate;
  --rc-user-accent: light-dark(#c47f17, #eab338);
  --rc-user-ink: light-dark(#8f5606, #f6ca5c);
  --rc-user-soft: light-dark(rgb(245 178 24 / 16%), rgb(234 179 56 / 16%));
  --rc-user-mark-bg: light-dark(rgb(245 184 34 / 30%), rgb(234 179 56 / 25%));
  --rc-user-region-bg: light-dark(rgb(245 184 34 / 13%), rgb(234 179 56 / 14%));
  --rc-user-badge-bg: light-dark(#fef4d6, #362c17);
  --rc-user-badge-border: light-dark(rgb(196 127 23 / 48%), rgb(234 179 56 / 50%));
  --rc-model-accent: light-dark(#6d4ae2, #a78bfa);
  --rc-model-ink: light-dark(#5735c6, #c4b5fd);
  --rc-model-soft: light-dark(rgb(109 74 226 / 12%), rgb(167 139 250 / 18%));
  --rc-model-mark-bg: light-dark(rgb(124 92 246 / 20%), rgb(167 139 250 / 24%));
  --rc-model-region-bg: light-dark(rgb(124 92 246 / 10%), rgb(167 139 250 / 14%));
  --rc-model-badge-bg: light-dark(#f0ecff, #292241);
  --rc-model-badge-border: light-dark(rgb(109 74 226 / 45%), rgb(167 139 250 / 50%));
}

/* Pages style plain elements in many ways, or not at all. The canvas starts from what browsers do by themselves.
   What the host draws here, such as Markdown, keeps the look of the page. */
.resonance-canvas :where([class^='rc-']) {
  box-sizing: revert;
  display: revert;
  margin: revert;
  padding: revert;
  border: revert;
  border-radius: revert;
  background: revert;
  box-shadow: revert;
  inline-size: revert;
  block-size: revert;
  min-inline-size: revert;
  max-inline-size: revert;
  min-block-size: revert;
  color: revert;
  font: revert;
  letter-spacing: revert;
  text-align: revert;
  text-decoration: revert;
  text-transform: revert;
  list-style: revert;
  transition: revert;
}

/* To Chrome the attribute is a style of the page, which the rule above takes back. */
.resonance-canvas [hidden] {
  display: none;
}

.resonance-canvas :where([class^='rc-'])::before,
.resonance-canvas :where([class^='rc-'])::after {
  box-sizing: revert;
}

.resonance-canvas :where(button, input, textarea):where([class^='rc-']) {
  font-family: inherit;
}

.resonance-canvas .rc-viewport {
  position: relative;
  flex: 1 1 auto;
  min-block-size: 0;
  /* clip, not hidden: a hidden box still scrolls when a descendant takes focus,
     which would shift the HUD out of view. */
  overflow: clip;
  cursor: grab;
  /* Fingers pan and zoom the canvas, not the page. */
  touch-action: none;
  user-select: none;
}

/* A scroll container gives fingers back to the browser, so the rule has to reach everything on the canvas. */
.resonance-canvas .rc-world * {
  touch-action: none;
}

.resonance-canvas[data-selecting='true'] .rc-viewport {
  cursor: crosshair;
}

.resonance-canvas[data-panning='true'] .rc-viewport {
  cursor: grabbing;
}

.resonance-canvas .rc-grid-backdrop {
  position: absolute;
  inset: -64px;
  pointer-events: none;
  background-image: radial-gradient(circle, var(--rc-border) 1px, transparent 1px);
  background-position: 64px 64px;
  will-change: transform;
  opacity: 0.35;
}

.resonance-canvas .rc-world {
  position: absolute;
  inset-block-start: 0;
  inset-inline-start: 0;
  transform-origin: 0 0;
  will-change: transform;
  z-index: 1;
}

.resonance-canvas .rc-focus-links {
  position: absolute;
  inset-block-start: 0;
  inset-inline-start: 0;
  width: 1px;
  height: 1px;
  overflow: visible;
  pointer-events: none;
}

.resonance-canvas .rc-edges-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 5;
  color: var(--rc-text-tertiary);
  border-color: var(--rc-accent);
}

.resonance-canvas .rc-reader-resize-ghost {
  position: absolute;
  display: none;
  box-sizing: border-box;
  border: 2px dashed var(--rc-accent);
  border-radius: var(--rc-radius);
  background: color-mix(in srgb, var(--rc-accent) 6%, transparent);
  pointer-events: none;
  z-index: 7;
}

.resonance-canvas .rc-focus-ray {
  fill: none;
  stroke: var(--rc-model-accent);
  stroke-width: 2px;
  stroke-dasharray: 6 4;
  animation: rc-dash 1.2s linear infinite;
}

@keyframes rc-dash {
  to { stroke-dashoffset: -20; }
}

.resonance-canvas .rc-model-focus-pill {
  position: absolute;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-inline-size: 300px;
  padding: 5px 12px;
  border: 1px solid var(--rc-model-accent);
  border-radius: 999px;
  corner-shape: round;
  background: var(--rc-surface);
  box-shadow: var(--rc-shadow);
  font-size: 0.86em;
  z-index: 6;
  pointer-events: none;
  transform: scale(calc(1 / min(1, var(--canvas-zoom, 1))));
  transform-origin: left bottom;
}

.resonance-canvas .rc-focus-label,
.resonance-canvas .rc-reader-title,
.resonance-canvas .rc-pdf-outline-item,
.resonance-canvas .rc-toolbar-paper-name,
.resonance-canvas .rc-activity-summary,
.resonance-canvas .rc-index-preview,
.resonance-canvas .rc-backup-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.resonance-canvas .rc-inline-composer-head,
.resonance-canvas .rc-activity-bar,
.resonance-canvas .rc-index-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.resonance-canvas .rc-pdf-outline-panel,
.resonance-canvas .rc-pending-deletion,
.resonance-canvas .rc-delete-confirm,
.resonance-canvas .rc-conflict-box,
.resonance-canvas .rc-node-editor,
.resonance-canvas .rc-inline-composer,
.resonance-canvas .rc-reply-picker ul,
.resonance-canvas .rc-toolbar-popover,
.resonance-canvas .rc-selection-reply-popover,
.resonance-canvas .rc-activity-body,
.resonance-canvas .rc-activity-steps,
.resonance-canvas .rc-index-list,
.resonance-canvas .rc-index-jump,
.resonance-canvas .rc-backup-footer {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

.resonance-canvas .rc-hud-island,
.resonance-canvas .rc-toolbar-popover,
.resonance-canvas .rc-index-panel,
.resonance-canvas .rc-selection-bar,
.resonance-canvas .rc-selection-reply-popover,
.resonance-canvas .rc-activity-drawer,
.resonance-canvas .rc-banner,
.resonance-canvas .rc-composer-hint,
.resonance-canvas .rc-composer {
  border: 1px solid var(--rc-border);
  background: color-mix(in srgb, var(--rc-surface) 96%, transparent);
  box-shadow: var(--rc-shadow);
}

.resonance-canvas .rc-reader-frame {
  position: absolute;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--rc-border-soft);
  border-radius: var(--rc-radius);
  background: var(--rc-surface);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
  overflow: visible;
  contain: layout style;
  z-index: 2;
  transition: opacity 0.14s ease, border-color 0.14s ease;
}

.resonance-canvas .rc-reader-frame[data-front='true'] {
  z-index: 3;
}

.resonance-canvas .rc-reader-frame[data-lineage-active='true'],
.resonance-canvas .rc-reader-frame[data-source-highlight='true'] {
  border-color: var(--rc-accent);
}

.resonance-canvas .rc-reader-frame[data-source-highlight='true'] {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--rc-accent) 24%, transparent), 0 10px 30px rgba(0, 0, 0, 0.16);
}

.resonance-canvas .rc-reader-frame[data-source-pulse='true'] {
  border-color: var(--rc-accent);
  animation: rc-source-pulse 1s ease-out;
}

.resonance-canvas .rc-reader-frame[data-dim='true'] {
  opacity: 0.62;
}

.resonance-canvas .rc-reader-frame[data-missing='true'] {
  border-style: dashed;
}

.resonance-canvas .rc-missing-badge {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--rc-danger-soft);
  color: var(--rc-danger);
  font-size: 0.76em;
  font-weight: 600;
  white-space: nowrap;
}

.resonance-canvas .rc-reader-missing {
  min-block-size: calc(100% - 28px);
  margin: 14px;
  padding: 24px 20px;
  border: 1.5px dashed var(--rc-border);
  border-radius: var(--rc-radius);
  background: var(--rc-sunken);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
  color: var(--rc-text-secondary);
  transition: border-color 0.14s ease, background 0.14s ease;
}

.resonance-canvas .rc-reader-missing[data-drag-over='true'] {
  border-color: var(--rc-accent);
  background: var(--rc-accent-soft);
}

.resonance-canvas .rc-reader-missing-title {
  color: var(--rc-text);
  font-size: 0.98em;
}

.resonance-canvas .rc-reader-missing-hint {
  margin: 0;
  max-inline-size: 360px;
  font-size: 0.88em;
  line-height: 1.45;
}

.resonance-canvas .rc-reader-missing-meta,
.resonance-canvas .rc-reader-missing-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
}

.resonance-canvas .rc-reader-missing-meta {
  gap: 6px 12px;
  font-size: 0.8em;
}

.resonance-canvas .rc-reader-missing-actions {
  align-items: center;
  gap: 8px;
  margin-block-start: 4px;
}

.resonance-canvas .rc-reader-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 8px;
  padding: 7px 10px;
  border-block-end: 1px solid var(--rc-border-soft);
  border-radius: var(--rc-radius) var(--rc-radius) 0 0;
  background: color-mix(in srgb, var(--rc-sunken) 72%, var(--rc-surface));
  cursor: move;
  user-select: none;
}

.resonance-canvas .rc-reader-identity {
  display: flex;
  align-items: center;
  gap: 6px;
  min-inline-size: 0;
  flex: 1 1 140px;
}

.resonance-canvas .rc-reader-identity > svg {
  flex-shrink: 0;
}

.resonance-canvas .rc-reader-grip {
  color: var(--rc-text-tertiary);
  opacity: 0.4;
  transition: opacity 0.14s ease;
}

@media (hover: hover) {
  .resonance-canvas .rc-reader-header:hover .rc-reader-grip {
    opacity: 0.9;
  }
}

.resonance-canvas .rc-reader-title {
  font-weight: 500;
  font-size: 13px;
}

.resonance-canvas .rc-reader-size {
  font-size: 0.78em;
  white-space: nowrap;
}

.resonance-canvas .rc-reader-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  opacity: 0.45;
  transition: opacity 0.14s ease;
}

.resonance-canvas .rc-reader-frame:focus-within .rc-reader-actions {
  opacity: 1;
}

@media (hover: hover) {
  .resonance-canvas .rc-reader-frame:hover .rc-reader-actions {
    opacity: 1;
  }
}

.resonance-canvas .rc-reader-body {
  position: relative;
  flex: 1 1 auto;
  min-block-size: 0;
  overflow: visible;
  border-radius: 0 0 var(--rc-radius) var(--rc-radius);
  user-select: text;
  cursor: auto;
  background: var(--rc-background);
}

.resonance-canvas .rc-reader-resize {
  position: absolute;
  inset-block-start: 40px;
  inset-block-end: 0;
  inset-inline-end: -5px;
  width: 10px;
  cursor: ew-resize;
  z-index: 3;
}

.resonance-canvas .rc-reader-resize::after {
  content: '';
  position: absolute;
  inset-block: 12px;
  inset-inline-start: 4px;
  width: 2px;
  border-radius: 2px;
  background: transparent;
  transition: background 0.14s ease;
}

@media (hover: hover) {
  .resonance-canvas .rc-reader-resize:hover::after {
    background: var(--rc-accent);
  }
}

.resonance-canvas .rc-reader-status,
.resonance-canvas .rc-reader-unsupported {
  padding: 16px;
  color: var(--rc-text-secondary);
}

.resonance-canvas .rc-inline-notice {
  margin: 0;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 0.84em;
  color: var(--rc-text-secondary);
  background: color-mix(in srgb, var(--rc-text) 5%, transparent);
}

.resonance-canvas .rc-text-reader {
  position: relative;
  min-block-size: 100%;
}

.resonance-canvas .rc-selection-fab {
  position: absolute;
  z-index: 6;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 1px solid var(--rc-user-accent);
  border-radius: 999px;
  corner-shape: round;
  background: var(--rc-surface);
  color: var(--rc-user-ink);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16);
  font: inherit;
  font-size: 0.82em;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transform: scale(calc(1 / min(1, var(--canvas-zoom, 1))));
  transform-origin: left top;
}

/* It comes while the mouse is still selecting. Until the mouse lets go, only the text below it counts. */
.resonance-canvas .rc-reader-frame:active .rc-selection-fab:not(:active) {
  pointer-events: none;
}

@media (hover: hover) {
  .resonance-canvas .rc-selection-fab:hover {
    background: var(--rc-user-soft);
  }
}

.resonance-canvas .rc-markdown-surface {
  position: relative;
  padding: 14px 16px;
  user-select: text;
}

.resonance-canvas .rc-markdown-surface-content {
  position: relative;
  z-index: 1;
}

.resonance-canvas .rc-inline-anchor-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-block-end: 10px;
}

.resonance-canvas .rc-anchor-chip {
  padding: 2px 7px;
  border: 1px solid var(--rc-border);
  border-radius: 999px;
  corner-shape: round;
  background: transparent;
  color: var(--rc-text-secondary);
  font-size: 0.8em;
  cursor: pointer;
}

.resonance-canvas .rc-anchor-chip[data-author='user'] {
  border-color: var(--rc-user-badge-border);
  background: var(--rc-user-badge-bg);
  color: var(--rc-user-ink);
}

.resonance-canvas .rc-anchor-chip[data-author='model'] {
  border-color: var(--rc-model-badge-border);
  background: var(--rc-model-badge-bg);
  color: var(--rc-model-ink);
}

.resonance-canvas .rc-anchor-chip[data-active='true'] {
  border-color: var(--rc-accent);
  color: var(--rc-accent);
}

.resonance-canvas .rc-anchor-chip[data-pulse='true'],
.resonance-canvas .rc-text-mark[data-pulse='true'],
.resonance-canvas .rc-highlight-rect[data-pulse='true'] {
  outline: 2px solid var(--rc-accent);
  animation: rc-source-pulse 1s ease-out;
}

.resonance-canvas .rc-source-text {
  margin: 0;
  padding: 14px 16px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
  user-select: text;
}

.resonance-canvas .rc-text-mark {
  background: var(--rc-user-mark-bg);
  color: inherit;
  cursor: pointer;
  border-radius: 2px;
}

.resonance-canvas .rc-text-mark[data-author='user'] {
  background: var(--rc-user-mark-bg);
}

.resonance-canvas .rc-text-mark[data-author='model'] {
  background: var(--rc-model-mark-bg);
}

.resonance-canvas .rc-text-mark[data-author-mixed='true'] {
  background: linear-gradient(135deg, var(--rc-user-mark-bg) 50%, var(--rc-model-mark-bg) 50%);
}

.resonance-canvas .rc-text-mark[data-focused='true'],
.resonance-canvas .rc-text-mark[data-lineage='true'] {
  outline: 2px solid var(--rc-accent);
}

.resonance-canvas .rc-text-mark[data-selected='true'] {
  outline: 2px solid var(--rc-selected-border);
  background: var(--rc-selected);
}

.resonance-canvas .rc-text-mark[data-pending-deletion='true'] {
  outline: 1.5px dashed var(--rc-danger);
}

.resonance-canvas .rc-pdf-continuous {
  position: relative;
  width: 100%;
  box-sizing: border-box;
  border-radius: 0 0 var(--rc-radius) var(--rc-radius);
  background: var(--rc-sunken);
}

.resonance-canvas .rc-page-jump {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding-inline: 4px;
  font-size: 12px;
}

.resonance-canvas .rc-page-input {
  width: 34px;
  height: 22px;
  padding: 0 4px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: color-mix(in srgb, var(--rc-text) 6%, transparent);
  color: var(--rc-text);
  font: inherit;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.resonance-canvas .rc-page-input:focus {
  outline: none;
  border-color: var(--rc-accent);
  background: var(--rc-background);
}

.resonance-canvas .rc-pdf-search-bar {
  display: flex;
  align-items: center;
  gap: 4px;
}

.resonance-canvas .rc-pdf-search-input {
  flex: 1 1 auto;
  min-inline-size: 0;
  padding: 5px 8px;
  border: 1px solid var(--rc-border);
  border-radius: 7px;
  background: var(--rc-background);
  color: var(--rc-text);
  font: inherit;
  font-size: 0.85em;
}

.resonance-canvas .rc-pdf-search-input:focus,
.resonance-canvas .rc-index-search:focus {
  outline: none;
  border-color: var(--rc-accent);
}

.resonance-canvas .rc-search-status {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  padding-inline: 2px;
}

.resonance-canvas .rc-pdf-outline-panel {
  margin: 0;
  padding: 0;
  list-style: none;
  max-block-size: 220px;
  overflow-y: auto;
  gap: 2px;
}

.resonance-canvas .rc-pdf-outline-item {
  width: 100%;
  text-align: start;
  padding: 5px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--rc-text);
  font: inherit;
  font-size: 0.84em;
  cursor: pointer;
}

@media (hover: hover) {
  .resonance-canvas .rc-pdf-outline-item:hover:not(:disabled) {
    background: var(--rc-hover);
  }
}

.resonance-canvas .rc-pdf-outline-item:disabled {
  opacity: 0.5;
  cursor: default;
}

.resonance-canvas .rc-search-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.resonance-canvas .rc-search-hit {
  position: absolute;
  background: rgba(20, 184, 166, 0.30);
  border-radius: 2px;
}

.resonance-canvas .rc-search-hit[data-active='true'] {
  background: color-mix(in srgb, var(--rc-accent) 42%, transparent);
  outline: 1.5px solid var(--rc-accent);
}

.resonance-canvas .rc-pdf-page-wrap {
  position: absolute;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  contain: layout style;
}

.resonance-canvas .rc-pdf-page-label {
  align-self: flex-end;
  height: 16px;
  line-height: 16px;
  padding-inline-end: 2px;
  font-size: 11px;
  color: var(--rc-text-tertiary);
  opacity: 0.72;
  font-variant-numeric: tabular-nums;
}

.resonance-canvas .rc-pdf-surface,
.resonance-canvas .rc-image-surface {
  position: relative;
  isolation: isolate;
  overflow: visible;
  background: #fff;
  border-radius: 3px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.12);
  direction: ltr;
}

.resonance-canvas .rc-pdf-surface {
  /* The page of a paper is white in a dark theme too, so the colours on it are the light ones. */
  color-scheme: light;
}

.resonance-canvas .rc-pdf-bitmap {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 3px;
}

.resonance-canvas .rc-pdf-surface[data-lod='skeleton'] {
  background: #fafafa;
}

.resonance-canvas .rc-pdf-skeleton {
  position: absolute;
  inset: 7% 9%;
  pointer-events: none;
  opacity: 0.45;
  background-image: repeating-linear-gradient(
    to bottom,
    var(--rc-border) 0,
    var(--rc-border) 7px,
    transparent 7px,
    transparent 16px
  );
}

.resonance-canvas .rc-image-reader {
  padding: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.resonance-canvas .rc-image-surface {
  width: fit-content;
  max-width: 100%;
  background: transparent;
}

.resonance-canvas .rc-image-surface img {
  display: block;
  max-width: 100%;
  height: auto;
}

.resonance-canvas .rc-pdf-text-layer {
  position: absolute;
  inset: 0 auto auto 0;
  overflow: hidden;
  transform-origin: 0 0;
  line-height: 1;
  text-size-adjust: none;
  user-select: text;
  --min-font-size: 1;
  --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
}

.resonance-canvas .rc-pdf-text-layer :is(span, br) {
  color: transparent;
  position: absolute;
  white-space: pre;
  cursor: text;
  transform-origin: 0 0;
  user-select: text;
}

.resonance-canvas .rc-pdf-text-layer > :is(span, br) {
  font-size: calc(var(--text-scale-factor) * var(--font-height, 0px));
  transform: rotate(var(--rotate, 0deg)) scaleX(var(--scale-x, 1)) scale(calc(1 / var(--min-font-size)));
}

.resonance-canvas .rc-pdf-text-layer ::selection {
  color: transparent;
  background: var(--rc-text-selection);
}

.resonance-canvas .rc-highlights-overlay,
.resonance-canvas .rc-region-capture {
  position: absolute;
  inset: 0;
}

.resonance-canvas .rc-highlights-overlay {
  pointer-events: none;
  z-index: 3;
}

.resonance-canvas .rc-highlight-group,
.resonance-canvas .rc-rendered-mark-group {
  display: contents;
}

.resonance-canvas .rc-highlight-rect {
  position: absolute;
  padding: 0;
  border: 0;
  border-radius: 2px;
  background: var(--rc-user-mark-bg);
  pointer-events: auto;
  cursor: pointer;
  z-index: 2;
}

.resonance-canvas .rc-highlight-rect[data-author='user'] {
  background: var(--rc-user-mark-bg);
}

.resonance-canvas .rc-highlight-rect[data-author='model'] {
  background: var(--rc-model-mark-bg);
}

.resonance-canvas .rc-highlight-rect[data-region='true'] {
  z-index: 1;
  border: 1.5px solid var(--rc-user-accent);
  background: var(--rc-user-region-bg);
}

.resonance-canvas .rc-highlight-rect[data-region='true'][data-author='model'] {
  border-color: var(--rc-model-accent);
  background: var(--rc-model-region-bg);
}

.resonance-canvas .rc-image-surface .rc-highlight-rect[data-region='true'] {
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.72);
}

.resonance-canvas .rc-highlight-rect[data-focused='true'],
.resonance-canvas .rc-highlight-rect[data-lineage='true'] {
  z-index: 3;
  outline: 2px solid var(--rc-accent);
}

.resonance-canvas .rc-highlight-rect[data-selected='true'] {
  z-index: 3;
  outline: 2px solid var(--rc-selected-border);
  background: var(--rc-selected);
}

.resonance-canvas .rc-highlight-rect[data-pending-deletion='true'] {
  z-index: 3;
  outline: 1.5px dashed var(--rc-danger);
}

.resonance-canvas .rc-inplace-badge {
  position: absolute;
  transform: translate(0, calc(-100% - 2px));
  padding: 0 5px;
  border-radius: 4px;
  background: var(--rc-user-badge-bg);
  border: 1px solid var(--rc-user-badge-border);
  color: var(--rc-user-ink);
  font-size: 10px;
  line-height: 15px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.14);
  pointer-events: none;
  z-index: 4;
}

.resonance-canvas .rc-inplace-badge[data-author='model'] {
  background: var(--rc-model-badge-bg);
  border-color: var(--rc-model-badge-border);
  color: var(--rc-model-ink);
}

.resonance-canvas .rc-inplace-badge[data-region='true'] {
  transform: translate(4px, 4px);
}

.resonance-canvas .rc-inplace-badge[data-focused='true'],
.resonance-canvas .rc-inplace-badge[data-selected='true'] {
  border-color: var(--rc-accent);
  background: var(--rc-accent);
  color: #ffffff;
}

.resonance-canvas .rc-inplace-badge[data-pending-deletion='true'] {
  border-color: var(--rc-danger);
  color: var(--rc-danger);
}

.resonance-canvas .rc-inplace-inline-badge {
  display: inline-block;
  margin-inline-end: 4px;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid var(--rc-user-badge-border);
  background: var(--rc-user-badge-bg);
  color: var(--rc-user-ink);
  font-size: 0.75em;
  line-height: 1.3;
  font-weight: 650;
  vertical-align: 1px;
}

.resonance-canvas .rc-inplace-inline-badge[data-author='model'] {
  border-color: var(--rc-model-badge-border);
  background: var(--rc-model-badge-bg);
  color: var(--rc-model-ink);
}

.resonance-canvas .rc-inplace-inline-badge[data-focused='true'],
.resonance-canvas .rc-inplace-inline-badge[data-selected='true'] {
  border-color: var(--rc-accent);
  color: var(--rc-accent);
}

.resonance-canvas .rc-inplace-actions {
  position: absolute;
  transform: translateY(calc(-100% - 6px)) scale(calc(1 / min(1, var(--canvas-zoom, 1))));
  transform-origin: left bottom;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px 5px;
  border: 1px solid var(--rc-accent);
  border-radius: 9px;
  background: var(--rc-surface);
  box-shadow: var(--rc-shadow-raised);
  pointer-events: auto;
  white-space: nowrap;
  z-index: 8;
}

.resonance-canvas .rc-inplace-actions[data-author='user'] {
  border-color: var(--rc-user-accent);
}

.resonance-canvas .rc-inplace-actions[data-author='model'] {
  border-color: var(--rc-model-accent);
}

.resonance-canvas .rc-region-capture {
  cursor: crosshair;
  z-index: 4;
  user-select: none;
}

.resonance-canvas .rc-region-preview {
  position: absolute;
  box-sizing: border-box;
  border: 1.5px solid var(--rc-user-accent);
  background: var(--rc-user-region-bg);
  pointer-events: none;
}

.resonance-canvas .rc-region-cursor {
  display: none;
  position: absolute;
  width: 9px;
  height: 9px;
  transform: translate(-50%, -50%);
  border: 2px solid var(--rc-user-accent);
  background: var(--rc-user-mark-bg);
  pointer-events: none;
}

.resonance-canvas .rc-region-capture:focus-visible .rc-region-cursor {
  display: block;
}

.resonance-canvas .rc-annotation-node {
  position: absolute;
  width: 320px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 12px;
  border: 1px solid var(--rc-border-soft);
  border-radius: var(--rc-radius);
  background: var(--rc-surface);
  box-shadow: var(--rc-shadow);
  z-index: 4;
  cursor: default;
  contain: layout style;
  transition: opacity 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}

.resonance-canvas .rc-annotation-node > * {
  min-inline-size: 0;
}

.resonance-canvas .rc-annotation-node[data-custom-height='true'] {
  overflow: hidden;
}

.resonance-canvas .rc-annotation-node[data-custom-height='true'] > :not(.rc-node-body-wrap):not(.rc-inline-contexts):not([data-no-drag]) {
  flex-shrink: 0;
}

.resonance-canvas .rc-annotation-node[data-custom-height='true'] .rc-inline-contexts {
  flex: 0 1 auto;
  min-block-size: 0;
  max-block-size: 42%;
  overflow-y: auto;
}

.resonance-canvas .rc-annotation-node[data-custom-height='true'] .rc-node-body-wrap {
  flex: 1 1 auto;
  min-block-size: 0;
}

.resonance-canvas .rc-annotation-node[data-custom-height='true'] .rc-node-body {
  flex: 1 1 auto;
  min-block-size: 0;
  max-block-size: none;
  overflow-y: auto;
}

.resonance-canvas .rc-annotation-node[data-author='user']:not([data-article='true']) {
  border-color: color-mix(in srgb, var(--rc-user-accent) 28%, var(--rc-border));
}

.resonance-canvas .rc-annotation-node[data-author='model']:not([data-article='true']) {
  border-color: color-mix(in srgb, var(--rc-model-accent) 32%, var(--rc-border));
}

.resonance-canvas .rc-annotation-node[data-front='true'],
.resonance-canvas .rc-annotation-node[data-focused='true'] {
  z-index: 5;
}

.resonance-canvas .rc-annotation-node[data-editing='true'] {
  z-index: 6;
}

.resonance-canvas .rc-annotation-node[data-resizing='true'] {
  border-color: var(--rc-accent);
  z-index: 6;
}

.resonance-canvas .rc-annotation-resize-width {
  position: absolute;
  inset-block-start: 10px;
  inset-block-end: 16px;
  inset-inline-end: -5px;
  width: 10px;
  cursor: ew-resize;
  user-select: none;
  z-index: 2;
}

.resonance-canvas .rc-annotation-resize-width::after {
  content: '';
  position: absolute;
  inset-block: 8px;
  inset-inline-start: 4px;
  width: 2px;
  border-radius: 2px;
  background: transparent;
  transition: background 0.14s ease;
}

.resonance-canvas .rc-annotation-resize-height {
  position: absolute;
  inset-inline-start: 10px;
  inset-inline-end: 16px;
  inset-block-end: -5px;
  height: 10px;
  cursor: ns-resize;
  user-select: none;
  z-index: 2;
}

.resonance-canvas .rc-annotation-resize-height::after {
  content: '';
  position: absolute;
  inset-inline: 8px;
  inset-block-start: 4px;
  height: 2px;
  border-radius: 2px;
  background: transparent;
  transition: background 0.14s ease;
}

.resonance-canvas .rc-annotation-resize {
  position: absolute;
  inset-block-end: 0;
  inset-inline-end: 0;
  width: 20px;
  height: 20px;
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  color: var(--rc-text-tertiary);
  opacity: 0.42;
  cursor: nwse-resize;
  user-select: none;
  z-index: 3;
  transition: opacity 0.14s ease, color 0.14s ease;
}

.resonance-canvas .rc-annotation-resize-icon {
  display: block;
  pointer-events: none;
}

.resonance-canvas .rc-annotation-node[data-focused='true'] .rc-annotation-resize,
.resonance-canvas .rc-annotation-node[data-selected='true'] .rc-annotation-resize {
  opacity: 0.72;
}

@media (hover: hover) {
  .resonance-canvas .rc-annotation-node:hover .rc-annotation-resize {
    opacity: 0.72;
  }

  .resonance-canvas .rc-annotation-resize:hover {
    color: var(--rc-accent);
    opacity: 1;
  }

  .resonance-canvas .rc-annotation-resize-width:hover::after,
  .resonance-canvas .rc-annotation-resize-height:hover::after {
    background: var(--rc-accent);
  }
}

.resonance-canvas .rc-annotation-node[data-resizing='true'] .rc-annotation-resize {
  color: var(--rc-accent);
  opacity: 1;
}

.resonance-canvas[data-selecting='true'] .rc-annotation-resize,
.resonance-canvas[data-selecting='true'] .rc-annotation-resize-width,
.resonance-canvas[data-selecting='true'] .rc-annotation-resize-height {
  cursor: crosshair;
  pointer-events: none;
}

.resonance-canvas[data-resizing='annotation'] .rc-viewport,
.resonance-canvas[data-resizing='annotation'] .rc-annotation-node {
  cursor: nwse-resize;
}

.resonance-canvas[data-resizing='annotation-width'] .rc-viewport,
.resonance-canvas[data-resizing='annotation-width'] .rc-annotation-node {
  cursor: ew-resize;
}

.resonance-canvas[data-resizing='annotation-height'] .rc-viewport,
.resonance-canvas[data-resizing='annotation-height'] .rc-annotation-node {
  cursor: ns-resize;
}

.resonance-canvas .rc-annotation-node[data-lineage='dimmed'] {
  opacity: 0.35;
}

.resonance-canvas .rc-annotation-node[data-lineage='active'] {
  border-color: color-mix(in srgb, var(--rc-accent) 55%, var(--rc-border-soft));
}

.resonance-canvas .rc-annotation-node[data-source-highlight='true'] {
  border-color: var(--rc-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--rc-accent) 24%, transparent), 0 6px 20px rgba(0, 0, 0, 0.12);
}

.resonance-canvas .rc-annotation-node[data-focused='true'] {
  border-color: var(--rc-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--rc-accent) 26%, transparent), 0 6px 20px rgba(0, 0, 0, 0.14);
}

.resonance-canvas .rc-annotation-node[data-selected='true'] {
  border-color: var(--rc-selected-border);
  background: var(--rc-selected);
  box-shadow: 0 0 0 2px var(--rc-accent);
}

.resonance-canvas .rc-node-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
  min-inline-size: 0;
}

.resonance-canvas .rc-node-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px 5px;
  min-inline-size: 0;
  min-block-size: 24px;
}

.resonance-canvas .rc-code-pill {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--rc-text) 8%, transparent);
  color: var(--rc-text);
  font-size: 11px;
  line-height: 16px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.resonance-canvas .rc-code-pill-material {
  background: var(--rc-accent-soft);
  color: var(--rc-accent);
}

.resonance-canvas .rc-author-badge {
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid transparent;
  font-size: 0.78em;
  line-height: 16px;
  font-weight: 600;
  color: var(--rc-text-secondary);
}

.resonance-canvas .rc-author-badge[data-author='user'] {
  background: var(--rc-user-badge-bg);
  border-color: var(--rc-user-badge-border);
  color: var(--rc-user-ink);
}

.resonance-canvas .rc-author-badge[data-author='model'] {
  background: var(--rc-model-badge-bg);
  border-color: var(--rc-model-badge-border);
  color: var(--rc-model-ink);
}

.resonance-canvas .rc-kind-label,
.resonance-canvas .rc-muted {
  color: var(--rc-text-secondary);
  font-size: 0.8em;
}

.resonance-canvas .rc-turn-badge {
  padding: 0 5px;
  border-radius: 4px;
  font-size: 0.75em;
  font-weight: 600;
  background: var(--rc-model-soft);
  color: var(--rc-model-ink);
}

.resonance-canvas .rc-version-stepper,
.resonance-canvas .rc-version-pill {
  display: inline-flex;
  align-items: center;
  height: 18px;
  border: 1px solid var(--rc-border-soft);
  border-radius: 5px;
  background: color-mix(in srgb, var(--rc-text) 4%, transparent);
  color: var(--rc-text-secondary);
  font-size: 0.73em;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  flex-shrink: 0;
}

.resonance-canvas .rc-version-pill {
  padding: 0 5px;
}

.resonance-canvas .rc-version-stepper {
  padding: 0 1px;
  gap: 1px;
}

.resonance-canvas .rc-version-label {
  padding: 0 3px;
  user-select: none;
}

.resonance-canvas .rc-version-step-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 1.15em;
  line-height: 1;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

@media (hover: hover) {
  .resonance-canvas .rc-version-step-btn:hover:not(:disabled) {
    background: var(--rc-hover);
    color: var(--rc-text);
  }
}

.resonance-canvas .rc-version-step-btn:focus-visible {
  outline: 1.5px solid var(--rc-accent);
  outline-offset: 1px;
}

.resonance-canvas .rc-version-step-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.resonance-canvas .rc-source-jump-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 18px;
  height: 18px;
  padding: 0 3px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--rc-text-tertiary);
  font: inherit;
  font-size: 0.74em;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

.resonance-canvas .rc-source-jump-btn[data-with-code='true'] {
  padding: 0 5px;
}

.resonance-canvas .rc-source-jump-icon {
  display: block;
  flex-shrink: 0;
  transition: transform 0.14s ease;
}

.resonance-canvas .rc-source-jump-btn:focus-visible {
  background: var(--rc-hover);
  color: var(--rc-accent);
}

@media (hover: hover) {
  .resonance-canvas .rc-source-jump-btn:hover {
    background: var(--rc-hover);
    color: var(--rc-accent);
  }
}

.resonance-canvas .rc-source-jump-btn:focus-visible {
  outline: 1.5px solid var(--rc-accent);
  outline-offset: 1px;
}

.resonance-canvas .rc-source-jump-btn:focus-visible .rc-source-jump-icon {
  transform: translate(0.75px, -0.75px);
}

@media (hover: hover) {
  .resonance-canvas .rc-source-jump-btn:hover .rc-source-jump-icon {
    transform: translate(0.75px, -0.75px);
  }
}

@keyframes rc-source-pulse {
  0% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--rc-accent) 42%, transparent);
  }
  45% {
    box-shadow: 0 0 0 6px color-mix(in srgb, var(--rc-accent) 22%, transparent);
  }
  100% {
    box-shadow: 0 0 0 0 transparent;
  }
}

@media (prefers-reduced-motion: reduce) {
  .resonance-canvas .rc-source-jump-icon {
    transition: none;
  }

  .resonance-canvas .rc-source-jump-btn:focus-visible .rc-source-jump-icon {
    transform: none;
  }

  .resonance-canvas .rc-reader-frame[data-source-pulse='true'],
  .resonance-canvas .rc-anchor-chip[data-pulse='true'],
  .resonance-canvas .rc-text-mark[data-pulse='true'],
  .resonance-canvas .rc-highlight-rect[data-pulse='true'],
  .resonance-canvas .rc-inline-item[data-pulsed='true'] {
    animation: none;
  }
}

@media (prefers-reduced-motion: reduce) and (hover: hover) {
  .resonance-canvas .rc-source-jump-btn:hover .rc-source-jump-icon {
    transform: none;
  }
}

.resonance-canvas .rc-node-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  opacity: 0.72;
  transition: opacity 0.14s ease;
}

@media (hover: hover) {
  .resonance-canvas .rc-node-actions {
    opacity: 0;
  }

  .resonance-canvas .rc-annotation-node:hover .rc-node-actions {
    opacity: 1;
  }
}

.resonance-canvas .rc-annotation-node:focus-within .rc-node-actions,
.resonance-canvas .rc-annotation-node[data-focused='true'] .rc-node-actions,
.resonance-canvas .rc-annotation-node[data-selected='true'] .rc-node-actions {
  opacity: 1;
}

.resonance-canvas .rc-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--rc-text-secondary);
  cursor: pointer;
  text-decoration: none;
  transition: background 0.12s ease, color 0.12s ease;
}

@media (hover: hover) {
  .resonance-canvas .rc-icon-btn:hover:not(:disabled) {
    background: var(--rc-hover);
    color: var(--rc-text);
  }

  .resonance-canvas .rc-icon-danger:hover:not(:disabled) {
    background: var(--rc-danger-soft);
    color: var(--rc-danger);
  }
}

.resonance-canvas .rc-icon-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.resonance-canvas .rc-article-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-inline-size: 0;
  overflow: hidden;
  padding: 6px 8px;
  border: 1px solid var(--rc-border-soft);
  border-radius: 7px;
  background: var(--rc-sunken);
}

.resonance-canvas .rc-article-head > svg,
.resonance-canvas .rc-article-head > button {
  flex-shrink: 0;
}

.resonance-canvas .rc-article-jump-btn {
  width: 22px;
  height: 22px;
}

.resonance-canvas .rc-article-name {
  flex: 1 1 auto;
  min-inline-size: 0;
  font-weight: 550;
  font-size: 0.88em;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  white-space: normal;
  overflow-wrap: anywhere;
}

.resonance-canvas .rc-node-quote {
  margin: 0;
  min-inline-size: 0;
  overflow-wrap: anywhere;
  padding-inline-start: 8px;
  border-inline-start: 2px solid color-mix(in srgb, var(--rc-accent) 75%, transparent);
  color: var(--rc-text-secondary);
  font-size: 0.86em;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.resonance-canvas .rc-annotation-node[data-author='user'] .rc-node-quote {
  border-inline-start-color: color-mix(in srgb, var(--rc-user-accent) 78%, transparent);
}

.resonance-canvas .rc-annotation-node[data-author='model'] .rc-node-quote {
  border-inline-start-color: color-mix(in srgb, var(--rc-model-accent) 78%, transparent);
}

.resonance-canvas .rc-node-body-wrap {
  position: relative;
  min-inline-size: 0;
  display: flex;
  flex-direction: column;
}

.resonance-canvas .rc-inline-contexts {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-inline-size: 0;
}

.resonance-canvas .rc-inline-lod-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.resonance-canvas .rc-inline-lod-chip[data-author='user'] {
  background: var(--rc-user-badge-bg);
  color: var(--rc-user-ink);
}

.resonance-canvas .rc-inline-lod-chip[data-author='model'] {
  background: var(--rc-model-badge-bg);
  color: var(--rc-model-ink);
}

.resonance-canvas .rc-inline-item {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px 8px;
  border: 1px solid color-mix(in srgb, var(--rc-border) 70%, transparent);
  border-inline-start: 2.5px solid var(--rc-border);
  border-radius: 7px;
  background: var(--rc-sunken);
  min-inline-size: 0;
  transition: border-color 0.14s ease, box-shadow 0.14s ease, background 0.14s ease;
}

.resonance-canvas .rc-inline-item[data-author='user'] {
  border-inline-start-color: var(--rc-user-accent);
  background: color-mix(in srgb, var(--rc-user-soft) 36%, var(--rc-sunken));
}

.resonance-canvas .rc-inline-item[data-author='model'] {
  border-inline-start-color: var(--rc-model-accent);
  background: color-mix(in srgb, var(--rc-model-soft) 36%, var(--rc-sunken));
}

.resonance-canvas .rc-inline-item[data-lineage-active='true'] {
  border-color: color-mix(in srgb, var(--rc-accent) 50%, var(--rc-border));
}

.resonance-canvas .rc-inline-item[data-focused='true'] {
  border-color: var(--rc-accent);
  box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--rc-accent) 26%, transparent);
}

.resonance-canvas .rc-inline-item[data-selected='true'] {
  border-color: var(--rc-selected-border);
  background: var(--rc-selected);
  box-shadow: 0 0 0 1.5px var(--rc-accent);
}

.resonance-canvas .rc-inline-item[data-pulsed='true'] {
  border-color: var(--rc-accent);
  animation: rc-source-pulse 1s ease-out;
}

.resonance-canvas .rc-inline-item-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-inline-size: 0;
}

.resonance-canvas .rc-inline-item-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px 4px;
  min-inline-size: 0;
}

.resonance-canvas .rc-inline-fold-btn {
  width: 18px;
  height: 18px;
}

.resonance-canvas .rc-inline-fold-icon {
  transition: transform 0.14s ease;
}

.resonance-canvas .rc-inline-item[data-collapsed='true'] .rc-inline-fold-icon {
  transform: rotate(-90deg);
}

.resonance-canvas .rc-inline-code-pill {
  font-size: 10.5px;
  line-height: 15px;
  padding: 0 5px;
}

.resonance-canvas .rc-inline-count-btn {
  display: inline-flex;
  align-items: center;
  height: 17px;
  padding: 0 5px;
  border: 0;
  border-radius: 4px;
  background: color-mix(in srgb, var(--rc-text) 7%, transparent);
  color: var(--rc-text-secondary);
  font: inherit;
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

@media (hover: hover) {
  .resonance-canvas .rc-inline-count-btn:hover {
    background: var(--rc-hover);
    color: var(--rc-accent);
  }
}

.resonance-canvas .rc-inline-actions {
  display: flex;
  align-items: center;
  gap: 1px;
  flex-shrink: 0;
  opacity: 0.72;
  transition: opacity 0.14s ease;
}

.resonance-canvas .rc-inline-actions .rc-icon-btn {
  width: 20px;
  height: 20px;
}

@media (hover: hover) {
  .resonance-canvas .rc-inline-actions {
    opacity: 0;
  }

  .resonance-canvas .rc-inline-item:hover .rc-inline-actions {
    opacity: 1;
  }
}

.resonance-canvas .rc-inline-item:focus-within .rc-inline-actions,
.resonance-canvas .rc-inline-item[data-focused='true'] .rc-inline-actions,
.resonance-canvas .rc-inline-item[data-selected='true'] .rc-inline-actions {
  opacity: 1;
}

.resonance-canvas .rc-inline-collapsed-preview {
  color: var(--rc-text-secondary);
  font-size: 0.82em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.resonance-canvas .rc-inline-item-quote {
  margin: 0;
  min-inline-size: 0;
  overflow-wrap: anywhere;
  padding-inline-start: 7px;
  border-inline-start: 2px solid color-mix(in srgb, var(--rc-text-tertiary) 75%, transparent);
  color: var(--rc-text-secondary);
  font-size: 0.82em;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.resonance-canvas .rc-inline-item[data-author='user'] .rc-inline-item-quote {
  border-inline-start-color: color-mix(in srgb, var(--rc-user-accent) 70%, transparent);
}

.resonance-canvas .rc-inline-item[data-author='model'] .rc-inline-item-quote {
  border-inline-start-color: color-mix(in srgb, var(--rc-model-accent) 70%, transparent);
}

.resonance-canvas .rc-inline-item-body-wrap {
  position: relative;
  min-inline-size: 0;
  display: flex;
  flex-direction: column;
}

.resonance-canvas .rc-inline-item-body {
  min-inline-size: 0;
  user-select: none;
  overflow-wrap: anywhere;
  font-size: 0.86em;
  line-height: 1.5;
  color: var(--rc-text-secondary);
}

.resonance-canvas .rc-inline-item-body pre,
.resonance-canvas .rc-inline-item-body table {
  max-inline-size: 100%;
  overflow-x: auto;
}

.resonance-canvas .rc-inline-item[data-soft-folded='true'] .rc-inline-item-body {
  max-block-size: 140px;
  overflow: hidden;
}

.resonance-canvas .rc-inline-item[data-soft-folded='true'] .rc-inline-item-body-wrap::after {
  content: '';
  position: absolute;
  inset-inline: 0;
  inset-block-end: 22px;
  height: 32px;
  pointer-events: none;
  background: linear-gradient(to bottom, transparent, var(--rc-sunken));
}

.resonance-canvas .rc-inline-item[data-soft-folded='true'][data-selected='true'] .rc-inline-item-body-wrap::after {
  background: linear-gradient(to bottom, transparent, var(--rc-selected));
}

.resonance-canvas .rc-inline-item:not([data-focused='true']) .rc-inline-item-body *,
.resonance-canvas .rc-inline-item:not([data-focused='true']) .rc-inline-item-quote,
.resonance-canvas[data-selecting='true'] .rc-inline-item .rc-inline-item-body,
.resonance-canvas[data-selecting='true'] .rc-inline-item .rc-inline-item-body *,
.resonance-canvas[data-selecting='true'] .rc-inline-item .rc-inline-item-quote {
  user-select: none;
}

.resonance-canvas:not([data-selecting='true']) .rc-inline-item[data-focused='true'] .rc-inline-item-body,
.resonance-canvas:not([data-selecting='true']) .rc-inline-item[data-focused='true'] .rc-inline-item-quote {
  user-select: text;
}

.resonance-canvas .rc-node-body {
  min-inline-size: 0;
  user-select: none;
  overflow-wrap: anywhere;
  font-size: 0.92em;
  line-height: 1.55;
  overflow: visible;
}

.resonance-canvas .rc-node-body-inner {
  display: flow-root;
  min-inline-size: 0;
}

.resonance-canvas .rc-node-body .katex-display,
.resonance-canvas .rc-inline-item-body .katex-display {
  max-width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
}

.resonance-canvas .rc-annotation-node[data-soft-folded='true'] .rc-node-body {
  max-block-size: 440px;
  overflow: hidden;
}

.resonance-canvas .rc-annotation-node[data-soft-folded='true'] .rc-node-body-wrap::after {
  content: '';
  position: absolute;
  inset-inline: 0;
  inset-block-end: 24px;
  height: 44px;
  pointer-events: none;
  background: linear-gradient(to bottom, transparent, var(--rc-surface));
}

.resonance-canvas .rc-annotation-node[data-soft-folded='true'][data-selected='true'] .rc-node-body-wrap::after {
  background: linear-gradient(to bottom, transparent, var(--rc-selected));
}

.resonance-canvas .rc-body-fold-btn {
  position: relative;
  z-index: 1;
  margin-block-start: 2px;
  padding: 3px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--rc-text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.35;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

.resonance-canvas .rc-body-fold-icon {
  transition: transform 0.14s ease;
}

.resonance-canvas .rc-annotation-node[data-body-expanded='true'] .rc-body-fold-icon {
  transform: rotate(180deg);
}

@media (hover: hover) {
  .resonance-canvas .rc-body-fold-btn:hover {
    background: var(--rc-hover);
    color: var(--rc-text);
  }
}

.resonance-canvas .rc-node-body-lod {
  color: var(--rc-text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.resonance-canvas .rc-annotation-node:not([data-focused='true']) .rc-node-body *,
.resonance-canvas .rc-annotation-node:not([data-focused='true']) .rc-node-quote,
.resonance-canvas[data-selecting='true'] .rc-annotation-node .rc-node-body,
.resonance-canvas[data-selecting='true'] .rc-annotation-node .rc-node-body *,
.resonance-canvas[data-selecting='true'] .rc-annotation-node .rc-node-quote {
  user-select: none;
}

.resonance-canvas:not([data-selecting='true']) .rc-annotation-node[data-focused='true'] .rc-node-body,
.resonance-canvas:not([data-selecting='true']) .rc-annotation-node[data-focused='true'] .rc-node-quote {
  user-select: text;
}

.resonance-canvas .rc-node-body > :first-child,
.resonance-canvas .rc-node-body-inner > :first-child {
  margin-block-start: 0;
}

.resonance-canvas .rc-node-body > :last-child,
.resonance-canvas .rc-node-body-inner > :last-child {
  margin-block-end: 0;
}

.resonance-canvas .rc-node-body pre,
.resonance-canvas .rc-node-body table {
  max-inline-size: 100%;
  overflow-x: auto;
}

.resonance-canvas .rc-node-links {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.resonance-canvas .rc-link-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 0;
  border-radius: 6px;
  background: color-mix(in srgb, var(--rc-link) 10%, transparent);
  color: var(--rc-link);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background 0.12s ease;
}

.resonance-canvas .rc-link-chip[data-target-author='user'] {
  background: var(--rc-user-soft);
  color: var(--rc-user-ink);
}

.resonance-canvas .rc-link-chip[data-target-author='model'] {
  background: var(--rc-model-soft);
  color: var(--rc-model-ink);
}

@media (hover: hover) {
  .resonance-canvas .rc-link-chip:hover {
    background: color-mix(in srgb, var(--rc-link) 18%, transparent);
  }

  .resonance-canvas .rc-link-chip[data-target-author='user']:hover {
    background: color-mix(in srgb, var(--rc-user-accent) 26%, transparent);
  }

  .resonance-canvas .rc-link-chip[data-target-author='model']:hover {
    background: color-mix(in srgb, var(--rc-model-accent) 24%, transparent);
  }
}

.resonance-canvas .rc-pending-deletion,
.resonance-canvas .rc-delete-confirm,
.resonance-canvas .rc-conflict-box {
  gap: 6px;
  padding: 7px 8px;
  border-radius: 7px;
  background: var(--rc-sunken);
  font-size: 0.85em;
}

.resonance-canvas .rc-node-editor,
.resonance-canvas .rc-inline-composer {
  gap: 8px;
}

.resonance-canvas .rc-inline-composer {
  position: absolute;
  width: 310px;
  padding: 11px 12px;
  border: 1px solid var(--rc-accent);
  border-radius: var(--rc-radius);
  background: var(--rc-surface);
  box-shadow: var(--rc-shadow-raised);
  z-index: 7;
}

.resonance-canvas .rc-inline-composer-head {
  font-size: 0.9em;
}

.resonance-canvas .rc-textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 7px 9px;
  border: 1px solid var(--rc-border);
  border-radius: 7px;
  background: var(--rc-background);
  color: var(--rc-text);
  font: inherit;
  resize: vertical;
}

.resonance-canvas .rc-textarea:focus {
  outline: 2px solid var(--rc-accent);
  outline-offset: -1px;
}

.resonance-canvas .rc-node-editor .rc-textarea {
  min-block-size: 76px;
  max-block-size: 320px;
  overflow-y: auto;
}

.resonance-canvas .rc-reply-picker summary {
  font-size: 0.84em;
  color: var(--rc-text-secondary);
  cursor: pointer;
}

.resonance-canvas .rc-reply-picker ul {
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
  max-block-size: 130px;
  overflow: auto;
  gap: 3px;
}

.resonance-canvas .rc-reply-picker label {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 0.82em;
  cursor: pointer;
}

.resonance-canvas .rc-reply-picker input {
  margin: 3px 3px 3px 4px;
}

.resonance-canvas .rc-popover-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.resonance-canvas .rc-marquee {
  display: none;
  position: absolute;
  border: 1.5px solid var(--rc-accent);
  background: color-mix(in srgb, var(--rc-accent) 12%, transparent);
  pointer-events: none;
  z-index: 5;
}

.resonance-canvas .rc-hud-bar {
  position: absolute;
  inset-block-start: 12px;
  inset-inline: 14px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: start;
  column-gap: 4px;
  pointer-events: none;
  z-index: 8;
}

.resonance-canvas .rc-hud-cluster {
  display: flex;
  align-items: center;
  gap: 6px;
  min-inline-size: 0;
  max-inline-size: 100%;
  pointer-events: auto;
}

.resonance-canvas .rc-hud-left {
  justify-self: start;
}

.resonance-canvas .rc-hud-center {
  justify-self: center;
}

.resonance-canvas .rc-hud-right {
  justify-self: end;
}

.resonance-canvas .rc-hud-island {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-block-size: 34px;
  padding: 3px;
  border-radius: 10px;
  box-sizing: border-box;
  max-inline-size: 100%;
}

.resonance-canvas .rc-hud-sep {
  width: 1px;
  height: 14px;
  background: var(--rc-border);
  margin-inline: 2px;
  flex-shrink: 0;
}

.resonance-canvas .rc-hud-btn,
.resonance-canvas .rc-toolbar-btn,
.resonance-canvas .rc-toolbar-paper {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-block-size: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--rc-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.25;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

.resonance-canvas .rc-toolbar-paper {
  padding-inline: 3px 6px;
}

.resonance-canvas .rc-hud-icon-btn {
  min-inline-size: 28px;
  padding-inline: 6px;
  justify-content: center;
}

.resonance-canvas .rc-zoom-btn {
  min-inline-size: 46px;
  padding-inline: 6px;
  justify-content: center;
  font-variant-numeric: tabular-nums;
}

.resonance-canvas .rc-hud-count,
.resonance-canvas .rc-panel-count {
  padding: 0 5px;
  border-radius: 999px;
  corner-shape: round;
  background: color-mix(in srgb, var(--rc-text) 7%, transparent);
  color: var(--rc-text-secondary);
  font-size: 11px;
  font-weight: 600;
  line-height: 17px;
  font-variant-numeric: tabular-nums;
}

@media (hover: hover) {
  .resonance-canvas .rc-hud-btn:hover:not(:disabled),
  .resonance-canvas .rc-toolbar-btn:hover:not(:disabled),
  .resonance-canvas .rc-toolbar-paper:hover {
    background: var(--rc-hover);
  }
}

.resonance-canvas .rc-hud-btn[data-active='true'],
.resonance-canvas .rc-toolbar-btn[data-active='true'] {
  background: var(--rc-accent-soft);
  color: var(--rc-accent);
}

/* Where the canvas is narrow, long words give way before the parts of the bar meet. */
.resonance-canvas .rc-hud-bar :is(.rc-hud-island, .rc-hud-btn:not(.rc-hud-icon-btn), .rc-hud-label) {
  min-inline-size: 0;
}

.resonance-canvas .rc-hud-label {
  overflow: hidden;
  text-overflow: ellipsis;
}

.resonance-canvas .rc-hud-btn[data-active='true'] .rc-hud-count {
  background: color-mix(in srgb, var(--rc-accent) 16%, transparent);
  color: var(--rc-accent);
}

.resonance-canvas .rc-hud-btn:disabled,
.resonance-canvas .rc-toolbar-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.resonance-canvas .rc-reader-toolbar-dock {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  max-inline-size: 100%;
  pointer-events: auto;
}

.resonance-canvas .rc-reader-toolbar {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-inline-size: 100%;
}

.resonance-canvas .rc-toolbar-paper-name {
  max-inline-size: 140px;
}

.resonance-canvas .rc-toolbar-segmented {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--rc-text) 5%, transparent);
}

.resonance-canvas .rc-toolbar-segmented button {
  padding: 3px 8px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--rc-text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

.resonance-canvas .rc-toolbar-segmented button[data-active='true'] {
  background: var(--rc-background);
  color: var(--rc-text);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
}

.resonance-canvas .rc-toolbar-popover {
  position: absolute;
  inset-block-start: calc(100% + 6px);
  inset-inline-start: 50%;
  transform: translateX(-50%);
  width: min(380px, calc(100cqi - 40px));
  gap: 6px;
  padding: 8px;
  border-radius: 10px;
  box-shadow: var(--rc-shadow-raised);
  z-index: 9;
}

/* What a host puts over the bottom edge spans the whole width, so the dock always clears it. */
.resonance-canvas .rc-viewport-dock {
  position: absolute;
  inset-block-end: calc(var(--rc-inset-bottom) + 12px);
  inset-inline-end: 16px;
  z-index: 8;
  pointer-events: auto;
}

.resonance-canvas .rc-banner-stack {
  position: absolute;
  inset-block-start: 56px;
  inset-inline: 50% auto;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  max-inline-size: min(560px, calc(100% - 28px));
  z-index: 9;
  pointer-events: none;
}

.resonance-canvas .rc-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px;
  border-radius: 10px;
  pointer-events: auto;
}

.resonance-canvas .rc-banner-top {
  border-color: var(--rc-border);
}

.resonance-canvas .rc-banner-error {
  border-color: var(--rc-danger);
}

.resonance-canvas .rc-empty-state {
  position: absolute;
  inset-block-start: calc(50% - var(--rc-inset-bottom) / 2);
  inset-inline-start: 50%;
  transform: translate(-50%, -50%);
  text-align: center;
  max-inline-size: 380px;
  pointer-events: none;
}

.resonance-canvas .rc-empty-state h2 {
  margin: 0 0 6px;
  font-size: 1.15em;
  font-weight: 700;
  line-height: inherit;
}

.resonance-canvas .rc-empty-state p {
  margin: 0;
  color: var(--rc-text-secondary);
}

.resonance-canvas .rc-bottom-dock {
  position: absolute;
  inset-block-end: calc(var(--rc-inset-bottom) + 10px);
  inset-inline: 14px;
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  justify-content: center;
  align-items: flex-end;
  gap: 8px;
  pointer-events: none;
  z-index: 9;
}

.resonance-canvas .rc-selection-dock,
.resonance-canvas .rc-activity-drawer {
  pointer-events: auto;
  max-inline-size: min(760px, 100%);
}

.resonance-canvas .rc-selection-dock {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.resonance-canvas .rc-selection-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-block-size: 36px;
  box-sizing: border-box;
  border-radius: 999px;
  corner-shape: round;
  gap: 8px;
  padding: 4px 6px 4px 12px;
  box-shadow: var(--rc-shadow-raised);
}

.resonance-canvas .rc-selection-bar.rc-selection-hint {
  min-block-size: 30px;
  padding: 3px 6px 3px 11px;
  gap: 7px;
  font-size: 12.5px;
  border-color: color-mix(in srgb, var(--rc-accent) 35%, var(--rc-border));
  background: color-mix(in srgb, var(--rc-accent) 12%, var(--rc-surface));
  color: var(--rc-text);
}

.resonance-canvas .rc-selection-hint > svg {
  flex-shrink: 0;
  color: var(--rc-accent);
}

.resonance-canvas .rc-selection-summary {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 12.5px;
}

.resonance-canvas .rc-selection-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.resonance-canvas .rc-selection-reply-popover {
  width: min(460px, 92cqi);
  padding: 10px 12px;
  border-radius: 12px;
  box-shadow: var(--rc-shadow-raised);
  gap: 8px;
}

.resonance-canvas .rc-selection-reply-head {
  display: flex;
  justify-content: space-between;
  font-size: 0.88em;
  font-weight: 600;
}

.resonance-canvas .rc-activity-drawer {
  width: auto;
  max-inline-size: min(440px, calc(100cqi - 32px));
  overflow: hidden;
  border-radius: 12px;
}

.resonance-canvas .rc-activity-drawer[data-compact='true'] {
  border-radius: 999px;
  corner-shape: round;
}

.resonance-canvas .rc-activity-drawer[data-expanded='true'] {
  width: min(440px, calc(100cqi - 32px));
  box-shadow: var(--rc-shadow-raised);
}

.resonance-canvas .rc-activity-bar {
  min-block-size: 34px;
  box-sizing: border-box;
  gap: 8px;
  padding: 4px 6px 4px 12px;
}

.resonance-canvas .rc-activity-status {
  display: flex;
  align-items: center;
  gap: 8px;
  min-inline-size: 0;
  font-size: 12.5px;
}

.resonance-canvas .rc-activity-summary {
  color: var(--rc-text-secondary);
}

.resonance-canvas .rc-activity-controls {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.resonance-canvas .rc-activity-body {
  max-block-size: 260px;
  overflow: auto;
  padding: 8px 12px 12px;
  border-block-start: 1px solid var(--rc-border-soft);
  gap: 10px;
}

.resonance-canvas .rc-activity-section h4 {
  margin: 0 0 4px;
  font-size: 0.78em;
  font-weight: 600;
  line-height: inherit;
  color: var(--rc-text-secondary);
}

.resonance-canvas .rc-activity-reasoning {
  max-block-size: 160px;
  overflow-y: auto;
  font-size: 12.5px;
  line-height: 1.55;
}

.resonance-canvas .rc-activity-steps {
  margin: 0;
  padding: 0;
  list-style: none;
  gap: 2px;
  font-size: 12.5px;
}

.resonance-canvas .rc-activity-steps li {
  display: flex;
  align-items: center;
  gap: 6px;
}

.resonance-canvas .rc-step-jump {
  width: 100%;
  text-align: start;
  padding: 3px 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--rc-text);
  font: inherit;
  cursor: pointer;
  text-decoration: none;
  transition: background 0.12s ease, color 0.12s ease;
}

@media (hover: hover) {
  .resonance-canvas .rc-step-jump:hover {
    background: var(--rc-hover);
    color: var(--rc-accent);
  }
}

.resonance-canvas .rc-error-text {
  margin: 0;
  color: var(--rc-danger);
  font-size: 0.86em;
}

.resonance-canvas .rc-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border: 1px solid var(--rc-border);
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 0.86em;
  cursor: pointer;
}

.resonance-canvas .rc-btn[data-variant] {
  white-space: nowrap;
}

.resonance-canvas .rc-btn[data-variant='ghost'],
.resonance-canvas .rc-btn[data-variant='toolbar'] {
  border-color: transparent;
}

.resonance-canvas .rc-btn[data-variant='primary'] {
  border-color: transparent;
  background: var(--rc-accent);
  color: var(--rc-background);
}

@media (hover: hover) {
  .resonance-canvas .rc-btn[data-variant]:not([data-variant='primary'], :disabled):hover {
    background: var(--rc-hover);
  }
}

.resonance-canvas .rc-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.resonance-canvas .rc-btn-danger {
  color: var(--rc-danger);
}

.resonance-canvas .rc-state-dot {
  display: inline-block;
  flex-shrink: 0;
  aspect-ratio: 1;
  border-radius: 50%;
  corner-shape: round;
  background: var(--rc-text-tertiary);
}

.resonance-canvas .rc-state-dot[data-state='done'] {
  background: var(--rc-success);
}

.resonance-canvas .rc-state-dot[data-state='warning'] {
  background: var(--rc-warning);
}

.resonance-canvas .rc-state-dot[data-state='error'] {
  background: var(--rc-danger);
}

.resonance-canvas .rc-state-dot[data-state='ongoing'] {
  background: var(--rc-accent);
  animation: rc-state-dot 1.2s ease-in-out infinite alternate;
}

@keyframes rc-state-dot {
  to { opacity: 0.35; }
}

@media (prefers-reduced-motion: reduce) {
  .resonance-canvas .rc-state-dot[data-state='ongoing'] {
    animation: none;
  }
}

.resonance-canvas .rc-lightbox {
  inline-size: 100vw;
  block-size: 100vh;
  max-inline-size: none;
  max-block-size: none;
  margin: 0;
  padding: 24px;
  box-sizing: border-box;
  border: 0;
  background: rgb(0 0 0 / 78%);
}

.resonance-canvas .rc-lightbox[open] {
  display: grid;
  place-items: center;
}

.resonance-canvas .rc-lightbox img {
  max-inline-size: 100%;
  max-block-size: calc(100vh - 48px);
  object-fit: contain;
}

/* Fingers may scroll what is above the canvas. */
.resonance-canvas .rc-lightbox,
.resonance-canvas .rc-lightbox * {
  touch-action: auto;
}

.resonance-canvas .rc-lightbox-close {
  position: absolute;
  inset-block-start: 14px;
  inset-inline-end: 14px;
  inline-size: 36px;
  block-size: 36px;
  border: 0;
  border-radius: 10px;
  background: rgb(255 255 255 / 14%);
  color: #ffffff;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.resonance-canvas .rc-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}

.resonance-canvas .rc-index-panel {
  position: absolute;
  inset-block-start: 56px;
  inset-inline-start: 14px;
  width: min(340px, calc(100% - 54px));
  max-block-size: min(460px, calc(100% - var(--rc-inset-bottom) - 120px));
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  box-shadow: var(--rc-shadow-raised);
  z-index: 8;
}

.resonance-canvas .rc-index-head {
  font-size: 13px;
}

.resonance-canvas .rc-panel-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.resonance-canvas .rc-index-search {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 9px;
  border: 1px solid var(--rc-border);
  border-radius: 7px;
  background: var(--rc-background);
  color: var(--rc-text);
  font: inherit;
  font-size: 0.88em;
}

.resonance-canvas .rc-index-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.resonance-canvas .rc-index-chip {
  padding: 2px 8px;
  border: 1px solid var(--rc-border);
  border-radius: 999px;
  corner-shape: round;
  background: transparent;
  color: var(--rc-text-secondary);
  font: inherit;
  font-size: 0.78em;
  cursor: pointer;
}

.resonance-canvas .rc-index-chip[data-active='true'] {
  border-color: var(--rc-accent);
  background: var(--rc-accent-soft);
  color: var(--rc-accent);
}

.resonance-canvas .rc-index-batch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.82em;
}

.resonance-canvas .rc-index-batch-btn {
  padding: 2px 6px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--rc-link);
  font: inherit;
  cursor: pointer;
}

@media (hover: hover) {
  .resonance-canvas .rc-index-batch-btn:hover {
    background: var(--rc-hover);
  }
}

.resonance-canvas .rc-index-list {
  margin: 0;
  padding: 0;
  list-style: none;
  flex: 1 1 auto;
  min-block-size: 0;
  overflow-y: auto;
  gap: 2px;
}

.resonance-canvas .rc-index-row {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 7px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  transition: background 0.12s ease;
}

@media (hover: hover) {
  .resonance-canvas .rc-index-row:hover {
    background: var(--rc-hover);
  }
}

.resonance-canvas .rc-index-row[data-focused='true'] {
  background: color-mix(in srgb, var(--rc-accent) 10%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--rc-accent) 45%, transparent);
}

.resonance-canvas .rc-index-row[data-selected='true'] {
  background: var(--rc-selected);
}

.resonance-canvas .rc-index-row input[type='checkbox'] {
  margin-block-start: 3px;
  cursor: pointer;
}

.resonance-canvas .rc-index-jump {
  flex: 1 1 auto;
  min-inline-size: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: start;
  gap: 3px;
  cursor: pointer;
}

.resonance-canvas .rc-index-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.resonance-canvas .rc-index-preview {
  font-size: 0.85em;
  color: var(--rc-text-secondary);
}

.resonance-canvas .rc-inline-badge {
  padding: 0 5px;
  border-radius: 4px;
  font-size: 0.74em;
  font-weight: 600;
  background: color-mix(in srgb, var(--rc-accent) 12%, transparent);
  color: var(--rc-accent);
}

.resonance-canvas .rc-index-popout-btn {
  flex-shrink: 0;
  opacity: 0.55;
}

.resonance-canvas .rc-index-row:focus-within .rc-index-popout-btn {
  opacity: 1;
}

@media (hover: hover) {
  .resonance-canvas .rc-index-row:hover .rc-index-popout-btn {
    opacity: 1;
  }
}

.resonance-canvas .rc-index-empty {
  margin: 8px 0;
  text-align: center;
}

.resonance-canvas .rc-backup-panel {
  width: min(390px, calc(100% - 54px));
}

.resonance-canvas .rc-backup-footer {
  gap: 8px;
  padding-block-start: 8px;
  border-block-start: 1px solid var(--rc-border-soft);
}

.resonance-canvas .rc-backup-hint {
  margin: 0;
  font-size: 0.8em;
  line-height: 1.45;
  color: var(--rc-text-secondary);
}

.resonance-canvas .rc-backup-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.resonance-canvas .rc-backup-row {
  align-items: center;
}

.resonance-canvas .rc-backup-row .rc-index-meta {
  flex-wrap: nowrap;
  min-inline-size: 0;
}

.resonance-canvas .rc-backup-row .rc-index-meta > svg {
  flex-shrink: 0;
}

.resonance-canvas .rc-backup-name {
  min-inline-size: 0;
  font-weight: 500;
  font-size: 0.88em;
}

.resonance-canvas .rc-backup-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.78em;
  color: var(--rc-text-secondary);
}

.resonance-canvas .rc-backup-row-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.resonance-canvas .rc-composer-hint {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  min-block-size: 26px;
  box-sizing: border-box;
  gap: 6px;
  padding: 2px 6px 2px 10px;
  border-radius: 999px;
  corner-shape: round;
  color: var(--rc-text-tertiary);
  font-size: 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.resonance-canvas .rc-composer {
  position: absolute;
  inset-block-end: calc(var(--resonance-inset-bottom, 0px) + 12px);
  inset-inline: 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-inline-size: 640px;
  margin-inline: auto;
  padding: 6px;
  box-sizing: border-box;
  border-radius: 14px;
  box-shadow: var(--rc-shadow-raised);
  z-index: 8;
}

.resonance-canvas .rc-composer:focus-within {
  border-color: color-mix(in srgb, var(--rc-accent) 45%, var(--rc-border));
}

.resonance-canvas .rc-composer[data-dropping] {
  outline: 2px dashed var(--rc-accent);
  outline-offset: 3px;
  background: var(--rc-accent-soft);
}

.resonance-canvas .rc-composer-row {
  display: flex;
  align-items: flex-end;
  gap: 4px;
}

.resonance-canvas .rc-composer-text {
  flex: 1 1 auto;
  min-inline-size: 0;
  max-block-size: 9.5em;
  padding: 5px 4px;
  box-sizing: border-box;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--rc-text);
  font: inherit;
  line-height: 1.45;
  resize: none;
}

.resonance-canvas .rc-composer-text::placeholder {
  color: var(--rc-text-tertiary);
}

.resonance-canvas .rc-composer-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  inline-size: 30px;
  block-size: 30px;
  padding: 0;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--rc-text-secondary);
  cursor: pointer;
}

@media (hover: hover) {
  .resonance-canvas .rc-composer-btn:hover:not(:disabled) {
    background: var(--rc-hover);
  }
}

.resonance-canvas .rc-composer-send:not(:disabled),
.resonance-canvas .rc-composer-send:hover:not(:disabled) {
  background: var(--rc-accent);
  color: var(--rc-background);
}

.resonance-canvas .rc-composer-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.resonance-canvas .rc-composer-files {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  max-block-size: 8em;
  margin: 0;
  padding: 2px 2px 0;
  overflow-y: auto;
  list-style: none;
}

.resonance-canvas .rc-composer-file {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-inline-size: 220px;
  padding-inline-start: 8px;
  border: 1px solid var(--rc-border);
  border-radius: 8px;
  font-size: 0.86em;
}

.resonance-canvas .rc-composer-file-name {
  min-inline-size: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.resonance-canvas .rc-composer .rc-error-text {
  margin: 0 6px 4px;
}

@container (max-width: 980px) {
  .resonance-canvas .rc-toolbar-label,
  .resonance-canvas .rc-hud-right .rc-hud-label {
    display: none;
  }
}

@container (max-width: 959px) {
  .resonance-canvas .rc-viewport-dock {
    inset-inline-end: 14px;
  }

  .resonance-canvas .rc-bottom-dock {
    inset-block-end: calc(var(--rc-inset-bottom) + 54px);
  }
}

@container (max-width: 800px) {
  .resonance-canvas .rc-hud-bar {
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: 8px;
  }

  .resonance-canvas .rc-hud-center {
    grid-column: 1 / -1;
    grid-row: 2;
    justify-self: center;
  }

  .resonance-canvas .rc-banner-stack,
  .resonance-canvas .rc-index-panel {
    inset-block-start: 96px;
  }
}

@container (max-width: 440px) {
  .resonance-canvas .rc-hud-left .rc-hud-label {
    display: none;
  }
}

@media (pointer: coarse) {
  /* Safari zooms the whole page into a smaller field, and fingers on the canvas cannot zoom it back. */
  .resonance-canvas .rc-viewport :is(input, textarea) {
    font-size: 16px;
  }

  .resonance-canvas:not([data-mouse]) .rc-selection-fab {
    transform: scale(calc(1 / var(--canvas-zoom, 1)));
  }

  /* The button may stand beyond the end of its reader, where a card would hide it. The frame of the selection mode has to stay above. */
  .resonance-canvas:not([data-mouse], [data-selecting]) .rc-reader-frame:has(.rc-selection-fab) {
    z-index: 7;
  }

  /* On a paper only words can be selected. Beside them Safari would take the whole page when a finger rests before it pans. */
  .resonance-canvas:not([data-mouse]) :is(.rc-pdf-continuous, .rc-pdf-text-layer) {
    user-select: none;
  }

  /* In selection mode a finger draws a frame from anywhere. Resting on a text first must not select in it. */
  .resonance-canvas[data-selecting]:not([data-mouse]) .rc-reader-body,
  .resonance-canvas[data-selecting]:not([data-mouse]) .rc-reader-body * {
    user-select: none;
  }

  /* Nor may Safari open its menu for a link or an image there, or drag it away. */
  .resonance-canvas[data-selecting]:not([data-mouse]) .rc-viewport :is(a, img) {
    -webkit-touch-callout: none;
    -webkit-user-drag: none;
  }

  /* What was selected before does not show until that mode ends. */
  .resonance-canvas[data-selecting]:not([data-mouse]) .rc-selection-fab {
    display: none;
  }

  /* From afar, a finger only pans, zooms, and picks: it cannot tell a title, a button, or a link from what is around it. */
  .resonance-canvas[data-far]:not([data-mouse]) .rc-world :is(
    .rc-node-header, .rc-article-head, .rc-reader-header, [role='separator'],
    .rc-annotation-node :is(a, button):not(.rc-node-editor *), .rc-markdown-surface-content :is(a, button)
  ) {
    pointer-events: none;
  }
}
`.replace(/\buser-select: \w+;/g, '-webkit-$& $&')

const sheets = new WeakMap<Document, CSSStyleSheet>()

/** Styles the canvases of a document, once. A page that forbids inline styles still allows such a sheet. */
export function ensureCanvasStyles(doc: Document): void {
  const view = doc.defaultView
  if (sheets.has(doc) || !view?.CSSStyleSheet || !doc.adoptedStyleSheets) return
  const sheet = new view.CSSStyleSheet()
  sheet.replaceSync(canvasStyles)
  sheets.set(doc, sheet)
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]
}

/** Takes the styles out of a document that will show no canvas any more. */
export function removeCanvasStyles(doc: Document): void {
  const sheet = sheets.get(doc)
  if (!sheet) return
  sheets.delete(doc)
  doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((other) => other !== sheet)
}
