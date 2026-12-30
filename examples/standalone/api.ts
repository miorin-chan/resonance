import type { WatchEvent, WorkbenchApi } from '@miorin/resonance/core'

/** The page's end of `handler.mts`. */
export function httpApi(base: string): WorkbenchApi {
  async function call(path: string, init?: RequestInit): Promise<Response> {
    const response = await fetch(`${base}/${path}`, init)
    if (response.ok) return response
    // With the `code` and `params` of what the server refuses, the canvas can say why.
    throw Object.assign(new Error(`The server answered with ${response.status}.`), await response.json().catch(() => undefined))
  }
  const post = async (path: string, body?: unknown): Promise<void> => {
    await call(path, { method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body) })
  }
  const read = async (path: string, signal: AbortSignal) => new Uint8Array(await (await call(path, { signal })).arrayBuffer())

  return {
    input: {
      kind: 'canvas',
      submit({ id, text, files }) {
        const form = new FormData()
        form.set('id', id)
        form.set('text', text)
        for (const file of files) form.append('file', file)
        return post('submit', form)
      },
    },
    async *watch(signal) {
      const { body } = await call('watch', { signal })
      const reader = body!.pipeThrough(new TextDecoderStream()).getReader()
      let rest = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) return
        const parts = (rest + value).split('\n')
        rest = parts.pop()!
        for (const part of parts) yield JSON.parse(part) as WatchEvent
      }
    },
    mutate: (operation) => post('mutate', operation),
    readMaterial: (materialId, signal) => read(`material/${materialId}`, signal),
    readPdfAsset: (kind, name, signal) => read(`pdf-asset/${kind}/${name}`, signal),
    replaceMaterial(materialId, file) {
      const form = new FormData()
      form.set('file', file)
      return post(`replace-material/${materialId}`, form)
    },
    summon: (selection) => post('summon', selection),
    stop: () => post('stop'),
  }
}
