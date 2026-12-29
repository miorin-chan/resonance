# Changelog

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
