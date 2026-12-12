import { WorkbenchError } from './errors.js'

export interface ToolOnlyFinishReason {
  readonly kind: string
}

export interface ToolOnlyReplayState {
  readonly blocks?: readonly unknown[]
  readonly [key: string]: unknown
}

export type ToolOnlyStreamChunk =
  | { readonly type: 'text-delta'; readonly index: number; readonly [key: string]: unknown }
  | { readonly type: 'block-start'; readonly index: number; readonly blockType: string; readonly [key: string]: unknown }
  | { readonly type: 'block-end'; readonly index: number; readonly block: { readonly type: string }; readonly [key: string]: unknown }
  | {
      readonly type: 'finish'
      readonly reason: ToolOnlyFinishReason
      readonly replayState?: ToolOnlyReplayState
      readonly [key: string]: unknown
    }
  | { readonly type: string; readonly index?: number; readonly [key: string]: unknown }

function success(reason: ToolOnlyFinishReason): boolean {
  return reason.kind === 'stop' || reason.kind === 'tool-calls'
}

/** Keep tools and reasoning while preserving the adapter's block-aligned replay data. */
export async function* toolOnly<Chunk extends ToolOnlyStreamChunk>(
  source: AsyncIterable<Chunk>,
): AsyncIterable<Chunk> {
  const positions = new Map<number, boolean>()
  let toolEnded = false
  for await (const chunk of source) {
    if ('index' in chunk && typeof chunk.index === 'number') {
      const text = chunk.type === 'text-delta'
        || (chunk.type === 'block-start' && 'blockType' in chunk && chunk.blockType === 'text')
        || (
          chunk.type === 'block-end'
          && 'block' in chunk
          && typeof chunk.block === 'object'
          && chunk.block !== null
          && 'type' in chunk.block
          && chunk.block.type === 'text'
        )
      positions.set(chunk.index, text || positions.get(chunk.index) === true)
      if (positions.get(chunk.index)) continue
      if (
        chunk.type === 'block-end'
        && 'block' in chunk
        && typeof chunk.block === 'object'
        && chunk.block !== null
        && 'type' in chunk.block
        && chunk.block.type === 'tool-call'
      ) {
        toolEnded = true
      }
      yield chunk
      continue
    }
    if (chunk.type === 'finish' && 'reason' in chunk && typeof chunk.reason === 'object' && chunk.reason !== null) {
      const finishChunk = chunk as Extract<ToolOnlyStreamChunk, { readonly type: 'finish' }>
      if (success(finishChunk.reason) && !toolEnded) {
        throw new WorkbenchError('no-tool-calls', 'The model returned no tool calls. Use annotation tools and finish_response.')
      }
      const replay = finishChunk.replayState
      if (replay?.blocks && [...positions.values()].some(Boolean)) {
        if (replay.blocks.length === positions.size) {
          const dropped = [...positions.values()]
          yield {
            ...finishChunk,
            replayState: { ...replay, blocks: replay.blocks.filter((_, index) => !dropped[index]) },
          } as unknown as Chunk
        } else {
          yield { type: 'finish', reason: finishChunk.reason } as unknown as Chunk
        }
        continue
      }
    }
    yield chunk
  }
}
