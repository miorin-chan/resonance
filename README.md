# @miorin/resonance

English | [中文](README.zh.md)

A canvas on which people and a language model read together.
People place PDFs, Markdown, text, and images on it, mark passages, and link their notes into a graph.
When they ask, a model answers there, with marks and notes of its own.

The package holds the canvas (React) and the engine behind it (Node.js).
Your program is the *host*: it decides who may open which folder,
carries the calls between page and server, and talks to the model.
[`examples/standalone`](examples/standalone) is a host in a page of its own,
and [Resonance mode](https://github.com/miorin-chan/dsh-resonance) is one inside DeepSeek Harness.

## Try it

The example needs Node.js 22.18+ or 24.11+, pnpm, and a clone of this repository:

```sh
git clone https://github.com/miorin-chan/resonance && cd resonance
pnpm install --frozen-lockfile
node examples/standalone/server.mts ~/papers
```

The canvas starts empty, so drop a paper on it.
Everything on it is kept in `~/papers/.resonance`, and the other files of the folder stay as they are.
A script answers in place of a model, so the example needs no key.

## Use it in your program

```sh
npm install @miorin/resonance react react-dom
```

**On the server**, one `Workbench` keeps the canvases of any number of folders.
It puts changes in order in memory, so never open a folder with a second one, in this process or another.
A *session* is one view of the canvas in a folder, with a model activity of its own.

```ts
import { Workbench } from '@miorin/resonance/node'

const workbench = new Workbench()
const session = { id: 'ada/papers', cwd: '/home/ada/papers' }
```

**In the page**, `ResonanceCanvas` shows it and fills its container, which needs a definite height.
It reaches the server through a `WorkbenchApi`, an object that you write for the transport you have.

```tsx
import { createTranslator } from '@miorin/resonance/core'
import { ResonanceCanvas } from '@miorin/resonance/react'

const t = createTranslator(navigator.language)

<div style={{ height: '100dvh' }}>
  <ResonanceCanvas api={api} t={t} />
</div>
```

**Between them**, each method of the `WorkbenchApi` has one counterpart.
The server chooses `cwd` for whoever is asking, and never takes it from the request.

| In the page | On the server |
| --- | --- |
| `watch(signal)` | `workbench.watch(session, signal)`, one stream of events for each open page |
| `input.submit({ id, text, files })` | `workbench.submit(cwd, { id, text, files }, signal)` |
| `mutate(operation)` | `workbench.mutate(cwd, mutation.parse(operation), signal)` |
| `readMaterial(id, signal)` | `workbench.readMaterial(cwd, id, signal)` |
| `replaceMaterial(id, file)` | `workbench.replaceMaterial(cwd, id, file, signal)` |
| `readPdfAsset(kind, name, signal)` | `readPdfAsset(kind, name, signal)`, which serves PDF.js when a page first needs it |
| `summon(selected)` | `workbench.summon(session, selection.parse(selected), responder, signal)` |
| `stop()` | `workbench.stop(session.id)` |

The example does this over HTTP in short files that you can copy: [`handler.mts`](examples/standalone/handler.mts)
for the server, [`node-http.mts`](examples/standalone/node-http.mts) if that is Node's own,
and [`api.ts`](examples/standalone/api.ts) for the page.

**For the model**, `summon` hands your `Responder` a system prompt, a prompt with the notes that people selected,
and eight tools to read the originals and to write on the canvas.
The responder runs the usual tool loop.
The model ends its answer with the tool `finish_response`; if it stops without that call,
people read that the response has failed.

```ts
import type { Responder } from '@miorin/resonance/node'

const responder: Responder = {
  images: true, // whether the model takes images
  async respond({ system, prompt, tools, signal, think }) {
    const messages = [userMessage(prompt)]
    while (!signal.aborted) {
      const reply = await callModel({ system, messages, tools, signal, onThinking: think })
      if (reply.reachedLimit) return 'max-tokens'
      if (reply.toolCalls.length === 0) return
      messages.push(reply.message)
      for (const { callId, name, input } of reply.toolCalls) {
        const tool = tools.find((candidate) => candidate.name === name)
        const answer = tool ? await tool.execute(input) : { text: 'No such tool.', isError: true, images: [] }
        messages.push(toolMessage(callId, answer))
      }
    }
  },
}
```

`callModel`, `userMessage`, and `toolMessage` stand for the client of your model.
Each tool carries a `name`, a `description`, and `parameters`, the JSON Schema of its input.

Before other people use your canvas, read [Hosting the canvas](docs/hosting.md).
It covers access, sessions, errors, storage, themes and components, an input box of your own, and deployment.

## Entry points

| Import | Runs in | Holds |
| --- | --- | --- |
| `@miorin/resonance/core` (also `@miorin/resonance`) | everywhere | types, schemas, errors, prompts, and texts in eight languages |
| `@miorin/resonance/node` | Node.js 22.18+ or 24.11+ | `Workbench`, storage of originals, tools for a model, assets of PDF.js |
| `@miorin/resonance/react` | the browser, with React 18.3+ or 19 | `ResonanceCanvas`, its theme, and its replaceable components |

[DESIGN.md](DESIGN.md) (in Chinese) records the rules of the canvas and of the engine.

## Development

```sh
pnpm install --frozen-lockfile
pnpm run check
```
