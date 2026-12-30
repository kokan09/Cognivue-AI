import { useCallback, useEffect, useState } from 'react'
import {
  getSerendipityRecommendations,
  submitSerendipityFeedback,
} from '../service/serendipityService'

function useSerendipity(limit = 12) {
  const [discoveries, setDiscoveries] = useState([])
  const [summary, setSummary] = useState({
    total: 0,
    distant: 0,
    crossDomain: 0,
    nearby: 0,
    embeddingMethod: 'tfidf_concept_vector',
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [submittingId, setSubmittingId] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await getSerendipityRecommendations({ limit })
      setDiscoveries(Array.isArray(data?.discoveries) ? data.discoveries : [])
      if (data?.summary) setSummary(data.summary)
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          'Unable to load cross-domain discoveries right now.'
      )
    } finally {
      setLoading(false)
    }
  }, [limit])

  useEffect(() => {
    load()
  }, [load])

  const sendFeedback = useCallback(async (discoveryId, action) => {
    setSubmittingId(discoveryId)
    try {
      const data = await submitSerendipityFeedback({ discoveryId, action })
      const updated = data?.discovery
      if (updated) {
        setDiscoveries((prev) => {
          if (action === 'dismissed') {
            return prev.filter((item) => item._id !== discoveryId)
          }
          return prev.map((item) =>
            item._id === discoveryId ? { ...item, ...updated } : item
          )
        })
      }
    } catch {
      // Keep UI state consistent; error banner not needed for single action failure
    } finally {
      setSubmittingId(null)
    }
  }, [])

  return {
    discoveries,
    summary,
    loading,
    error,
    submittingId,
    refresh: load,
    sendFeedback,
  }
}

export default useSerendipity
