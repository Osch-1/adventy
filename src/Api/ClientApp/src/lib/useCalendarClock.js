import { useCallback, useEffect, useRef, useState } from 'react'

const clockTimeout = 8000

function readPageTime() {
  if (typeof document === 'undefined') return null
  const utc = Number(document.querySelector('meta[name="adventy-server-time"]')?.content)
  if (!Number.isSafeInteger(utc) || utc <= 0) return null

  const elapsed = performance.now()
  const responseStart = performance.getEntriesByType('navigation')[0]?.responseStart || elapsed
  return { utc:utc + elapsed - responseStart, elapsed }
}

export default function useCalendarClock() {
  const [initialAnchor] = useState(readPageTime)
  const anchor = useRef(initialAnchor)
  const activeRequest = useRef(null)
  const [now, setNow] = useState(initialAnchor?.utc ?? null)
  const [error, setError] = useState(false)
  const synchronize = useCallback(async () => {
    if (activeRequest.current) return

    const controller = new AbortController()
    activeRequest.current = controller
    const deadline = setTimeout(() => {
      if (activeRequest.current !== controller) return
      activeRequest.current = null
      controller.abort()
      setError(true)
    }, clockTimeout)

    try {
      const response = await fetch('/api/clock', { cache:'no-store', signal:controller.signal })
      if (!response.ok) throw new Error('Clock unavailable')
      const timestamp = await response.json()
      const utc = typeof timestamp === 'string'
        ? Date.parse(timestamp.replace(/(\.\d{3})\d+(?=[Z+-])/, '$1'))
        : NaN
      if (!Number.isFinite(utc)) throw new Error('Invalid server time')
      if (controller.signal.aborted) return
      anchor.current = { utc, elapsed:performance.now() }
      setNow(utc)
      setError(false)
    } catch {
      if (!controller.signal.aborted) setError(true)
    } finally {
      clearTimeout(deadline)
      if (activeRequest.current === controller) activeRequest.current = null
    }
  }, [])

  useEffect(() => {
    synchronize()
    // Monotonic elapsed time avoids trusting changes to the computer's clock.
    const tick = setInterval(() => {
      if (anchor.current) setNow(anchor.current.utc + performance.now() - anchor.current.elapsed)
    }, 1000)
    const sync = setInterval(synchronize, 60_000)
    const onVisible = () => { if (!document.hidden) synchronize() }
    window.addEventListener('focus', synchronize)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(tick)
      clearInterval(sync)
      activeRequest.current?.abort()
      activeRequest.current = null
      window.removeEventListener('focus', synchronize)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [synchronize])

  return { now, error, synchronize }
}
