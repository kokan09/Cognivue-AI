import { generateNodes } from "./ai.service.js";
import KnowledgeGraph from "../models/KnowledgeGraph.js";

export async function createKnowledgeGraph(topic) {
  try {
    if (!topic || typeof topic !== "string" || !topic.trim()) {
    throw new Error("A valid topic is required");
    }
    const graph = await generateNodes(topic.trim());

    const existingGraph = await KnowledgeGraph.findOne({
      rootTopic: graph.rootTopic,
    });

    if (existingGraph) {
      return existingGraph;
    }

    const newGraph = await KnowledgeGraph.create(graph);

    return newGraph;
    }catch (error) {
      console.error("Create Knowledge Graph Service Error:", error);

      throw new Error("Failed to create knowledge graph", {
        cause: error,
      });
  }
}