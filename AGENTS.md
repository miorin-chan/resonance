# Agent Guidelines

Package-specific rules for `@miorin/resonance`, supplementing the enclosing workspace `AGENTS.md`,
`AGENTS.local.md`, and `packages/AGENTS.md`.

## Scope

- `@miorin/resonance` is a framework for reading and annotating together with a model:
  a spatial canvas (`./react`), the engine behind it (`./node`), and what both share (`./core`).
  Any React page with a Node.js server can host it.
- Hosts live elsewhere. Everything about DeepSeek Harness belongs in `@miorin/dsh-resonance`.
- Add an extension point only when a host in this workspace uses it.
  `examples/standalone` is one of them, and it reaches the package through its public entry points alone.
- The rules of the canvas, the division of work with hosts, and the invariants live in [DESIGN.md](DESIGN.md).

## Project documentation

- `README.md` gets authors of hosts started, and [docs/hosting.md](docs/hosting.md) covers what a host has
  to settle before other people use it.
  Both are in English, with a Chinese version beside them (`*.zh.md`).
- [DESIGN.md](DESIGN.md) is the product and architecture design entry point in Chinese.
- `CHANGELOG.md` records changes for each release.

## Implementation

- Keep `@deepseek-ai/*` packages and the names of any host out of `package.json`, `src/`, `examples/`, and `dist/`.
- Keep exported signatures free of Node ambient types (`Buffer`, `NodeJS.*`) so `.d.ts` files
  in `dist/` remain clean for isomorphic and browser consumers.
- Never bundle `pdfjs-dist` runtime code into browser entry points; keep PDF.js assets served lazily
  via `readPdfAsset` and `WorkbenchApi.readPdfAsset`.
- Style rules read only private `--rc-*` variables, which the root of the canvas takes from the public `--resonance-*`.
  Give each new public name a default in `THEME_DEFAULTS`.
- Report what people can act on as a `WorkbenchError` with a code, and give every code a sentence in all eight locales.
- Keep all eight locales (`en`, `zh`, `ja`, `de`, `es`, `fr`, `pt`, `ru`) synchronized with matching keys
  and `{placeholder}` variables.

## Verification

- Run `pnpm run check` (`build`, `typecheck`, `test:unit`, and `scripts/build.mts --check`)
  before reporting changes complete.
- After changes to the canvas, look at the example in an empty folder (`node examples/standalone/server.mts <folder>`)
  in light and dark, and at 390 px width.
- Let every test end by itself and stay small even if the limit that it checks is broken.
  A source that crosses a limit yields a fixed number of chunks just above it, and never an endless stream.
