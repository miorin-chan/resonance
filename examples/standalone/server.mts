/**
 * Resonance without a harness: a server for one person, on this machine, and a page.
 *
 *   node examples/standalone/server.mts [folder]
 */

import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Workbench } from '@miorin/resonance/node'
import { createHandler } from './handler.mts'
import { answer } from './node-http.mts'
import { scriptedResponder } from './scripted-responder.mts'

const folder = resolve(process.argv[2] ?? '.')
const port = Number(process.env['PORT'] ?? 4860)

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('page.tsx', import.meta.url))],
  bundle: true, write: false, outdir: '/', format: 'esm', jsx: 'automatic', minify: true,
  // One React for the page, also while `@miorin/spatial-canvas` is linked to a checkout that has its own.
  alias: { react: fileURLToPath(new URL('../../node_modules/react', import.meta.url)) },
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff2': 'dataurl', '.woff': 'empty', '.ttf': 'empty' },
})
const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Resonance</title>
<link rel="stylesheet" href="/page.css">
<style>
  :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
  body { margin: 0; }
  #root { height: 100dvh; }
</style>
<div id="root"></div>
<script type="module" src="/page.js"></script>
</html>`
const page = new Map<string, { readonly type: string; readonly body: string | Uint8Array }>([
  ['/', { type: 'text/html', body: html }],
  ...outputFiles.map(({ path, contents }) => [
    path, { type: path.endsWith('.css') ? 'text/css' : 'text/javascript', body: contents },
  ] as const),
])

const workbench = new Workbench()
const handle = createHandler(workbench, scriptedResponder, { id: 'reader', cwd: folder })

const server = createServer(async (incoming, outgoing) => {
  // Other pages that this browser has open must not reach the files here.
  const { host, origin } = incoming.headers
  if (host !== `localhost:${port}` || (origin !== undefined && origin !== `http://${host}`)) {
    outgoing.writeHead(403).end()
    return
  }
  const file = page.get(incoming.url ?? '/')
  if (file) {
    outgoing.writeHead(200, { 'content-type': file.type }).end(file.body)
    return
  }
  await answer(handle, incoming, outgoing)
})
server.listen(port, 'localhost', () => {
  console.log(`Resonance is open at http://localhost:${port} for ${folder}`)
})

process.once('SIGINT', async () => {
  server.closeAllConnections()
  server.close()
  await workbench.close()
})
