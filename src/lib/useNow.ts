import { useEffect, useState } from 'react'

const DEFAULT_INTERVAL_MS = 30_000

// A module-level snapshot keeps the first render free of clock reads.
let latestNow = Date.now()

/** Returns a periodically refreshed timestamp for live due counts and timers. */
export function useNow(intervalMs: number = DEFAULT_INTERVAL_MS): number {
  const [now, setNow] = useState<number>(latestNow)

  useEffect(() => {
    const refresh = (): void => {
      latestNow = Date.now()
      setNow(latestNow)
    }
    // Deferred so the effect body never triggers a synchronous state update.
    const immediateId = window.setTimeout(refresh, 0)
    const intervalId = window.setInterval(refresh, intervalMs)

    return () => {
      window.clearTimeout(immediateId)
      window.clearInterval(intervalId)
    }
  }, [intervalMs])

  return now
}
