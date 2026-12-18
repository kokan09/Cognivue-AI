import API from './api'
import { backend_url } from '../config/config'
import { sendEvents } from './behaviorService'

const SESSION_STORAGE_KEY = 'cognivue_behavior_session_id'
const SESSION_START_FLAG_KEY = 'cognivue_behavior_session_started'
const FLUSH_INTERVAL_MS = 10 * 1000
const FLUSH_QUEUE_THRESHOLD = 20
const MAX_BATCH_SIZE = 100

let enabled = false
let queue = []
let flushTimer = null
let listenersAttached = false
let sessionId = null
let sessionStartEmitted = false
let sessionEndEmitted = false

function getBaseURL() {
  try {
    return (API.defaults.baseURL || backend_url || '').replace(/\/$/, '')
  } catch {
    return ''
  }
}

function resolveUserAuthenticated(user) {
  try {
    if (!user || Array.isArray(user)) return false
    const inner = user.user && typeof user.user === 'object' ? user.user : user
    return Boolean(inner && (inner._id || inner.id || inner.email))
  } catch {
    return false
  }
}

function getOrCreateSessionId() {
  if (sessionId) return sessionId
  try {
    const existing = window.sessionStorage.getItem(SESSION_STORAGE_KEY)
    if (existing) {
      sessionId = existing
      return sessionId
    }
  } catch {
    // sessionStorage unavailable
  }

  try {
    sessionId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  } catch {
    sessionId = `sess-${Date.now()}`
  }

  try {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, sessionId)
  } catch {
    // sessionStorage unavailable
  }

  return sessionId
}

function hasEmittedSessionStart() {
  if (sessionStartEmitted) return true
  try {
    return window.sessionStorage.getItem(SESSION_START_FLAG_KEY) === getOrCreateSessionId()
  } catch {
    return sessionStartEmitted
  }
}

function markSessionStartEmitted() {
  sessionStartEmitted = true
  try {
    window.sessionStorage.setItem(SESSION_START_FLAG_KEY, getOrCreateSessionId())
  } catch {
    // Ignore storage errors
  }
}

function sendWithBeaconOrFetch(batch) {
  try {
    const baseURL = getBaseURL()
    if (!baseURL || batch.length === 0) return

    const url = `${baseURL}/behavior/events`
    const body = JSON.stringify({ events: batch })

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([body], { type: 'application/json' })
        const sent = navigator.sendBeacon(url, blob)
        if (sent) return
      } catch {
        // Fall through to fetch keepalive
      }
    }

    if (typeof fetch === 'function') {
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
        credentials: 'include',
      }).catch(() => {
        // Fail-safe: swallow network errors
      })
    }
  } catch {
    // Never throw
  }
}

function flush({ useBeacon = false } = {}) {
  try {
    if (queue.length === 0) return

    const batch = queue.splice(0, MAX_BATCH_SIZE)

    if (useBeacon) {
      sendWithBeaconOrFetch(batch)
      if (queue.length > 0) {
        flush({ useBeacon: true })
      }
      return
    }

    sendEvents(batch).catch(() => {
      // Fail-safe: swallow errors
    })
  } catch {
    // Never throw
  }
}

function handleVisibilityChange() {
  try {
    if (document.visibilityState === 'hidden') {
      flush({ useBeacon: true })
    }
  } catch {
    // Never throw
  }
}

function handlePageHide() {
  try {
    if (!enabled) return
    if (!sessionEndEmitted) {
      sessionEndEmitted = true
      queue.push({
        type: 'session_end',
        sessionId: getOrCreateSessionId(),
        clientTs: new Date().toISOString(),
      })
    }
    flush({ useBeacon: true })
  } catch {
    // Never throw
  }
}

function startLifecycle() {
  try {
    if (!flushTimer) {
      flushTimer = window.setInterval(() => {
        flush({ useBeacon: false })
      }, FLUSH_INTERVAL_MS)
    }

    if (!listenersAttached && typeof window !== 'undefined' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
      window.addEventListener('pagehide', handlePageHide)
      listenersAttached = true
    }
  } catch {
    // Never throw
  }
}

function stopLifecycle() {
  try {
    if (flushTimer) {
      window.clearInterval(flushTimer)
      flushTimer = null
    }

    if (listenersAttached && typeof window !== 'undefined' && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', handlePageHide)
      listenersAttached = false
    }
  } catch {
    // Never throw
  }
}

function setUser(user) {
  try {
    const isAuthed = resolveUserAuthenticated(user)

    if (isAuthed) {
      const wasEnabled = enabled
      enabled = true
      sessionEndEmitted = false
      startLifecycle()

      if (!wasEnabled && !hasEmittedSessionStart()) {
        markSessionStartEmitted()
        track('session_start')
      }
    } else {
      enabled = false
      queue = []
      sessionStartEmitted = false
      stopLifecycle()
    }
  } catch {
    // Never throw
  }
}

function track(type, payload = {}) {
  try {
    if (!enabled || !type) return

    const event = {
      ...payload,
      type,
      sessionId: getOrCreateSessionId(),
      clientTs: new Date().toISOString(),
    }

    // Never allow client payloads to set userId
    delete event.userId

    queue.push(event)

    if (queue.length >= FLUSH_QUEUE_THRESHOLD) {
      flush({ useBeacon: false })
    }
  } catch {
    // Never throw
  }
}

const behaviorTracker = {
  setUser,
  track,
  flush,
  getSessionId: getOrCreateSessionId,
}

export default behaviorTracker
