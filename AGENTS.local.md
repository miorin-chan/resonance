# AGENTS.local

Project rules for `@miorin/resonance`.
This file supplements [AGENTS.md](AGENTS.md); read that file first.
Where the two conflict, this file wins.

## Scope

- `@miorin/resonance` is the harness-agnostic isomorphic library for Resonance spatial co-reading:
  `./core` (domain model, DAG, immutable versioning, layout, geometry, prompt context, 8-locale dictionaries,
  and formatters), `./node` (atomic workspace store, blob storage abstraction, PDF worker and asset delivery,
  activity tracking, and framework-agnostic workbench tools), and `./react` (spatial canvas, multi-format readers,
  and pluggable UI primitives).
- Keep all DeepSeek Harness integration (Cordis services, presets, Typert RPC, slots,
  and native composer guards) inside `@miorin/dsh-resonance` rather than here.
- Design boundaries and invariants live in [DESIGN.md](DESIGN.md).

## Project documentation

- `README.md` is for consumers and prefers English; `README.zh.md` is its Chinese version.
- [DESIGN.md](DESIGN.md) is the product and architecture design entry point in Chinese.
- `CHANGELOG.md` records changes for each release.

## Implementation

- Keep zero `@deepseek-ai/*` runtime or type dependencies across `package.json`, `src/`, `test/`, and emitted `dist/`.
- Keep exported signatures free of Node ambient types (`Buffer`, `NodeJS.*`) so `.d.ts` files
  in `dist/` remain clean for isomorphic and browser consumers.
- Never bundle `pdfjs-dist` runtime code into browser entry points; keep PDF.js assets served lazily
  via `readPdfAsset` and `WorkbenchApi.readPdfAsset`.
- Keep all eight locales (`en`, `zh`, `ja`, `de`, `es`, `fr`, `pt`, `ru`) synchronized with matching keys
  and `{placeholder}` variables.

## Verification

- Run `npm run check` (`build`, `typecheck`, `test:unit`, and `scripts/build.mts --check`)
  before reporting changes complete.
- From the workspace root, run `python3 -B tools/reflow/src md <path>` to format edited Markdown.
- Keep `AGENTS.md` byte-for-byte identical to the workspace shared template.
