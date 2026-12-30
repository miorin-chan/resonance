import { useMemo, useRef, useState } from 'react'

interface Choice<T> {
  readonly value: T
  /** What the server may show until it knows the value: what was there before, and earlier choices that are on their way too. */
  readonly before: readonly T[]
}

/** Places or sizes that people have given to things. They see them at once, and the server shows them a little later. */
export interface PendingChoices<T> {
  readonly choices: ReadonlyMap<string, Choice<T>>
  readonly has: (key: string) => boolean
  readonly choose: (key: string, value: T) => void
  /** Goes back to what the server shows, after it has refused a choice. */
  readonly drop: (key: string) => void
  /**
   * Looks at what the server shows now. A choice ends when it is there, and also when anything else is that was not there before:
   * the server only sends the latest state, so what somebody has changed since then may be all that ever arrives.
   */
  readonly settle: () => void
}

export function usePendingChoices<T>(shownAt: (key: string) => T | undefined, same: (a: T, b: T) => boolean): PendingChoices<T> {
  const [choices, setChoices] = useState<ReadonlyMap<string, Choice<T>>>(() => new Map())
  const latest = useRef(choices)
  const inputs = useRef({ shownAt, same })
  inputs.current = { shownAt, same }
  const actions = useMemo(() => {
    const change = (next: ReadonlyMap<string, Choice<T>>) => {
      if (next.size === 0 && latest.current.size === 0) return
      latest.current = next
      setChoices(next)
    }
    return {
      has: (key: string) => latest.current.has(key),
      choose(key: string, value: T) {
        const earlier = latest.current.get(key)
        const shown = inputs.current.shownAt(key)
        const before = [...(earlier ? [...earlier.before, earlier.value] : []), ...(shown === undefined ? [] : [shown])]
        change(new Map(latest.current).set(key, { value, before }))
      },
      drop: (key: string) => change(new Map([...latest.current].filter(([other]) => other !== key))),
      settle() {
        const { shownAt: at, same: equal } = inputs.current
        const waiting = [...latest.current].filter(([key, { value, before }]) => {
          const shown = at(key)
          return shown !== undefined && !equal(value, shown) && before.some((earlier) => equal(earlier, shown))
        })
        if (waiting.length < latest.current.size) change(new Map(waiting))
      },
    }
  }, [])
  return { choices, ...actions }
}
