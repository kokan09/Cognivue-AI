import API from './api'

export async function sendEvents(events) {
  const response = await API.post('/behavior/events', { events })
  return response.data
}

export async function getSummary() {
  const response = await API.get('/behavior/summary')
  return response.data
}

export async function getProgress(topic) {
  const response = await API.get('/behavior/progress', {
    params: topic ? { topic } : undefined,
  })
  return response.data
}

export async function getSaved() {
  const response = await API.get('/behavior/saved')
  return response.data
}

export async function saveItem({ topic, nodeId = null, nodeTitle }) {
  const response = await API.post('/behavior/save', {
    topic,
    nodeId,
    nodeTitle,
  })
  return response.data
}

export async function unsaveItem({ topic, nodeId = null }) {
  const response = await API.delete('/behavior/save', {
    data: { topic, nodeId },
  })
  return response.data
}
