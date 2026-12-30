# Changelog

## 0.1.7 — 2026-12-30

- Run the canvas in any React page with a Node.js server.
  `Workbench` from `@miorin/resonance/node` keeps the canvases of any number of folders
  and answers what `ResonanceCanvas` asks through the `WorkbenchApi` that a host writes.
  [`examples/standalone`](examples/standalone) is a complete host,
  and [Hosting the canvas](docs/hosting.md) covers what a host decides.
- Export only what a host needs, so 217 of 323 names are gone: the storage, tools, and PDF worker behind `Workbench`,
  the parts of the canvas behind `ResonanceCanvas`, and the functions of the data model.
  `WorkbenchApi` gains `input`, `MaterialBlobStore` now consists of `read`, `save`, and `hostPath`,
  `WorkbenchError` no longer takes a message, and `style` replaces `composerOverlay` and also sets the theme.
  The icons in `primitives` have shorter names, and the error code `wrong-preset` is now `wrong-session`.
- Keep canvases in `.resonance` by default.
  Pass `dirName: '.dsh/resonance'` to `Workbench` to go on with those that 0.1.6 has written.
- Keep a draft open when its card leaves the screen, becomes too small to read, or gives way to its paper,
  and keep the text of a reply until it is saved or canceled.
- Hold moved and resized cards in place until the server has answered,
  also after a quick undo or a lost connection, and connect again without help.
  Let go of the connection while the browser keeps a page for its Back button.
- Let the button beside a deleted note bring back that note and nothing else.
  Undo no change twice while others are still being saved, and miss none because the clock of the server differs.
- Limit undo, redo, and Escape to the canvas that was used last, and leave Escape to an input method
  that is still at work.
- Keep the button that highlights a selection off the selected text when the canvas is zoomed out,
  and out of the way while the mouse is still selecting.
- Keep the top bar, the reader's toolbar, and the materials panel inside narrow canvases.
- Copy originals into the folder whatever characters their identifiers contain, and keep the only copy of an original.
- Say why an original cannot be opened.

## 0.1.6 — 2026-12-30

- Pan, zoom and arrange the co-reading canvas by touch with `@miorin/spatial-canvas` 0.1.1.
- Keep highlights aligned when scrolling wide tables and allow region selection over an existing highlight.
- Fix PDF text search in Safari and report when a PDF cannot be opened or searched.

## 0.1.5 — 2026-12-29

- Build the canvas camera, dot grid, and edges on `@miorin/spatial-canvas`.
  This package no longer exports `Box`, `Camera`, the camera and edge geometry, `EdgesLayer`,
  or `useCounterScaleRef`, so import them from there; `focusNearestMaterialCamera` is now `focusNearestCamera`,
  and `--rc-zoom` is now `--canvas-zoom`.
- Apply hover styles only on devices that can hover, so a tap on a touch screen no longer leaves them on.
- Keep the default status dot round under smooth-corner themes.

## 0.1.4 — 2026-12-28

- Size the canvas in the composer overlay independently of the host's overlay attribute selector.

## 0.1.3 — 2026-12-26

- Keep canvas pills, chips, and count badges round under smooth-corner themes.

## 0.1.2 — 2026-12-22

- Align localized copy across all eight locales with formal address and host terminology.

## 0.1.1 — 2026-12-19

- Move overlapping spatial cards clear of readers that grow past their stored height.
- Keep the zoom dock and HUD above the host composer so controls stay reachable.

## 0.1.0

- Extract the harness-agnostic spatial co-reading core (`@miorin/resonance/core`),
  Node.js workbench/PDF/tools engine (`@miorin/resonance/node`), and React spatial canvas (`@miorin/resonance/react`)
  from `@miorin/dsh-resonance`.
- Introduce `MaterialBlobStore` (with `createDirectoryBlobStore`), framework-agnostic `createWorkbenchTools`,
  and pluggable `ResonancePrimitives` (with standalone defaults).
