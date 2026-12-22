import API from './api'

export async function getFrontierMap(topic, mode = 'general', scope = 'subject') {
  const response = await API.get('/frontier/map', {
    params: { topic, mode, scope },
  })
  return response.data
}

export async function getNext(topic, limit = 5, mode = 'general', scope = 'subject') {
  const response = await API.get('/frontier/next', {
    params: { topic, limit, mode, scope },
  })
  return response.data
}

export async function getPath(topic, target, mode = 'general', scope = 'subject') {
  const response = await API.get('/frontier/path', {
    params: { topic, target, mode, scope },
  })
  return response.data
}

export async function explain(nodeId, topic, mode = 'general', scope = 'subject') {
  const response = await API.get(`/frontier/explain/${encodeURIComponent(nodeId)}`, {
    params: { topic, mode, scope },
  })
  return response.data
}

export async function getFrontierSummary(topic, mode = 'general', scope = 'subject') {
  const response = await API.get('/frontier/summary', {
    params: { topic, mode, scope },
  })
  return response.data
}

export async function flagFrontierEdge(payload) {
  const response = await API.post('/frontier/edges/flag', payload)
  return response.data
}
