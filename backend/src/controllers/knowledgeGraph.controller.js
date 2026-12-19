import { createKnowledgeGraph, expandKnowledgeGraph } from "../services/knowledgeGraph.service.js";
import { generateNodeModules, generateSingleModule } from "../services/ai.service.js";
import { classifyTopic, heuristicFallbackClassify } from "../services/ai/topicClassifier.js";
import ModuleCache from "../models/ModuleCache.model.js";
import KnowledgeGraph from "../models/KnowledgeGraph.js";

const VALID_DIFFICULTIES = new Set(["easy", "medium", "hard"]);
const inFlightModules = new Map();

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

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * @route POST /api/knowledge-graph/generate
 */
export async function createGraph(req, res) {
  try {
    const { topic, mode = "general", scope = "subject", forceRegenerate = false } = req.body;

    if (!topic || typeof topic !== "string" || !topic.trim()) {
      return res.status(400).json({
        success: false,
        message: "Topic is required",
      });
    }

    const graph = await createKnowledgeGraph(topic, {
      mode,
      scope,
      forceRegenerate,
    });

    return res.status(201).json({
      success: true,
      message: "Knowledge graph created successfully",
      graph,
    });
  } catch (error) {
    const status = error?.statusCode || 500;
    if (status >= 500) {
      console.error("createGraph error:", error);
    }
    return res.status(status).json({
      success: false,
      code: error?.code || undefined,
      message: error?.message || "Failed to create knowledge graph",
    });
  }
}

function isCacheComplete(modules) {
  if (!Array.isArray(modules) || modules.length === 0) return false;
  const byType = new Map(modules.map((m) => [String(m?.type || "").toLowerCase(), m]));
  const concepts = byType.get("concepts")?.content;
  const mcq = byType.get("mcq")?.content;
  const test = byType.get("test")?.content;
  const project = byType.get("project")?.content;

  const hasConcepts = Boolean(
    concepts &&
      typeof concepts.overview === "string" &&
      concepts.overview.trim().length > 0
  );
  const hasMcq = Boolean(
    mcq && Array.isArray(mcq.questions) && mcq.questions.length >= 5
  );
  const hasTest = Boolean(
    test &&
      typeof test.instruction === "string" &&
      test.instruction.trim().length > 0 &&
      (typeof test.quizPrompt === "string" && test.quizPrompt.trim().length > 0)
  );
  const hasProject = Boolean(
    project &&
      typeof project.taskGoal === "string" &&
      project.taskGoal.trim().length > 0 &&
      Array.isArray(project.requirements) &&
      project.requirements.length > 0
  );

  return hasConcepts && hasMcq && hasTest && hasProject;
}

export async function createNodeModules(req, res) {
  const {
    topic,
    nodeTitle,
    nodeId,
    mode = "general",
    scope = "subject",
    category,
  } = req.body;

  if (!topic || !nodeTitle) {
    return res.status(400).json({
      success: false,
      message: "Topic and node title are required",
    });
  }

  const normalizedMode = mode === "academic" ? "academic" : "general";
  const topicKey = String(topic).trim().toLowerCase();
  const nodeTitleKey = String(nodeTitle).trim().toLowerCase();
  const normalizedNodeId =
    typeof nodeId === "string" && nodeId.trim() ? nodeId.trim() : null;
  const dedupeKey = `${topicKey}::${nodeTitleKey}::${normalizedMode}`;

  try {
    const cached = await ModuleCache.findOne({
      topicKey,
      nodeTitleKey,
      $or: [
        { mode: normalizedMode },
        ...(normalizedMode === "general" ? [{ mode: { $exists: false } }] : []),
      ],
    }).lean();

    if (cached && isCacheComplete(cached.modules)) {
      return res.status(200).json({ modules: cached.modules, fromCache: true });
    }

    if (!inFlightModules.has(dedupeKey)) {
      const promise = (async () => {
        const graphDoc = await KnowledgeGraph.findOne({
          rootTopic: new RegExp(`^${escapeRegex(topic.trim())}$`, "i"),
          mode: normalizedMode,
        }).lean();

        const classification =
          graphDoc?.classification ||
          heuristicFallbackClassify(topic, normalizedMode);

        const generated = await generateNodeModules(topic, nodeTitle, {
          mode: normalizedMode,
          scope,
          classification,
        });
        const modules = ensureMcqDifficulty(generated);

        // Only persist complete module sets to ModuleCache so partial failures can recover on retry
        if (isCacheComplete(modules)) {
          try {
            await ModuleCache.findOneAndUpdate(
              { topicKey, nodeTitleKey, mode: normalizedMode },
              {
                $set: {
                  topicKey,
                  nodeId: normalizedNodeId || cached?.nodeId || null,
                  nodeTitleKey,
                  mode: normalizedMode,
                  category: classification?.category || "other_technical",
                  schemaVersion: 2,
                  modules,
                },
              },
              { upsert: true, returnDocument: "after" }
            );
          } catch (saveError) {
            if (saveError?.code === 11000 && String(saveError?.message).includes("topicKey_1_nodeTitleKey_1")) {
              await ModuleCache.collection.dropIndex("topicKey_1_nodeTitleKey_1").catch(() => {});
              await ModuleCache.findOneAndUpdate(
                { topicKey, nodeTitleKey, mode: normalizedMode },
                {
                  $set: {
                    topicKey,
                    nodeId: normalizedNodeId || cached?.nodeId || null,
                    nodeTitleKey,
                    mode: normalizedMode,
                    category: classification?.category || "other_technical",
                    schemaVersion: 2,
                    modules,
                  },
                },
                { upsert: true, returnDocument: "after" }
              ).catch(() => {});
            } else if (saveError?.code !== 11000) {
              console.error("ModuleCache save error:", saveError);
            }
          }
        }

        return {
          modules,
          partialFailures: generated?._partialFailures || [],
        };
      })().finally(() => {
        inFlightModules.delete(dedupeKey);
      });

      inFlightModules.set(dedupeKey, promise);
    }

    const result = await inFlightModules.get(dedupeKey);
    return res.status(200).json({
      modules: result.modules,
      partialFailures: result.partialFailures,
      fromCache: false,
    });
  } catch (error) {
    console.error("createNodeModules error:", error);
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || "Failed to generate learning modules",
    });
  }
}

function isSingleModuleComplete(mod) {
  if (!mod || !mod.content) return false;
  const t = String(mod.type || "").toLowerCase();
  const c = mod.content;
  if (t === "concepts") return typeof c.overview === "string" && c.overview.trim().length > 0;
  if (t === "mcq") return Array.isArray(c.questions) && c.questions.length >= 5;
  if (t === "test") return typeof c.instruction === "string" && c.instruction.trim().length > 0 && typeof c.quizPrompt === "string" && c.quizPrompt.trim().length > 0;
  if (t === "project") return typeof c.taskGoal === "string" && c.taskGoal.trim().length > 0 && Array.isArray(c.requirements) && c.requirements.length > 0;
  return false;
}

/**
 * @route POST /api/knowledge-graph/modules/generate-one
 * Generates or retrieves a single module ("concepts" | "mcq" | "test" | "project") independently.
 */
export async function createSingleNodeModule(req, res) {
  const {
    topic,
    nodeTitle,
    nodeId,
    moduleType,
    mode = "general",
    scope = "subject",
    forceRegenerate = false,
  } = req.body;

  if (!topic || !nodeTitle || !moduleType) {
    return res.status(400).json({
      success: false,
      message: "topic, nodeTitle, and moduleType are required",
    });
  }

  const normalizedType = String(moduleType).trim().toLowerCase();
  if (!["concepts", "mcq", "test", "project"].includes(normalizedType)) {
    return res.status(400).json({
      success: false,
      message: "moduleType must be one of concepts, mcq, test, project",
    });
  }

  const normalizedMode = mode === "academic" ? "academic" : "general";
  const topicKey = String(topic).trim().toLowerCase();
  const nodeTitleKey = String(nodeTitle).trim().toLowerCase();
  const normalizedNodeId =
    typeof nodeId === "string" && nodeId.trim() ? nodeId.trim() : null;
  const dedupeKey = `${topicKey}::${nodeTitleKey}::${normalizedMode}::${normalizedType}`;

  try {
    const cached = await ModuleCache.findOne({
      topicKey,
      nodeTitleKey,
      $or: [
        { mode: normalizedMode },
        ...(normalizedMode === "general" ? [{ mode: { $exists: false } }] : []),
      ],
    }).lean();

    if (!forceRegenerate && cached && Array.isArray(cached.modules)) {
      const existingMod = cached.modules.find(
        (m) => String(m?.type || "").toLowerCase() === normalizedType
      );
      if (isSingleModuleComplete(existingMod)) {
        return res.status(200).json({
          success: true,
          module: existingMod,
          fromCache: true,
        });
      }
    }

    if (!inFlightModules.has(dedupeKey)) {
      const promise = (async () => {
        const graphDoc = await KnowledgeGraph.findOne({
          rootTopic: new RegExp(`^${escapeRegex(topic.trim())}$`, "i"),
          mode: normalizedMode,
        }).lean();

        const classification =
          graphDoc?.classification ||
          heuristicFallbackClassify(topic, normalizedMode);

        const generatedMod = await generateSingleModule(
          topic,
          nodeTitle,
          normalizedType,
          { mode: normalizedMode, scope, classification }
        );
        const [finalMod] = ensureMcqDifficulty([generatedMod]);

        if (isSingleModuleComplete(finalMod)) {
          // Merge into existing ModuleCache.modules array without overwriting other modules
          const latestDoc = await ModuleCache.findOne({
            topicKey,
            nodeTitleKey,
            mode: normalizedMode,
          }).lean();

          const existingList = Array.isArray(latestDoc?.modules) ? [...latestDoc.modules] : [];
          const filtered = existingList.filter(
            (m) => String(m?.type || "").toLowerCase() !== normalizedType
          );
          filtered.push(finalMod);

          await ModuleCache.findOneAndUpdate(
            { topicKey, nodeTitleKey, mode: normalizedMode },
            {
              $set: {
                topicKey,
                nodeId: normalizedNodeId || latestDoc?.nodeId || null,
                nodeTitleKey,
                mode: normalizedMode,
                category: classification?.category || "other_technical",
                schemaVersion: 2,
                modules: filtered,
              },
            },
            { upsert: true, returnDocument: "after" }
          ).catch(() => {});
        }

        return finalMod;
      })().finally(() => {
        inFlightModules.delete(dedupeKey);
      });

      inFlightModules.set(dedupeKey, promise);
    }

    const module = await inFlightModules.get(dedupeKey);
    return res.status(200).json({
      success: true,
      module,
      fromCache: false,
    });
  } catch (error) {
    console.error(`createSingleNodeModule (${normalizedType}) error:`, error);
    return res.status(error?.statusCode || 500).json({
      success: false,
      message: error?.message || `Failed to generate ${normalizedType} module`,
    });
  }
}

/**
 * @route POST /api/knowledge-graph/expand
 * Incrementally discovers and adds new semantically unique concepts to an existing graph.
 */
export async function expandGraphController(req, res) {
  try {
    const { topic, mode = "general", scope = "subject" } = req.body;
    if (!topic || typeof topic !== "string" || !topic.trim()) {
      return res.status(400).json({
        success: false,
        message: "Topic is required",
      });
    }
    const graph = await expandKnowledgeGraph(topic, { mode, scope });
    return res.status(200).json({
      success: true,
      addedCount: graph.addedCount || 0,
      graph,
    });
  } catch (error) {
    const status = error?.statusCode || 500;
    return res.status(status).json({
      success: false,
      message: error?.message || "Failed to expand knowledge graph",
    });
  }
}
