import { useEffect, useRef, useState } from 'react'

const CLOCK_MS = 30_000
// Background data refresh; the tab still refreshes at once when focused or opened.
export const TAB_REFRESH_MS = 120_000

/** Current time, refreshed when the browser tab is focused/opened plus a slow tick. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const bump = () => setNow(Date.now())
    const onVisibility = () => {
      if (document.visibilityState === 'visible') bump()
    }
    window.addEventListener('focus', bump)
    document.addEventListener('visibilitychange', onVisibility)
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') bump()
    }, CLOCK_MS)
    return () => {
      window.removeEventListener('focus', bump)
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearInterval(interval)
    }
  }, [])

  return now
}

/**
 * Re-fetch data whenever the tab is focused/opened, plus a background tick
 * (2 minutes by default).
 */
export function useTabRefresh(refresh: () => void, everyMs: number = TAB_REFRESH_MS): void {
  const refreshRef = useRef(refresh)
  useEffect(() => {
    refreshRef.current = refresh
  }, [refresh])

  useEffect(() => {
    const run = () => {
      if (document.visibilityState === 'visible') refreshRef.current()
    }
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', run)
    const interval = window.setInterval(run, everyMs)
    return () => {
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', run)
      window.clearInterval(interval)
    }
  }, [everyMs])
}
