import { useCallback, useEffect, useMemo, useState } from 'react'
import useAuthContext from '../Features/auth/hook/auth.hook'
import { getCuriosity, getCuriosityHistory } from '../service/curiosityService'

function getUserKey(user) {
  if (!user || Array.isArray(user)) return null
  const inner = user.user && typeof user.user === 'object' ? user.user : user
  return inner?._id || inner?.id || inner?.email || null
}

export default function useCuriosity(topic) {
  const { user } = useAuthContext()
  const userKey = getUserKey(user)

  const [data, setData] = useState(null)
  const [transitions, setTransitions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!userKey) {
      setData(null)
      setTransitions([])
      setLoading(false)
      setError('')
      return
    }

    setLoading(true)
    setError('')
    try {
      const [curiosityResp, historyResp] = await Promise.all([
        getCuriosity(topic),
        getCuriosityHistory({ topic }),
      ])
      setData(curiosityResp || null)
      setTransitions(Array.isArray(historyResp?.transitions) ? historyResp.transitions : [])
    } catch (err) {
      if (err?.response?.status === 401) {
        setError('Sign in to view your curiosity dynamics.')
      } else {
        setError(err?.response?.data?.message || 'Unable to load curiosity dynamics right now.')
      }
    } finally {
      setLoading(false)
    }
  }, [userKey, topic])

  useEffect(() => {
    load()
  }, [load])

  const concepts = useMemo(
    () => (Array.isArray(data?.concepts) ? data.concepts : []),
    [data]
  )

  const distribution = useMemo(
    () =>
      data?.distribution || {
        INCREASING: 0,
        STABLE: 0,
        DECLINING: 0,
        DORMANT: 0,
        RESURFACING: 0,
        INSUFFICIENT_DATA: 0,
        NO_EVIDENCE: 0,
      },
    [data]
  )

  const grouped = useMemo(
    () =>
      data?.grouped || {
        INCREASING: [],
        STABLE: [],
        DECLINING: [],
        DORMANT: [],
        RESURFACING: [],
        INSUFFICIENT_DATA: [],
        NO_EVIDENCE: [],
      },
    [data]
  )

  return {
    concepts,
    distribution,
    grouped,
    transitions,
    windowsDays: data?.windowsDays || { short: 7, medium: 30, long: 90 },
    loading,
    error,
    refresh: load,
  }
}
