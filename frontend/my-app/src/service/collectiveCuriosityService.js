import API from './api'

export async function getCollectiveOverview({ bucketType = 'weekly', topic } = {}) {
  const params = { bucketType }
  if (topic) params.topic = topic
  const response = await API.get('/collective-curiosity/overview', { params })
  return response.data
}

export async function getCollectiveTrending({ bucketType = 'weekly', topic, state, limit = 12 } = {}) {
  const params = { bucketType, limit }
  if (topic) params.topic = topic
  if (state && state !== 'ALL') params.state = state
  const response = await API.get('/collective-curiosity/trending', { params })
  return response.data
}

export async function getCollectiveConceptDetail(conceptId, { bucketType = 'weekly' } = {}) {
  const response = await API.get(
    `/collective-curiosity/concept/${encodeURIComponent(conceptId)}`,
    { params: { bucketType } }
  )
  return response.data
}

export async function getCollectiveHistory({ topic, nodeId, bucketType = 'weekly' } = {}) {
  const params = { bucketType }
  if (topic) params.topic = topic
  if (nodeId) params.nodeId = nodeId
  const response = await API.get('/collective-curiosity/history', { params })
  return response.data
}

export async function getCollectiveRelated(conceptId, { bucketType = 'weekly' } = {}) {
  const response = await API.get(
    `/collective-curiosity/related/${encodeURIComponent(conceptId)}`,
    { params: { bucketType } }
  )
  return response.data
}
