import API from './api'

export function createAttemptId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  // Fallback UUID v4 generator for environments without crypto.randomUUID
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const rand = (Math.random() * 16) | 0
    const value = ch === 'x' ? rand : (rand & 0x3) | 0x8
    return value.toString(16)
  })
}

export async function submitAssessment(payload) {
  const response = await API.post('/mastery/assessments', payload)
  return response.data
}

export async function getMastery(topic) {
  const response = await API.get('/mastery', {
    params: topic ? { topic } : undefined,
  })
  return response.data
}

export async function getTopicMastery(topicKey) {
  const normalized = String(topicKey || '').trim().toLowerCase()
  const response = await API.get(`/mastery/topic/${encodeURIComponent(normalized)}`)
  return response.data
}

export async function getFrontier(topic) {
  const response = await API.get('/mastery/frontier', {
    params: { topic },
  })
  return response.data
}

export async function getConceptMastery(conceptId) {
  const response = await API.get(`/mastery/concept/${encodeURIComponent(conceptId)}`)
  return response.data
}

export async function getNodeAttempts(topic, nodeId) {
  const response = await API.get('/mastery/attempts', {
    params: { topic, nodeId },
  })
  return response.data
}
