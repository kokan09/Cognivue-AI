import { useCallback, useEffect, useRef, useState } from 'react'
import {
  MOUSE_CHECK_INTERVAL_MS,
  MOUSE_CHECK_GRACE_MS,
  MOUSE_MOVE_MIN_PX,
} from '../config/attentionConfig'
import behaviorTracker from '../service/behaviorTracker'

const POLL_INTERVAL_MS = 5000
const COUNTDOWN_TICK_MS = 1000

export default function useMouseAttention({
  isPlaying,
  onPause,
  onResume,
  meta,
  onActivity,
  onCheckFailed,
} = {}) {
  const [status, setStatus] = useState('ok')
  const [remainingSec, setRemainingSec] = useState(Math.ceil(MOUSE_CHECK_GRACE_MS / 1000))

  const statusRef = useRef('ok')
  const pausedByCheckRef = useRef(false)
  const lastActivityAtRef = useRef(0)
  const lastMousePosRef = useRef(null)
  const alertShownAtRef = useRef(0)
  const graceTimerRef = useRef(null)
  const countdownTimerRef = useRef(null)
  const countsRef = useRef({ shown: 0, passed: 0, failed: 0 })

  const metaRef = useRef(meta)
  const onPauseRef = useRef(onPause)
  const onResumeRef = useRef(onResume)
  const onActivityRef = useRef(onActivity)
  const onCheckFailedRef = useRef(onCheckFailed)

  const clearAlertTimers = useCallback(() => {
    if (graceTimerRef.current !== null) {
      window.clearTimeout(graceTimerRef.current)
      graceTimerRef.current = null
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current)
      countdownTimerRef.current = null
    }
  }, [])

  const updateStatus = useCallback((nextStatus) => {
    statusRef.current = nextStatus
    setStatus(nextStatus)
  }, [])

  useEffect(() => {
    metaRef.current = meta
  }, [meta])

  useEffect(() => {
    onPauseRef.current = onPause
    onResumeRef.current = onResume
    onActivityRef.current = onActivity
    onCheckFailedRef.current = onCheckFailed
  }, [onPause, onResume, onActivity, onCheckFailed])

  const resetCounts = useCallback(() => {
    countsRef.current = { shown: 0, passed: 0, failed: 0 }
  }, [])

  const getCounts = useCallback(() => ({ ...countsRef.current }), [])

  const confirm = useCallback(() => {
    try {
      const current = statusRef.current
      lastActivityAtRef.current = Date.now()
      onActivityRef.current?.()

      if (current === 'alert') {
        const responseMs = Math.max(0, Date.now() - alertShownAtRef.current)
        clearAlertTimers()
        countsRef.current.passed += 1
        updateStatus('ok')
        setRemainingSec(Math.ceil(MOUSE_CHECK_GRACE_MS / 1000))
        const m = metaRef.current || {}
        behaviorTracker.track('mouse_check_passed', {
          topic: m.topic,
          nodeId: m.nodeId,
          nodeTitle: m.nodeTitle,
          moduleType: 'video',
          value: { videoId: m.videoId, responseMs },
        })
      } else if (current === 'paused') {
        pausedByCheckRef.current = false
        clearAlertTimers()
        updateStatus('ok')
        setRemainingSec(Math.ceil(MOUSE_CHECK_GRACE_MS / 1000))
        onResumeRef.current?.()
      }
    } catch {
      // Fail-safe: never throw
    }
  }, [clearAlertTimers, updateStatus])

  const triggerAlert = useCallback(() => {
    try {
      if (statusRef.current !== 'ok') return
      const now = Date.now()
      alertShownAtRef.current = now
      countsRef.current.shown += 1
      updateStatus('alert')
      setRemainingSec(Math.ceil(MOUSE_CHECK_GRACE_MS / 1000))

      const m = metaRef.current || {}
      behaviorTracker.track('mouse_check_shown', {
        topic: m.topic,
        nodeId: m.nodeId,
        nodeTitle: m.nodeTitle,
        moduleType: 'video',
        value: { videoId: m.videoId },
      })

      countdownTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - alertShownAtRef.current
        const leftMs = Math.max(0, MOUSE_CHECK_GRACE_MS - elapsed)
        setRemainingSec(Math.ceil(leftMs / 1000))
      }, COUNTDOWN_TICK_MS)

      graceTimerRef.current = window.setTimeout(() => {
        clearAlertTimers()
        pausedByCheckRef.current = true
        countsRef.current.failed += 1
        updateStatus('paused')
        setRemainingSec(0)
        onCheckFailedRef.current?.()
        onPauseRef.current?.()
        const metaNow = metaRef.current || {}
        behaviorTracker.track('mouse_check_failed', {
          topic: metaNow.topic,
          nodeId: metaNow.nodeId,
          nodeTitle: metaNow.nodeTitle,
          moduleType: 'video',
          value: { videoId: metaNow.videoId },
        })
      }, MOUSE_CHECK_GRACE_MS)
    } catch {
      // Fail-safe: never throw
    }
  }, [clearAlertTimers, updateStatus])

  // Reset state whenever video changes
  const videoKey = meta?.videoId || ''
  useEffect(() => {
    clearAlertTimers()
    pausedByCheckRef.current = false
    lastActivityAtRef.current = Date.now()
    lastMousePosRef.current = null
    resetCounts()
    if (statusRef.current !== 'ok') {
      updateStatus('ok')
    }
  }, [videoKey, clearAlertTimers, resetCounts, updateStatus])

  // Core polling + activity listeners while playing & tab visible
  useEffect(() => {
    if (!isPlaying) {
      if (!pausedByCheckRef.current) {
        clearAlertTimers()
        if (statusRef.current === 'alert') {
          updateStatus('ok')
        }
        lastActivityAtRef.current = Date.now()
      }
      return undefined
    }

    pausedByCheckRef.current = false
    lastActivityAtRef.current = Date.now()

    const registerActivity = () => {
      try {
        if (statusRef.current === 'alert') {
          confirm()
          return
        }
        if (statusRef.current === 'ok') {
          lastActivityAtRef.current = Date.now()
          onActivityRef.current?.()
        }
      } catch {
        // Never throw
      }
    }

    const handleMouseMove = (e) => {
      try {
        const x = e.clientX
        const y = e.clientY
        const prev = lastMousePosRef.current
        if (!prev) {
          lastMousePosRef.current = { x, y }
          return
        }
        const dist = Math.hypot(x - prev.x, y - prev.y)
        if (dist > MOUSE_MOVE_MIN_PX) {
          lastMousePosRef.current = { x, y }
          registerActivity()
        }
      } catch {
        // Never throw
      }
    }

    const handleDiscreteActivity = () => {
      registerActivity()
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        lastActivityAtRef.current = Date.now()
      } else {
        clearAlertTimers()
        if (statusRef.current === 'alert') {
          updateStatus('ok')
        }
      }
    }

    document.addEventListener('mousemove', handleMouseMove, { passive: true })
    document.addEventListener('mousedown', handleDiscreteActivity, { passive: true })
    document.addEventListener('keydown', handleDiscreteActivity, { passive: true })
    document.addEventListener('wheel', handleDiscreteActivity, { passive: true })
    document.addEventListener('scroll', handleDiscreteActivity, { passive: true })
    document.addEventListener('touchstart', handleDiscreteActivity, { passive: true })
    document.addEventListener('visibilitychange', handleVisibilityChange)

    const pollTimer = window.setInterval(() => {
      try {
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
        if (statusRef.current !== 'ok') return
        if (Date.now() - lastActivityAtRef.current >= MOUSE_CHECK_INTERVAL_MS) {
          triggerAlert()
        }
      } catch {
        // Never throw
      }
    }, POLL_INTERVAL_MS)

    return () => {
      window.clearInterval(pollTimer)
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mousedown', handleDiscreteActivity)
      document.removeEventListener('keydown', handleDiscreteActivity)
      document.removeEventListener('wheel', handleDiscreteActivity)
      document.removeEventListener('scroll', handleDiscreteActivity)
      document.removeEventListener('touchstart', handleDiscreteActivity)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [isPlaying, confirm, triggerAlert, clearAlertTimers, updateStatus])

  useEffect(() => {
    return () => {
      clearAlertTimers()
    }
  }, [clearAlertTimers])

  return { status, confirm, remainingSec, getCounts }
}
