import { generateNodes, discoverAdditionalConcepts } from "./ai.service.js";
import { classifyTopic, validateTopicInput } from "./ai/topicClassifier.js";
import {
  repairAndValidateGraph,
  areConceptsSemanticallyDuplicate,
  slugifyNodeId,
} from "./ai/graphValidator.js";
import KnowledgeGraph from "../models/KnowledgeGraph.js";

const CURRENT_SCHEMA_VERSION = 2;
const inFlightGraphs = new Map();

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeMode(mode) {
  return mode === "academic" ? "academic" : "general";
}

function normalizeScope(scope) {
  const valid = new Set(["subject", "unit", "chapter", "concept"]);
  return valid.has(scope) ? scope : "subject";
}

async function findCachedGraph(topic, mode, scope) {
  const topicRegex = new RegExp(`^${escapeRegex(topic)}$`, "i");

  const exact = await KnowledgeGraph.findOne({
    rootTopic: topicRegex,
    mode,
    scope,
  }).lean();

  if (exact) return exact;

  // Backward compatibility for legacy v1 documents without mode/scope
  if (mode === "general" && scope === "subject") {
    return KnowledgeGraph.findOne({
      rootTopic: topicRegex,
      $or: [{ mode: { $exists: false } }, { mode: null }],
    }).lean();
  }

  return null;
}

function isGraphReusable(cachedDoc) {
  if (!cachedDoc || !Array.isArray(cachedDoc.nodes) || cachedDoc.nodes.length === 0) {
    return { reusable: false, repaired: null };
  }

  const { valid, graph } = repairAndValidateGraph(cachedDoc, cachedDoc.rootTopic);
  if (!graph) {
    return { reusable: false, repaired: null };
  }

  if (valid) {
    return { reusable: true, repaired: { ...cachedDoc, ...graph } };
  }

  // For v2 graphs accepted via bounded fallback (e.g. narrow sub-concept topics),
  // reuse if structurally sound (>= 3 Level 1 nodes, >= 4 Level 2 nodes, no cycles)
  const l1Count = graph.nodes.filter((n) => n.level === 1).length;
  const l2Count = graph.nodes.filter((n) => n.level === 2).length;
  if ((cachedDoc.schemaVersion || 1) >= CURRENT_SCHEMA_VERSION && l1Count >= 3 && l2Count >= 4) {
    return { reusable: true, repaired: { ...cachedDoc, ...graph } };
  }

  return { reusable: false, repaired: null };
}

export async function createKnowledgeGraph(topic, options = {}) {
  const mode = normalizeMode(options.mode);
  const scope = normalizeScope(options.scope);
  const forceRegenerate = Boolean(options.forceRegenerate);
  const dedupeKey = `${String(topic || "").trim().toLowerCase()}::${mode}::${scope}::${forceRegenerate}`;

  if (inFlightGraphs.has(dedupeKey)) {
    return inFlightGraphs.get(dedupeKey);
  }

  const promise = (async () => {
    try {
    // 1. Fast synchronous input sanity check first
    const inputCheck = validateTopicInput(topic);
    if (!inputCheck.valid) {
      const err = new Error(inputCheck.reason);
      err.statusCode = 400;
      err.code = "INVALID_TOPIC";
      throw err;
    }
    const cleanTopic = inputCheck.cleanTopic;

    // 2. Cache-first lookup BEFORE calling Ollama classifier
    if (!forceRegenerate) {
      const existing = await findCachedGraph(cleanTopic, mode, scope);
      if (existing) {
        const { reusable, repaired } = isGraphReusable(existing);
        if (reusable) {
          return {
            ...repaired,
            mode: existing.mode || mode,
            scope: existing.scope || scope,
            category: existing.category || "other_technical",
            categoryLabel: existing.categoryLabel || "Technical Subject",
            classification: existing.classification || null,
          };
        }
      }
    }

    // 3. Classify topic via Ollama only on cache miss / regeneration
    const classification = await classifyTopic(cleanTopic, { mode, scope });

    // 3. Generate domain-aware, validated knowledge graph via Ollama
    const generated = await generateNodes(cleanTopic, {
      mode,
      scope,
      classification,
    });

    const payload = {
      rootTopic: generated.rootTopic || cleanTopic,
      mode,
      scope,
      category: classification.category,
      categoryLabel: classification.categoryLabel,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      classification,
      nodes: generated.nodes,
      edges: generated.edges,
    };

    // 4. Upsert cleanly, handling legacy rootTopic_1 unique index if present
    try {
      const saved = await KnowledgeGraph.findOneAndUpdate(
        {
          rootTopic: new RegExp(`^${escapeRegex(payload.rootTopic)}$`, "i"),
          mode,
          scope,
        },
        { $set: payload },
        { upsert: true, returnDocument: "after" }
      ).lean();

      return saved || payload;
    } catch (dbErr) {
      if (dbErr?.code === 11000 && String(dbErr?.message).includes("rootTopic_1")) {
        await KnowledgeGraph.collection.dropIndex("rootTopic_1").catch(() => {});
        const saved = await KnowledgeGraph.findOneAndUpdate(
          {
            rootTopic: new RegExp(`^${escapeRegex(payload.rootTopic)}$`, "i"),
            mode,
            scope,
          },
          { $set: payload },
          { upsert: true, returnDocument: "after" }
        ).lean();
        return saved || payload;
      }
      throw dbErr;
    }
  } catch (error) {
    console.error("Create Knowledge Graph Service Error:", error);
    if (error?.statusCode) {
      throw error;
    }
    const wrapped = new Error("Failed to create knowledge graph", { cause: error });
    wrapped.statusCode = 500;
    throw wrapped;
  }
  })().finally(() => {
    inFlightGraphs.delete(dedupeKey);
  });

  inFlightGraphs.set(dedupeKey, promise);
  return promise;
}

/**
 * Incrementally expands an existing KnowledgeGraph with genuinely new, semantically unique nodes
 * without deleting or overwriting existing nodes (preserving all user mastery nodeIds).
 */
export async function expandKnowledgeGraph(topic, options = {}) {
  const mode = normalizeMode(options.mode);
  const scope = normalizeScope(options.scope);
  const inputCheck = validateTopicInput(topic);
  if (!inputCheck.valid) {
    const err = new Error(inputCheck.reason);
    err.statusCode = 400;
    throw err;
  }

  const existing = await findCachedGraph(inputCheck.cleanTopic, mode, scope);
  if (!existing) {
    const err = new Error(`No existing knowledge graph found for "${inputCheck.cleanTopic}". Generate it first.`);
    err.statusCode = 404;
    throw err;
  }

  const discovered = await discoverAdditionalConcepts(
    existing.rootTopic,
    existing.nodes,
    existing.classification
  );

  const currentNodes = [...existing.nodes];
  const currentIds = new Set(currentNodes.map((n) => n.id));
  const root = currentNodes.find((n) => n.level === 0 || n.parentId === null) || currentNodes[0];

  const addedNodes = [];
  for (const candidate of discovered.newNodes) {
    if (!candidate?.title?.trim()) continue;
    const isDup = currentNodes.some((n) =>
      areConceptsSemanticallyDuplicate(n.title, candidate.title)
    );
    if (isDup) continue;

    let id = slugifyNodeId(candidate.id || candidate.title);
    let counter = 2;
    while (currentIds.has(id)) {
      id = `${slugifyNodeId(candidate.id || candidate.title)}-${counter}`;
      counter += 1;
    }
    currentIds.add(id);

    const parentId = currentIds.has(candidate.parentId) ? candidate.parentId : root.id;
    const level = parentId === root.id ? 1 : 2;
    const node = {
      id,
      title: candidate.title.trim(),
      description: String(candidate.description || "").trim(),
      level,
      parentId,
      difficulty: candidate.difficulty || "intermediate",
      category: candidate.category || existing.categoryLabel || "",
      learningObjectives: Array.isArray(candidate.learningObjectives) ? candidate.learningObjectives : [],
      prerequisites: Array.isArray(candidate.prerequisites)
        ? candidate.prerequisites.filter((p) => currentIds.has(p) && p !== id && p !== root.id)
        : [],
    };
    currentNodes.push(node);
    addedNodes.push(node);
  }

  const currentEdges = [...(existing.edges || [])];
  const edgeKeys = new Set(currentEdges.map((e) => `${e.from}->${e.to}:${e.relationship}`));

  for (const edge of discovered.newEdges) {
    if (
      edge &&
      currentIds.has(edge.from) &&
      currentIds.has(edge.to) &&
      edge.from !== edge.to
    ) {
      const key = `${edge.from}->${edge.to}:${edge.relationship}`;
      if (!edgeKeys.has(key)) {
        edgeKeys.add(key);
        currentEdges.push({
          from: edge.from,
          to: edge.to,
          relationship: edge.relationship,
        });
      }
    }
  }

  if (addedNodes.length > 0 || currentEdges.length > (existing.edges || []).length) {
    await KnowledgeGraph.updateOne(
      { _id: existing._id },
      { $set: { nodes: currentNodes, edges: currentEdges } }
    );
  }

  return {
    ...existing,
    nodes: currentNodes,
    edges: currentEdges,
    addedCount: addedNodes.length,
    addedNodes,
  };
}
