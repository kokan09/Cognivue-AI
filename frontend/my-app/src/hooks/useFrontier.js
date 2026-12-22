import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useAuthContext from '../Features/auth/hook/auth.hook'
import { getFrontierMap, getNext } from '../service/frontierService'

function getUserKey(user) {
  if (!user || Array.isArray(user)) return null
  const inner = user.user && typeof user.user === 'object' ? user.user : user
  return inner?._id || inner?.id || inner?.email || null
}

function normalizeTopicKey(topic) {
  return String(topic || '').trim().toLowerCase()
}

export default function useFrontier(topic, { mode = 'general', scope = 'subject', limit = 5 } = {}) {
  const { user } = useAuthContext()
  const userKey = getUserKey(user)
  const topicKey = normalizeTopicKey(topic)
  const cacheKey = userKey && topicKey ? `${userKey}::${topicKey}::${mode}::${scope}` : null

  const cacheRef = useRef(new Map())
  const activeReqRef = useRef(null)

  const [mapData, setMapData] = useState(null)
  const [nextData, setNextData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const load = useCallback(
    async (force = false) => {
      if (!userKey || !topicKey || !cacheKey) {
        setMapData(null)
        setNextData(null)
        setLoading(false)
        setError(null)
        return
      }

      if (!force && cacheRef.current.has(cacheKey)) {
        const cached = cacheRef.current.get(cacheKey)
        setMapData(cached.mapData)
        setNextData(cached.nextData)
        setLoading(false)
        setError(null)
        return
      }

      const reqKey = `${cacheKey}::${Date.now()}`
      activeReqRef.current = reqKey
      setLoading(true)
      setError(null)

      try {
        const [mapResp, nextResp] = await Promise.all([
          getFrontierMap(topic, mode, scope),
          getNext(topic, limit, mode, scope),
        ])
        if (activeReqRef.current !== reqKey) return
        const payload = { mapData: mapResp || null, nextData: nextResp || null }
        cacheRef.current.set(cacheKey, payload)
        setMapData(payload.mapData)
        setNextData(payload.nextData)
      } catch (err) {
        if (activeReqRef.current !== reqKey) return
        setError(err?.response?.data?.message || null)
        // Fail-safe: leave prior cached state or empty without throwing
      } finally {
        if (activeReqRef.current === reqKey) {
          setLoading(false)
        }
      }
    },
    [userKey, topicKey, cacheKey, topic, mode, scope, limit]
  )

  useEffect(() => {
    if (!userKey || !topicKey) {
      activeReqRef.current = null
      setMapData(null)
      setNextData(null)
      setLoading(false)
      setError(null)
      return
    }
    load(false)
  }, [userKey, topicKey, load])

  const refresh = useCallback(() => load(true), [load])

  const zoneByNodeId = useMemo(() => {
    const out = {}
    for (const n of mapData?.nodes || []) {
      if (n?.nodeId) out[n.nodeId] = n
    }
    return out
  }, [mapData])

  const nextByNodeId = useMemo(() => {
    const out = {}
    for (const item of nextData?.items || []) {
      if (item?.nodeId) out[item.nodeId] = item
    }
    return out
  }, [nextData])

  return {
    map: mapData,
    next: nextData,
    zoneByNodeId,
    nextByNodeId,
    boundaryEdges: mapData?.boundaryEdges || [],
    counts: mapData?.counts || null,
    warnings: mapData?.warnings || [],
    coldStart: Boolean(nextData?.coldStart ?? mapData?.coldStart),
    suggestExpand: Boolean(nextData?.suggestExpand ?? mapData?.suggestExpand),
    hint: nextData?.hint || null,
    loading,
    error,
    refresh,
  }
}
