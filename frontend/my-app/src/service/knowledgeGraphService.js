import API from './api'

export async function generateKnowledgeGraph(topic) {
  const response = await API.post('/knowledge-graph/generate', { topic })
  return response.data.graph
}

export async function generateNodeModules(topic, nodeTitle) {
  const response = await API.post("/knowledge-graph/modules/generate", {
    topic,
    nodeTitle,
  });

  return response.data.modules;
}