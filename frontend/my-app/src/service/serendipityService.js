import API from './api'

export async function getSerendipityRecommendations({ limit = 12, useOllama = false } = {}) {
  const params = { limit }
  if (useOllama) params.useOllama = 'true'
  const response = await API.get('/serendipity/recommendations', { params })
  return response.data
}

export async function getConceptSerendipity(conceptId, { limit = 8, useOllama = false } = {}) {
  const params = { limit }
  if (useOllama) params.useOllama = 'true'
  const response = await API.get(
    `/serendipity/concept/${encodeURIComponent(conceptId)}`,
    { params }
  )
  return response.data
}

export async function getSerendipityHistory({ status, limit = 25 } = {}) {
  const params = { limit }
  if (status) params.status = status
  const response = await API.get('/serendipity/history', { params })
  return response.data
}

export async function submitSerendipityFeedback({ discoveryId, action, note = '' }) {
  const response = await API.post('/serendipity/feedback', {
    discoveryId,
    action,
    note,
  })
  return response.data
}
