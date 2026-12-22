import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useAuthContext from '../Features/auth/hook/auth.hook'
import { getMastery } from '../service/masteryService'

function getUserKey(user) {
  if (!user || Array.isArray(user)) return null
  const inner = user.user && typeof user.user === 'object' ? user.user : user
  return inner?._id || inner?.id || inner?.email || null
}

function normalizeTopicKey(topic) {
  return String(topic || '').trim().toLowerCase()
}

function indexByNodeId(concepts) {
  const map = {}
  if (!Array.isArray(concepts)) return map
  for (const item of concepts) {
    if (item?.nodeId) {
      map[item.nodeId] = item
    }
  }
  return map
}

export default function useMastery(topic, options = {}) {
  const { onAfterUpdate } = options
  const { user } = useAuthContext()
  const userKey = getUserKey(user)
  const topicKey = normalizeTopicKey(topic)
  const cacheKey = userKey && topicKey ? `${userKey}::${topicKey}` : null

  const cacheRef = useRef(new Map())
  const activeRequestRef = useRef(null)
  const [byNodeId, setByNodeId] = useState({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const fetchForTopic = useCallback(
    async (force = false) => {
      if (!userKey || !topicKey || !cacheKey) {
        setByNodeId({})
        setLoading(false)
        setError(null)
        return
      }

      if (!force && cacheRef.current.has(cacheKey)) {
        setByNodeId(cacheRef.current.get(cacheKey))
        setLoading(false)
        setError(null)
        return
      }

      const requestKey = `${cacheKey}::${Date.now()}`
      activeRequestRef.current = requestKey
      setLoading(true)
      setError(null)

      try {
        const data = await getMastery(topic)
        if (activeRequestRef.current !== requestKey) return
        const nextMap = indexByNodeId(data?.concepts)
        cacheRef.current.set(cacheKey, nextMap)
        setByNodeId(nextMap)
      } catch (err) {
        if (activeRequestRef.current !== requestKey) return
        setError(err?.response?.data?.message || null)
        // Fail-safe: do not block UI or fabricate scores
        setByNodeId(cacheRef.current.get(cacheKey) || {})
      } finally {
        if (activeRequestRef.current === requestKey) {
          setLoading(false)
        }
      }
    },
    [userKey, topicKey, cacheKey, topic]
  )

  useEffect(() => {
    if (!userKey || !topicKey) {
      activeRequestRef.current = null
      setByNodeId({})
      setLoading(false)
      setError(null)
      return
    }
    fetchForTopic(false)
  }, [userKey, topicKey, fetchForTopic])

  const refresh = useCallback(() => fetchForTopic(true), [fetchForTopic])

  const updateFromResult = useCallback(
    (result) => {
      if (!userKey) return
      const record = result?.mastery && typeof result.mastery === 'object'
        ? result.mastery
        : result
      if (!record || !record.nodeId) return

      const recordTopicKey = normalizeTopicKey(record.topicKey) || topicKey
      const targetKey = recordTopicKey ? `${userKey}::${recordTopicKey}` : cacheKey
      if (!targetKey) return

      const prevMap = cacheRef.current.get(targetKey) || {}
      const nextMap = {
        ...prevMap,
        [record.nodeId]: {
          ...(prevMap[record.nodeId] || {}),
          ...record,
        },
      }
      cacheRef.current.set(targetKey, nextMap)

      if (targetKey === cacheKey) {
        setByNodeId(nextMap)
      }
      if (typeof onAfterUpdate === 'function') {
        onAfterUpdate(record)
      }
    },
    [userKey, topicKey, cacheKey, onAfterUpdate]
  )

  const concepts = useMemo(() => Object.values(byNodeId), [byNodeId])

  return {
    byNodeId,
    concepts,
    loading,
    error,
    refresh,
    updateFromResult,
  }
}
