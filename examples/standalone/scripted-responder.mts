import { setTimeout as sleep } from 'node:timers/promises'
import type { Responder } from '@miorin/resonance/node'

/**
 * Stands in for a model, so that the example runs without a key.
 * It uses the tools as a model would: it reads, marks a passage, answers with a note, and finishes.
 */
export const scriptedResponder: Responder = {
  images: false,
  async respond({ prompt, tools, signal, think }) {
    const call = async (name: string, input: unknown) => {
      const { text, isError } = await tools.find((tool) => tool.name === name)!.execute(input)
      if (isError) throw new Error(text)
      return JSON.parse(text)
    }
    const selected = [...prompt.matchAll(/^### (A\d+) /gm)].map((match) => match[1]!)
    for (const word of 'No model is connected, so I only show what one could do here.'.split(/(?<= )/)) {
      think(word)
      await sleep(40, undefined, { signal })
    }
    const { items }: { items: { code: string; format: string }[] } = await call('list_materials', {})
    const readable = items.find(({ format }) => ['pdf', 'markdown', 'text'].includes(format))
    const evidence: string[] = []
    if (readable) {
      const { text }: { text: string } = await call('read_material', { materialId: readable.code })
      const quote = text.match(/[^\n.]{24,160}\./)?.[0].trim()
      if (quote) {
        const kind = readable.format === 'pdf' ? { kind: 'pdf-text', page: 1 } : { kind: 'text' }
        const mark = await call('add_annotation', { text: '', replyTo: [], anchor: { ...kind, materialId: readable.code, quote } })
        evidence.push(mark.code)
      }
    }
    await call('add_annotation', {
      text: 'This note comes from a script. Connect a model, and it answers here, with **Markdown** and $\\LaTeX$.',
      replyTo: [...selected, ...evidence],
      anchor: null,
    })
    await call('finish_response', {})
  },
}
