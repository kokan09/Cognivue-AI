import { createKnowledgeGraph } from "../services/knowledgeGraph.service.js";
import {generateNodeModules,} from "../services/ai.service.js";

/**
 * @route POST /api/knowledge-graph/generate
 * @description 
 * @param {topic} req.topic
 * @param {*} res 
 * @returns 
 */
export async function createGraph(req, res) {
  try {
    const { topic } = req.body;

    if (!topic) {
      return res.status(400).json({
        message: "Topic is required",
      });
    }

    const graph = await createKnowledgeGraph(topic);

    res.status(201).json({
      message: "Knowledge graph created successfully",
      graph,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Failed to create knowledge graph",
    });
  }
}

export async function createNodeModules(req, res) {
  const { topic, nodeTitle } = req.body;

  if (!topic || !nodeTitle) {
    return res.status(400).json({
      message: "Topic and node title are required",
    });
  }

  try {
    const modules = await generateNodeModules(topic, nodeTitle);
    return res.status(200).json({ modules });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "Failed to generate learning modules",
    });
  }
}