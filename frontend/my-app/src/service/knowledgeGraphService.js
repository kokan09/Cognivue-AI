import API from './api'

export async function generateKnowledgeGraph(topic) {
  const response = await API.post('/knowledge-graph/generate', { topic })
  return response.data.graph
}

export async function generateNodeModules(topic, nodeTitle, nodeId) {
  const body = {
    topic,
    nodeTitle,
  };
  if (nodeId !== undefined && nodeId !== null && String(nodeId).trim() !== "") {
    body.nodeId = nodeId;
  }

  const response = await API.post("/knowledge-graph/modules/generate", body);

  return response.data.modules;
}