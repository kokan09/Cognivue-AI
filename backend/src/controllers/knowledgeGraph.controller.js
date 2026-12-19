import { createKnowledgeGraph } from "../services/knowledgeGraph.service.js";
import {generateNodeModules,} from "../services/ai.service.js";
import ModuleCache from "../models/ModuleCache.model.js";

const VALID_DIFFICULTIES = new Set(["easy", "medium", "hard"]);

function ensureMcqDifficulty(modules) {
  if (!Array.isArray(modules)) return modules;

  return modules.map((mod) => {
    if (mod?.type !== "mcq" || !Array.isArray(mod?.content?.questions)) {
      return mod;
    }

    return {
      ...mod,
      content: {
        ...mod.content,
        questions: mod.content.questions.map((question) => {
          if (!question || typeof question !== "object") return question;
          const normalized =
            typeof question.difficulty === "string"
              ? question.difficulty.trim().toLowerCase()
              : "";
          return {
            ...question,
            difficulty: VALID_DIFFICULTIES.has(normalized) ? normalized : "medium",
          };
        }),
      },
    };
  });
}

/**
 * @route POST /api/knowledge-graph/generate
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
  const { topic, nodeTitle, nodeId } = req.body;

  if (!topic || !nodeTitle) {
    return res.status(400).json({
      message: "Topic and node title are required",
    });
  }

  const topicKey = String(topic).trim().toLowerCase();
  const nodeTitleKey = String(nodeTitle).trim().toLowerCase();
  const normalizedNodeId =
    typeof nodeId === "string" && nodeId.trim() ? nodeId.trim() : null;

  try {
    const cached = await ModuleCache.findOne({ topicKey, nodeTitleKey }).lean();

    if (cached) {
      return res.status(200).json({ modules: cached.modules });
    }

    const generated = await generateNodeModules(topic, nodeTitle);
    const modules = ensureMcqDifficulty(generated);

    try {
      await ModuleCache.create({
        topicKey,
        nodeId: normalizedNodeId,
        nodeTitleKey,
        modules,
      });
    } catch (saveError) {
      if (saveError?.code !== 11000) {
        console.error("ModuleCache save error:", saveError);
      }
    }

    return res.status(200).json({ modules });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "Failed to generate learning modules",
    });
  }
}