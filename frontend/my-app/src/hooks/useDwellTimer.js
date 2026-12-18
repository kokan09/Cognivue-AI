import { useCallback, useEffect, useRef } from 'react'

const IDLE_TIMEOUT_MS = 60 * 1000
const ACTIVITY_EVENTS = ['mousemove', 'keydown', 'scroll', 'click']

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

export default function useDwellTimer() {
  const isRunningRef = useRef(false)
  const isPausedRef = useRef(false)
  const segmentStartRef = useRef(0)
  const accumulatedMsRef = useRef(0)
  const idleTimerRef = useRef(null)
  const listenersAttachedRef = useRef(false)

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current)
      idleTimerRef.current = null
    }
  }, [])

  const pause = useCallback(() => {
    if (!isRunningRef.current || isPausedRef.current) return
    accumulatedMsRef.current += Math.max(0, nowMs() - segmentStartRef.current)
    isPausedRef.current = true
    clearIdleTimer()
  }, [clearIdleTimer])

  const scheduleIdlePause = useCallback(() => {
    clearIdleTimer()
    idleTimerRef.current = window.setTimeout(() => {
      pause()
    }, IDLE_TIMEOUT_MS)
  }, [clearIdleTimer, pause])

  const resume = useCallback(() => {
    if (!isRunningRef.current) return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    if (isPausedRef.current) {
      segmentStartRef.current = nowMs()
      isPausedRef.current = false
    }
    scheduleIdlePause()
  }, [scheduleIdlePause])

  const handleActivity = useCallback(() => {
    if (!isRunningRef.current) return
    if (isPausedRef.current) {
      resume()
    } else {
      scheduleIdlePause()
    }
  }, [resume, scheduleIdlePause])

  const handleVisibilityChange = useCallback(() => {
    if (!isRunningRef.current) return
    if (document.visibilityState === 'hidden') {
      pause()
    } else {
      resume()
    }
  }, [pause, resume])

  const attachListeners = useCallback(() => {
    if (listenersAttachedRef.current || typeof window === 'undefined' || typeof document === 'undefined') {
      return
    }
    for (const evt of ACTIVITY_EVENTS) {
      window.addEventListener(evt, handleActivity, { passive: true })
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    listenersAttachedRef.current = true
  }, [handleActivity, handleVisibilityChange])

  const detachListeners = useCallback(() => {
    if (!listenersAttachedRef.current || typeof window === 'undefined' || typeof document === 'undefined') {
      return
    }
    for (const evt of ACTIVITY_EVENTS) {
      window.removeEventListener(evt, handleActivity)
    }
    document.removeEventListener('visibilitychange', handleVisibilityChange)
    listenersAttachedRef.current = false
  }, [handleActivity, handleVisibilityChange])

  const start = useCallback(() => {
    accumulatedMsRef.current = 0
    isRunningRef.current = true
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
    isPausedRef.current = hidden
    segmentStartRef.current = nowMs()
    attachListeners()
    if (!hidden) {
      scheduleIdlePause()
    }
  }, [attachListeners, scheduleIdlePause])

  const stop = useCallback(() => {
    if (!isRunningRef.current) return 0
    let total = accumulatedMsRef.current
    if (!isPausedRef.current) {
      total += Math.max(0, nowMs() - segmentStartRef.current)
    }
    isRunningRef.current = false
    isPausedRef.current = false
    accumulatedMsRef.current = 0
    segmentStartRef.current = 0
    clearIdleTimer()
    detachListeners()
    return Math.round(total)
  }, [clearIdleTimer, detachListeners])

  useEffect(() => {
    return () => {
      isRunningRef.current = false
      clearIdleTimer()
      detachListeners()
    }
  }, [clearIdleTimer, detachListeners])

  return { start, stop }
}
