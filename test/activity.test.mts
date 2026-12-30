import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { MAX_REASONING_CHARS, type ActivityFocus } from '../dist/core/contract.js'
import { ActivityTracker } from '../dist/node/activity.js'

const NOTE = '11111111-1111-4111-8111-111111111111'
const thinking: ActivityFocus = { kind: 'thinking', annotationIds: [] }
const reading: ActivityFocus = { kind: 'reading-material', materialCode: 'M1', annotationIds: [] }
const detail = { kind: 'list-materials' } as const

/** A response that is under way, and a page that has seen its beginning. */
function open(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let told = 0
  const tracker = new ActivityTracker(() => { told++ })
  tracker.startRun('one', 'run')
  const page = tracker.watcher('one')
  assert.equal(page(false)?.kind, 'session')
  told = 0
  return {
    page, tracker,
    /** How often pages were told to look again since the last time, now or after a moment. */
    told(milliseconds = 0) {
      t.mock.timers.tick(milliseconds)
      const times = told
      told = 0
      return times
    },
    now() {
      const event = tracker.watcher('one')(true)
      assert.equal(event?.kind, 'session')
      return event.activity
    },
  }
}

test('thoughts reach a page in pieces, and a page that has missed too many gets the rest at once', (t) => {
  const { now, page, told, tracker } = open(t)
  assert.equal(page(false), null)
  tracker.think('one', 'Reading ')
  tracker.think('one', 'M1.')
  assert.deepEqual([told(), told(1000)], [0, 1])
  assert.deepEqual(page(false), { kind: 'reasoning-delta', runId: 'run', delta: 'Reading M1.' })
  assert.equal(page(false), null)

  // The end of a long thought is kept. As long as the page has the rest, the piece is enough.
  tracker.think('one', 'a'.repeat(MAX_REASONING_CHARS))
  assert.deepEqual(page(false), { kind: 'reasoning-delta', runId: 'run', delta: 'a'.repeat(MAX_REASONING_CHARS) })
  tracker.think('one', `${'b'.repeat(MAX_REASONING_CHARS)}c`)
  const event = page(false)
  assert.deepEqual([event?.kind, now().reasoning], ['session', `${'b'.repeat(MAX_REASONING_CHARS - 1)}c`])

  // A step says more than the thoughts before it, so pages are told once.
  told(1000)
  tracker.think('one', 'd')
  tracker.toolStart('one', { callId: 'call', tool: 'list_materials', detail }, thinking)
  assert.deepEqual([told(), told(1000), page(false)?.kind], [1, 0, 'session'])
})

test('steps show what the model works on, until all of them have ended', (t) => {
  const { now, page, tracker } = open(t)
  tracker.toolStart('one', { callId: 'read', tool: 'read_material', detail, materialId: 'M1' }, reading)
  tracker.toolStart('one', { callId: 'add', tool: 'add_annotation', detail }, reading)
  tracker.think('one', 'Meanwhile.')
  tracker.toolEnd('one', 'read', 'error', { error: { code: 'material-not-found', message: 'Not here.' } })
  assert.deepEqual(now().focus, reading)
  tracker.toolEnd('one', 'add', 'done', {}, { createdId: NOTE })
  assert.deepEqual(now(), {
    run: { kind: 'running', id: 'run' },
    reasoning: 'Meanwhile.',
    focus: thinking,
    steps: [
      { callId: 'read', tool: 'read_material', detail, materialId: 'M1', status: 'error', errorCode: 'material-not-found', errorMessage: 'Not here.' },
      { callId: 'add', tool: 'add_annotation', detail, status: 'done', annotationIds: [NOTE] },
    ],
    turnCreatedIds: [NOTE],
    turnUpdatedIds: [],
  })
  // A step that already names its notes keeps them.
  tracker.toolStart('one', { callId: 'edit', tool: 'edit_annotation', detail, annotationIds: ['A1'] }, reading)
  tracker.toolEnd('one', 'edit', 'done', {}, { updatedId: NOTE })
  tracker.toolStart('one', { callId: 'again', tool: 'edit_annotation', detail }, reading)
  tracker.toolEnd('one', 'again', 'done', {}, { updatedId: NOTE })
  assert.deepEqual([now().steps[2]!.annotationIds, now().turnUpdatedIds], [['A1'], [NOTE]])

  for (let i = 0; i < 40; i++) tracker.toolStart('one', { callId: `${i}`, tool: 'list_materials', detail }, thinking)
  assert.deepEqual([now().steps.length, now().steps.at(-1)!.callId], [32, '39'])
  page(false)
  tracker.toolEnd('one', '0', 'done', {}, { createdId: 'late' })
  assert.deepEqual([page(false), now().turnCreatedIds], [null, [NOTE]])
})

test('only the end of the current response counts, and nothing after it', (t) => {
  const { now, page, told, tracker } = open(t)
  tracker.toolStart('one', { callId: 'read', tool: 'read_material', detail }, reading)
  tracker.settleRun('one', { kind: 'completed', id: 'an earlier one' })
  assert.equal(now().run.kind, 'running')
  tracker.settleRun('one', { kind: 'stopped', id: 'run' })
  assert.deepEqual([now().run, now().focus, now().steps[0]!.status], [{ kind: 'stopped', id: 'run' }, null, 'error'])

  page(false)
  told()
  tracker.think('one', 'Too late.')
  tracker.settleRun('one', { kind: 'completed', id: 'run' })
  tracker.setInputFailure('one', null)
  assert.deepEqual([told(1000), page(false), now().run.kind], [0, null, 'stopped'])
  // A step that ends late is still a step of this response, but the model is not thinking any more.
  tracker.toolEnd('one', 'read', 'done', {})
  assert.deepEqual([now().steps[0]!.status, now().focus], ['done', null])

  tracker.startRun('one', 'next')
  tracker.toolStart('one', { callId: 'list', tool: 'list_materials', detail }, thinking)
  tracker.settleRun('one', { kind: 'completed', id: 'next' })
  assert.deepEqual(now().steps.map(({ status }) => status), ['done'])
})
