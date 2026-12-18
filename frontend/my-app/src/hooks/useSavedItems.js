import { useCallback, useEffect, useState } from 'react'
import useAuthContext from '../Features/auth/hook/auth.hook'
import { getSaved, saveItem, unsaveItem } from '../service/behaviorService'
import behaviorTracker from '../service/behaviorTracker'

let cachedUserKey = null
let cachedKeys = new Set()
let inFlightPromise = null
const listeners = new Set()

function getUserKey(user) {
  if (!user || Array.isArray(user)) return null
  const inner = user.user && typeof user.user === 'object' ? user.user : user
  return inner?._id || inner?.id || inner?.email || null
}

function makeKey(topic, nodeId) {
  const normalizedTopic = String(topic || '').trim()
  const normalizedNodeId = nodeId ? String(nodeId).trim() : '__TOPIC__'
  return `${normalizedTopic}::${normalizedNodeId}`
}

function notify() {
  for (const listener of listeners) {
    listener()
  }
}

function resetCache() {
  cachedUserKey = null
  cachedKeys = new Set()
  inFlightPromise = null
  notify()
}

async function loadSavedOnce(userKey) {
  if (!userKey) return
  if (cachedUserKey === userKey && !inFlightPromise) return
  if (cachedUserKey === userKey && inFlightPromise) {
    await inFlightPromise
    return
  }

  cachedUserKey = userKey
  inFlightPromise = getSaved()
    .then((resp) => {
      if (cachedUserKey !== userKey) return
      const items = Array.isArray(resp?.items) ? resp.items : []
      cachedKeys = new Set(items.map((item) => makeKey(item.topic, item.nodeId)))
      notify()
    })
    .catch(() => {
      // Fail-safe: leave cache empty and allow later retry
      if (cachedUserKey === userKey) {
        cachedUserKey = null
      }
    })
    .finally(() => {
      inFlightPromise = null
    })

  await inFlightPromise
}

export default function useSavedItems() {
  const { user } = useAuthContext()
  const userKey = getUserKey(user)
  const isLoggedIn = Boolean(userKey)
  const [, setVersion] = useState(0)

  useEffect(() => {
    const onChange = () => setVersion((v) => v + 1)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])

  useEffect(() => {
    if (!userKey) {
      if (cachedUserKey !== null) resetCache()
      return
    }
    loadSavedOnce(userKey)
  }, [userKey])

  const isSaved = useCallback((topic, nodeId = null) => {
    if (!topic) return false
    return cachedKeys.has(makeKey(topic, nodeId))
  }, [])

  const toggleSave = useCallback(
    async ({ topic, nodeId = null, nodeTitle }) => {
      try {
        if (!userKey || !topic) return false
        const key = makeKey(topic, nodeId)
        const normalizedNodeId = nodeId ? String(nodeId).trim() : null
        const currentlySaved = cachedKeys.has(key)

        if (currentlySaved) {
          cachedKeys.delete(key)
          notify()
          await unsaveItem({ topic, nodeId: normalizedNodeId })
          behaviorTracker.track('unsave', {
            topic,
            nodeId: normalizedNodeId || undefined,
            nodeTitle,
          })
          return false
        }

        cachedKeys.add(key)
        notify()
        await saveItem({ topic, nodeId: normalizedNodeId, nodeTitle })
        behaviorTracker.track('save', {
          topic,
          nodeId: normalizedNodeId || undefined,
          nodeTitle,
        })
        return true
      } catch {
        // Revert optimistic update on failure
        try {
          const key = makeKey(topic, nodeId)
          if (cachedKeys.has(key)) cachedKeys.delete(key)
          else cachedKeys.add(key)
          notify()
        } catch {
          // Never throw
        }
        return cachedKeys.has(makeKey(topic, nodeId))
      }
    },
    [userKey]
  )

  return { isLoggedIn, isSaved, toggleSave }
}
