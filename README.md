# @miorin/resonance

English | [中文](README.zh.md)

Isomorphic spatial co-reading library providing the immutable DAG annotation model,
layout and camera geometry engine, Node.js workspace storage, PDF worker and collaboration tools,
eight-locale dictionaries, and React spatial canvas.

See [DESIGN.md](DESIGN.md) for architecture boundaries, contracts, and invariants.

## Subpath exports

- `@miorin/resonance` / `@miorin/resonance/core`: pure TypeScript domain contract, Zod schemas,
  DAG & immutable version graph mutations, inline topology, auto-layout, camera & search geometry,
  summon prompt builder, `CO_READER_SYSTEM_PROMPT`, `toolOnly` stream filter, eight-locale `LABELS`, and formatters.
- `@miorin/resonance/node`: `WorkbenchStore`, `MaterialBlobStore` & `createDirectoryBlobStore`,
  workspace backup helpers, quote-to-anchor resolvers, `readPdfAsset`, `PdfWorkerClient`,
  `ActivityTracker`, and framework-agnostic `createWorkbenchTools`.
- `@miorin/resonance/node/pdf-worker`: persistent PDF worker thread entry point.
- `@miorin/resonance/react`: `<ResonanceCanvas>`, multi-format readers, annotation cards, edges, overlays,
  styles, and pluggable `ResonancePrimitives` (with zero-host defaults).

## Development

```sh
pnpm install --frozen-lockfile
npm run check
npm pack --dry-run --json
```
