import { useEffect, useState } from 'react'

export function useMinimumLoadingTime(durationMs: number) {
  const [isElapsed, setIsElapsed] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setIsElapsed(true), durationMs)

    return () => window.clearTimeout(timer)
  }, [durationMs])

  return isElapsed
}
