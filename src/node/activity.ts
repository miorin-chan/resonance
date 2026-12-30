import {
  MAX_REASONING_CHARS,
  type ActivityFocus, type ActivityStep, type ActivityStepDetail, type InputFailure, type LiveActivity, type RunResult,
  type WatchEvent,
} from '../core/contract.js'
import type { WorkbenchErrorCode, WorkbenchErrorParams } from '../core/errors.js'

const MAX_STEPS = 32
const STREAM_NOTIFY_MS = 80

export type WatchSessionEvent = Extract<WatchEvent, { kind: 'session' | 'reasoning-delta' }>

interface SessionActivity extends LiveActivity {
  /** Changes with everything but the reasoning, which can be sent in pieces. */
  readonly version: number
  /** How much the model has thought in this response, also what no longer fits into `reasoning`. */
  readonly reasoningLength: number
}

const IDLE: SessionActivity = {
  run: { kind: 'idle' },
  reasoning: '',
  focus: null,
  steps: [],
  turnCreatedIds: [],
  turnUpdatedIds: [],
  version: 0,
  reasoningLength: 0,
}

const THINKING: ActivityFocus = { kind: 'thinking', annotationIds: [] }

function withId(ids: readonly string[], id: string | undefined): readonly string[] {
  return id === undefined || ids.includes(id) ? ids : [...ids, id]
}

/** What the model does in each session, and what a host could not save there. */
export class ActivityTracker {
  private readonly sessions = new Map<string, SessionActivity>()
  private readonly inputFailures = new Map<string, InputFailure>()
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private nextVersion = 1

  constructor(private readonly notify: (sessionId: string) => void) {}

  /** Reads a session for one watcher: everything at first and if asked for, and then what has changed since. */
  watcher(sessionId: string): (everything: boolean) => WatchSessionEvent | null {
    let seen: { readonly activity: SessionActivity; readonly inputError: InputFailure | undefined } | null = null
    return (everything) => {
      const activity = this.sessions.get(sessionId) ?? IDLE
      const inputError = this.inputFailures.get(sessionId)
      const before = seen
      seen = { activity, inputError }
      const { version, reasoningLength, ...shown } = activity
      const whole = { kind: 'session', activity: shown, ...(inputError === undefined ? {} : { inputError }) } as const
      if (everything || before === null || before.inputError !== inputError || before.activity.version !== version) return whole
      const unseen = reasoningLength - before.activity.reasoningLength
      if (unseen === 0) return null
      if (unseen > shown.reasoning.length || shown.run.kind !== 'running') return whole
      return { kind: 'reasoning-delta', runId: shown.run.id, delta: shown.reasoning.slice(-unseen) }
    }
  }

  /** For hosts with an input box of their own: what they could not save, until they say `null`. */
  setInputFailure(sessionId: string, failure: InputFailure | null): void {
    if (failure === null) {
      if (!this.inputFailures.delete(sessionId)) return
    } else {
      this.inputFailures.set(sessionId, failure)
    }
    this.notify(sessionId)
  }

  /** A response has started. `runId` is a UUID of its own. */
  startRun(sessionId: string, runId: string): void {
    this.change(sessionId, { ...IDLE, run: { kind: 'running', id: runId }, focus: THINKING })
  }

  /** Adds what the model has just thought. People see it as it comes in. */
  think(sessionId: string, text: string): void {
    const activity = this.sessions.get(sessionId)
    if (activity?.run.kind !== 'running') return
    this.sessions.set(sessionId, {
      ...activity,
      reasoning: (activity.reasoning + text).slice(-MAX_REASONING_CHARS),
      reasoningLength: activity.reasoningLength + text.length,
    })
    if (this.timers.has(sessionId)) return
    this.timers.set(sessionId, setTimeout(() => {
      this.timers.delete(sessionId)
      this.notify(sessionId)
    }, STREAM_NOTIFY_MS))
  }

  toolStart(sessionId: string, step: Omit<ActivityStep, 'status'>, focus: ActivityFocus): void {
    const activity = this.sessions.get(sessionId) ?? IDLE
    this.change(sessionId, {
      ...activity,
      steps: [...activity.steps.slice(-(MAX_STEPS - 1)), { ...step, status: 'running' }],
      focus,
    })
  }

  toolEnd(
    sessionId: string,
    callId: string,
    status: 'done' | 'error',
    update: {
      readonly detail?: ActivityStepDetail
      readonly materialId?: string
      readonly page?: number
      readonly annotationIds?: readonly string[]
      readonly error?: { readonly code?: WorkbenchErrorCode; readonly params?: WorkbenchErrorParams; readonly message?: string }
    },
    mutated: { readonly createdId?: string; readonly updatedId?: string } = {},
  ): void {
    const activity = this.sessions.get(sessionId)
    // The step of a call that ends only after the next response has started is gone.
    if (!activity?.steps.some((step) => step.callId === callId)) return
    const { error, annotationIds, ...shown } = update
    const linkedId = mutated.createdId ?? mutated.updatedId
    const steps = activity.steps.map((step): ActivityStep => {
      if (step.callId !== callId) return step
      const linked = annotationIds ?? (linkedId !== undefined && !step.annotationIds?.length ? [linkedId] : step.annotationIds)
      return {
        ...step,
        ...shown,
        status,
        ...(linked === undefined ? {} : { annotationIds: linked }),
        ...(error?.code === undefined ? {} : { errorCode: error.code }),
        ...(error?.params === undefined ? {} : { errorParams: error.params }),
        ...(error?.message === undefined ? {} : { errorMessage: error.message }),
      }
    })
    const waiting = activity.run.kind === 'running' && !steps.some((step) => step.status === 'running')
    this.change(sessionId, {
      ...activity,
      steps,
      focus: waiting ? THINKING : activity.focus,
      turnCreatedIds: withId(activity.turnCreatedIds, mutated.createdId),
      turnUpdatedIds: withId(activity.turnUpdatedIds, mutated.updatedId),
    })
  }

  /** Says how a response has ended. One that is no longer the current one of its session is left alone. */
  settleRun(sessionId: string, result: RunResult): void {
    const activity = this.sessions.get(sessionId)
    if (activity?.run.kind !== 'running' || activity.run.id !== result.id) return
    this.change(sessionId, {
      ...activity,
      run: result,
      focus: null,
      steps: activity.steps.map((step) => (
        step.status === 'running' ? { ...step, status: result.kind === 'completed' ? 'done' : 'error' } : step
      )),
    })
  }

  private change(sessionId: string, activity: Omit<SessionActivity, 'version'>): void {
    const timer = this.timers.get(sessionId)
    if (timer !== undefined) {
      clearTimeout(timer)
      this.timers.delete(sessionId)
    }
    this.sessions.set(sessionId, { ...activity, version: this.nextVersion++ })
    this.notify(sessionId)
  }
}
