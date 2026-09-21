import API from './api'

export async function generateKnowledgeGraph(topic) {
  const response = await API.post('/knowledge-graph/generate', { topic })
  return response.data.graph
}