import API from './api'

export async function generateKnowledgeGraph(topic, options = {}) {
  const { mode = 'general', scope = 'subject', forceRegenerate = false, signal } = options
  const response = await API.post(
    '/knowledge-graph/generate',
    {
      topic,
      mode,
      scope,
      forceRegenerate,
    },
    signal ? { signal } : undefined
  )
  return response.data.graph
}

export async function generateNodeModules(topic, nodeTitle, nodeId, options = {}) {
  const { mode = 'general', scope = 'subject', category, signal } = options
  const body = {
    topic,
    nodeTitle,
    mode,
    scope,
  }
  if (category) {
    body.category = category
  }
  if (nodeId !== undefined && nodeId !== null && String(nodeId).trim() !== '') {
    body.nodeId = nodeId
  }

  const response = await API.post(
    '/knowledge-graph/modules/generate',
    body,
    signal ? { signal } : undefined
  )

  return response.data.modules
}

export async function generateSingleNodeModule(topic, nodeTitle, nodeId, moduleType, options = {}) {
  const { mode = 'general', scope = 'subject', forceRegenerate = false, signal } = options
  const body = {
    topic,
    nodeTitle,
    moduleType,
    mode,
    scope,
    forceRegenerate,
  }
  if (nodeId !== undefined && nodeId !== null && String(nodeId).trim() !== '') {
    body.nodeId = nodeId
  }

  const response = await API.post(
    '/knowledge-graph/modules/generate-one',
    body,
    signal ? { signal } : undefined
  )

  return response.data.module
}
