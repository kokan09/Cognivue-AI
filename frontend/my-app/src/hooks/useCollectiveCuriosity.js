import { useCallback, useEffect, useRef, useState } from 'react'
import useAuthContext from '../Features/auth/hook/auth.hook'
import {
  getCollectiveConceptDetail,
  getCollectiveHistory,
  getCollectiveOverview,
} from '../service/collectiveCuriosityService'

function getUserKey(user) {
  if (!user || Array.isArray(user)) return null
  const inner = user.user && typeof user.user === 'object' ? user.user : user
  return inner?._id || inner?.id || inner?.email || null
}

const EMPTY_DISTRIBUTION = {
  EMERGING: 0,
  ACCELERATING: 0,
  PEAK: 0,
  STABILIZING: 0,
  DECLINING: 0,
  STEADY: 0,
  INSUFFICIENT_DATA: 0,
  SUPPRESSED: 0,
}

export default function useCollectiveCuriosity(initialBucketType = 'weekly') {
  const { user } = useAuthContext()
  const userKey = getUserKey(user)

  const [bucketType, setBucketType] = useState(initialBucketType)
  const [selectedTopic, setSelectedTopic] = useState('')
  const [overview, setOverview] = useState(null)
  const [transitions, setTransitions] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const detailCacheRef = useRef(new Map())
  const activeReqRef = useRef(0)

  const loadData = useCallback(async () => {
    if (!userKey) {
      setOverview(null)
      setTransitions([])
      setLoading(false)
      setError('')
      return
    }

    const reqId = activeReqRef.current + 1
    activeReqRef.current = reqId
    setLoading(true)
    setError('')

    try {
      const [overviewResp, historyResp] = await Promise.all([
        getCollectiveOverview({ bucketType, topic: selectedTopic || undefined }),
        getCollectiveHistory({ bucketType, topic: selectedTopic || undefined }),
      ])
      if (activeReqRef.current !== reqId) return
      setOverview(overviewResp || null)
      setTransitions(Array.isArray(historyResp?.transitions) ? historyResp.transitions : [])
    } catch (err) {
      if (activeReqRef.current !== reqId) return
      setError(err?.response?.data?.message || 'Unable to load collective curiosity trends.')
    } finally {
      if (activeReqRef.current === reqId) {
        setLoading(false)
      }
    }
  }, [userKey, bucketType, selectedTopic])

  useEffect(() => {
    loadData()
  }, [loadData])

  const loadConceptDetail = useCallback(
    async (conceptId) => {
      if (!userKey || !conceptId) return null
      const cacheKey = `${bucketType}::${conceptId}`
      if (detailCacheRef.current.has(cacheKey)) {
        return detailCacheRef.current.get(cacheKey)
      }
      try {
        const resp = await getCollectiveConceptDetail(conceptId, { bucketType })
        detailCacheRef.current.set(cacheKey, resp)
        return resp
      } catch {
        return null
      }
    },
    [userKey, bucketType]
  )

  return {
    bucketType,
    setBucketType,
    selectedTopic,
    setSelectedTopic,
    overview,
    distribution: overview?.distribution || EMPTY_DISTRIBUTION,
    waves: overview?.waves || [],
    grouped: overview?.grouped || {},
    topics: overview?.topics || [],
    transitions,
    loading,
    error,
    refresh: loadData,
    loadConceptDetail,
  }
}
