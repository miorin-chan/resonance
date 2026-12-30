# Hosting the canvas

English | [中文](hosting.zh.md)

The [README](../README.md) puts the canvas on a page.
This guide covers what your program, the host, has to settle before other people use it: who may do what,
what people read when something fails, where everything is kept, how the canvas looks, and how to deploy it.
[`examples/standalone`](../examples/standalone) is a small host that follows it.

## Access

The engine does what it is asked to do, in any folder that it is given.
Your server therefore decides about every request before it passes it on.

- **Folder.** Choose `cwd` on the server, and never take it from a request.
  Whoever may open a folder may change everything on its canvas.
  The canvas tells people from the model, but not one person from another: whatever a person writes is marked “You”.
- **Input.** Check what arrives with the schemas `mutation`, `selection`, and `id`
  from `@miorin/resonance/core`, and answer with a 400 when one of them refuses it.
  Leave the schemas out of your page, since they bring all of Zod with them.
- **Size.** A form is in memory as a whole before the engine can look at its files.
  Refuse a request before you read it if it is much larger than `MAX_FILES * BYTE_LIMIT`,
  both from `@miorin/resonance/core`.
- **Markdown.** Notes and documents may come from anyone.
  A component that you give the canvas to render them has to leave out HTML, and pictures from other servers too,
  because loading one tells that server who is reading.
- **File mentions.** With `new Workbench({ fileMentions: true })`, `@path` in a text
  that goes through `workbench.submit` puts that file of the server on the canvas.
  Turn it on only if everyone who can submit something may read whatever the server can.

## Sessions

A session is one view of the canvas in a folder.
It runs one response at a time.

- Give each person an `id` of their own for each folder, such as `ada/papers`.
  Under one `id`, two canvases show, refuse, and stop each other's responses.
- Keep the `id` when the page is reloaded.
  With another one, people can neither see nor stop a response that is still running.
- Pass the `id` to `ResonanceCanvas` as its `sessionId`.
  When people come back to the canvas, they then find the place that they last looked at, until the page is reloaded.
- Give `ResonanceCanvas` another `key` to show another canvas in the same place.
  Otherwise keep `api`, `t`, and `primitives` the same objects between renders.

## Errors and lost connections

- **Refusals of the engine** are `WorkbenchError`s.
  Send their `code` and `params` to the page and throw an error with both of them there:
  the canvas then explains it in the reader's language.
  `classifyWorkbenchError` tells such errors from all others, which belong in your log.
- **Refusals of your own**, for example after a sign-out, need a `code` as well, such as `workbench-unavailable`.
  When `watch` ends without a `code`, the canvas takes it for a lost connection and subscribes again by itself.
- **Failures of the model.** If `respond` rejects, people read the `message` of the error
  as it is, and nothing is logged.
  Log the error yourself, and throw what people may read.
- **Silent streams.** `watch` sends nothing while nothing changes.
  Let proxies keep such a connection open, or people see for a moment that it was lost each time one is cut.
- **Number of connections.** `watch` holds one for as long as a canvas is open.
  Over HTTP/1.1 a browser has only six for each server, so with six canvases open in tabs nothing else gets through.
  Serve them over HTTP/2, which a proxy in front of your server can do for you.

## Storage

The engine keeps each canvas in `.resonance`, inside the folder that the canvas belongs to:
the notes in `workbench.json`, and a copy of each original under `attachments`.
Files that already lie in the folder do not appear on the canvas by themselves.

- `new Workbench({ dirName })` uses another name than `.resonance`.
- `new Workbench({ blobs })` keeps the originals elsewhere.
  `createDirectoryBlobStore(path)` puts them into one folder for all canvases,
  and a `MaterialBlobStore` of your own puts them wherever you like.
  Give its reads a time limit, because changes to a canvas can wait for them.
  People can then back originals up beside the notes.
- `await workbench.close()` ends all streams and responses, and the thread that reads PDFs.

## Appearance

The canvas follows the `color-scheme` and the font family of your page.
Its text is 14 px high unless you change it.

- **Colors and shape**: set `--resonance-*` variables in your CSS, or in the `style` of the canvas.
  [`theme.ts`](../src/react/theme.ts) lists them with their defaults.
  Where a value refers to variables of your own theme, set it where those are visible, for example in `style`.
- **Components**: pass your own buttons, tooltips, and icons as `primitives`.
  Notes and Markdown documents appear as plain text until `primitives.MarkdownText` renders them;
  [`page.tsx`](../examples/standalone/page.tsx) does so with `react-markdown` and KaTeX.
- **Place**: the canvas works neither inside a shadow root nor in another window or frame than its script.
- **Browsers**: Chrome 123, Firefox 128, and Safari 17.5 are the oldest ones that show the canvas as intended.
  PDFs need a browser from February 2026 or later, because PDF.js does.

## An input box of your own

The canvas brings an input box.
To use the one that your program already has, give the `WorkbenchApi` the `input` `{ kind: 'host', retry }`,
and call `workbench.submit` with what people send.

If that fails, call `workbench.activity.setInputFailure(session.id, failure)`
with the `code` and `params` of the error, or with a `message`.
The canvas shows it, and calls `retry` when people press “Retry”; `null` takes it away again.

If your box covers the lower edge of the canvas, say how much in `--resonance-inset-bottom`.

## A model loop of your own

`summon` is for programs that only need to call a model.
If yours already runs agents, let one of them answer, and use the parts that `summon` is made of:

- `CO_READER_SYSTEM_PROMPT` and `buildSummonPrompt(record, selected)` from `@miorin/resonance/core`,
  where `record` comes from `workbench.store.read(cwd, signal)`;
- `workbench.tools`, whose `execute` takes a `WorkbenchToolCallContext`: the session,
  a signal, whether the model takes images, and what to do with an image or once the model has finished;
- `workbench.activity`, which people watch: `startRun` when the agent starts, `think` for its thoughts,
  and `settleRun` for how it ended.

## Deployment

- **Content Security Policy.** Allow `blob:` in `script-src`, `worker-src`, and `img-src`,
  because PDF.js and the originals reach the page through your `WorkbenchApi`.
- **Bundled servers.** Leave this package out of the bundle, in esbuild with `external: ['@miorin/resonance']`,
  and install it where the server runs: it opens PDF.js, a worker, and a native module from its own folder.
  To bundle it after all, write ES modules (`format: 'esm'`), and build `@miorin/resonance/node/pdf-worker`
  as an entry of its own into `pdf-worker.js` beside your bundle, or pass its place as `pdfWorkerUrl`.
  Leave the native module `@napi-rs/canvas` out of the bundle, and install it and `pdfjs-dist` where the server runs.
