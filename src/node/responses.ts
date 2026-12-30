import { randomUUID } from 'node:crypto'
import { buildSummonPrompt, CO_READER_SYSTEM_PROMPT } from '../core/context.js'
import type { RunResult } from '../core/contract.js'
import { WorkbenchError } from '../core/errors.js'
import type { WorkbenchImage, WorkbenchToolName } from './tools.js'
import type { Workbench, WorkbenchSession } from './workbench.js'

/** What a tool answers to the model. */
export interface ToolAnswer {
  readonly text: string
  /** Whether the model has made a mistake, which `text` explains so that it can put it right. */
  readonly isError: boolean
  /** What the model has asked to look at. */
  readonly images: readonly WorkbenchImage[]
}

/** A tool of the canvas, bound to one response. */
export interface ResponseTool {
  readonly name: WorkbenchToolName
  readonly description: string
  /** The JSON Schema of the input. */
  readonly parameters: Record<string, unknown>
  /** Calls run one after another, in the order they are made. One rejects only if the response is over. */
  execute(input: unknown): Promise<ToolAnswer>
}

/** One request to a model: people have selected notes, and the model answers on the canvas. */
export interface ResponseRequest {
  readonly system: string
  readonly prompt: string
  readonly tools: readonly ResponseTool[]
  /** Aborts when the response is over: the model has called `finish_response`, or people have stopped it. */
  readonly signal: AbortSignal
  /** Shows people what the model is thinking. */
  think(text: string): void
}

/** How a host reaches a model. */
export interface Responder {
  /** Whether the model takes images. */
  readonly images: boolean
  /**
   * Sends the request to a model and answers the tools it calls, until it calls none or `signal` aborts.
   * Returns `'max-tokens'` if the model ran out of them. A rejection is shown to people as the error of the response.
   */
  respond(request: ResponseRequest): Promise<'max-tokens' | void>
}

/** The responses of a workbench whose host calls a model itself, one per session at a time. */
export class Responses {
  private readonly running = new Map<string, AbortController>()
  private readonly lifetime = new AbortController()

  constructor(private readonly workbench: Pick<Workbench, 'store' | 'activity' | 'tools'>) {}

  async start(
    session: WorkbenchSession, selection: readonly string[], responder: Responder, signal: AbortSignal,
  ): Promise<void> {
    const { activity, store } = this.workbench
    // What people have changed just before is in the prompt.
    await store.serial(session.cwd, signal, async () => {
      const prompt = buildSummonPrompt(await store.read(session.cwd, signal), selection)
      this.lifetime.signal.throwIfAborted()
      if (this.running.has(session.id)) throw new WorkbenchError('response-busy')
      const over = new AbortController()
      this.running.set(session.id, over)
      const id = randomUUID()
      activity.startRun(session.id, id)
      void this.respond(session, id, prompt, responder, over).then((result) => {
        over.abort()
        this.running.delete(session.id)
        activity.settleRun(session.id, result)
      })
    })
  }

  stop(sessionId: string): void {
    this.running.get(sessionId)?.abort()
  }

  close(): void {
    this.lifetime.abort()
    for (const over of this.running.values()) over.abort()
  }

  private async respond(
    session: WorkbenchSession, id: string, prompt: string, responder: Responder, over: AbortController,
  ): Promise<RunResult> {
    const { signal } = over
    const { activity, tools } = this.workbench
    let calledTool = false
    let finished = false
    let lastCall: Promise<unknown> = Promise.resolve()

    const call = async (tool: (typeof tools)[number], input: unknown): Promise<ToolAnswer> => {
      if (signal.aborted) throw new WorkbenchError('no-active-response')
      calledTool = true
      const images: WorkbenchImage[] = []
      try {
        const answer = await tool.execute(input, {
          ...session,
          sessionId: session.id,
          callId: randomUUID(),
          signal,
          supportsImages: () => responder.images,
          attachImage: (image) => { images.push(image) },
          concludeTurn: () => { finished = true },
        })
        return { text: JSON.stringify(answer), isError: false, images }
      } catch (error) {
        signal.throwIfAborted()
        return { text: error instanceof Error ? error.message : String(error), isError: true, images: [] }
      } finally {
        if (finished) over.abort()
      }
    }

    const request: ResponseRequest = {
      system: CO_READER_SYSTEM_PROMPT,
      prompt,
      signal,
      think(text) { if (!signal.aborted) activity.think(session.id, text) },
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parametersJsonSchema,
        execute(input) {
          const answer = lastCall.then(() => call(tool, input))
          lastCall = answer.catch(() => undefined)
          return answer
        },
      })),
    }
    try {
      const reason = await untilAborted(responder.respond(request), signal)
      return { kind: 'failed', id, code: reason ?? (calledTool ? 'unfinished' : 'no-tool-calls') }
    } catch (error) {
      if (finished) return { kind: 'completed', id }
      if (signal.aborted) return { kind: 'stopped', id }
      return { kind: 'failed', id, code: 'error', message: error instanceof Error ? error.message : String(error) }
    }
  }
}

/** Does not wait for work that goes on although it was told to stop. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    work.then(resolve, reject)
  })
}
