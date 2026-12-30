import API from './api'

export async function getCuriosity(topic) {
  const response = await API.get('/curiosity', {
    params: topic ? { topic } : undefined,
  })
  return response.data
}

export async function getTopicCuriosity(topicKey) {
  const normalized = String(topicKey || '').trim().toLowerCase()
  const response = await API.get(`/curiosity/topic/${encodeURIComponent(normalized)}`)
  return response.data
}

export async function getConceptCuriosity(conceptId, topic) {
  const response = await API.get(`/curiosity/concept/${encodeURIComponent(conceptId)}`, {
    params: topic ? { topic } : undefined,
  })
  return response.data
}

export async function getCuriosityHistory({ topic, nodeId } = {}) {
  const params = {}
  if (topic) params.topic = topic
  if (nodeId) params.nodeId = nodeId
  const response = await API.get('/curiosity/history', {
    params: Object.keys(params).length > 0 ? params : undefined,
  })
  return response.data
}
