import { generateNodes } from "./ai.service.js";
import KnowledgeGraph from "../models/KnowledgeGraph.js";

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "node";
}

function ensureGraphHierarchy(graphDoc) {
  if (!graphDoc || !Array.isArray(graphDoc.nodes) || graphDoc.nodes.length === 0) {
    return graphDoc;
  }

  const raw = graphDoc.toObject ? graphDoc.toObject() : { ...graphDoc };
  const nodes = raw.nodes.map((n) => ({
    ...n,
    prerequisites: Array.isArray(n.prerequisites) ? [...n.prerequisites] : [],
  }));

  const root =
    nodes.find((n) => n.parentId === null || n.level === 0) || nodes[0];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const byTitle = new Map(
    nodes.map((n) => [String(n.title || "").trim().toLowerCase(), n])
  );

  // Repair parentId references that used a node title instead of node id
  for (const node of nodes) {
    if (node.id === root.id) continue;
    if (!node.parentId || !byId.has(node.parentId)) {
      const titleMatch = node.parentId
        ? byTitle.get(String(node.parentId).trim().toLowerCase())
        : null;
      node.parentId = titleMatch && titleMatch.id !== node.id ? titleMatch.id : root.id;
    }
    if (!Number.isFinite(node.level) || node.level <= 0) {
      node.level = node.parentId === root.id ? 1 : 2;
    }
  }

  // Ensure every level-1 concept has at least 2 sub-concepts so no node opens an empty orbit
  const level1Nodes = nodes.filter((n) => n.id !== root.id && n.parentId === root.id);
  const childCount = new Map();
  for (const node of nodes) {
    if (node.parentId) {
      childCount.set(node.parentId, (childCount.get(node.parentId) || 0) + 1);
    }
  }

  const existingIds = new Set(nodes.map((n) => n.id));
  const subTemplates = [
    { suffix: "fundamentals", label: (t) => `${t} Fundamentals`, desc: (t) => `Core principles, syntax, and mental model behind ${t}.` },
    { suffix: "patterns", label: (t) => `${t} Patterns & Usage`, desc: (t) => `Practical patterns, workflows, and real-world applications of ${t}.` },
    { suffix: "best-practices", label: (t) => `${t} Best Practices`, desc: (t) => `Common pitfalls, optimization techniques, and debugging strategies for ${t}.` },
  ];

  for (const l1 of level1Nodes) {
    if ((childCount.get(l1.id) || 0) > 0) continue;
    const baseSlug = slugify(l1.id || l1.title);
    for (const tpl of subTemplates) {
      let candidateId = `${baseSlug}-${tpl.suffix}`;
      let counter = 2;
      while (existingIds.has(candidateId)) {
        candidateId = `${baseSlug}-${tpl.suffix}-${counter}`;
        counter += 1;
      }
      existingIds.add(candidateId);
      nodes.push({
        id: candidateId,
        title: tpl.label(l1.title),
        description: tpl.desc(l1.title),
        level: 2,
        parentId: l1.id,
        prerequisites: [],
      });
    }
  }

  return {
    ...raw,
    nodes,
    edges: Array.isArray(raw.edges) ? raw.edges : [],
  };
}

export async function createKnowledgeGraph(topic) {
  try {
    if (!topic || typeof topic !== "string" || !topic.trim()) {
      throw new Error("A valid topic is required");
    }

    const cleanTopic = topic.trim();
    const existingByQuery = await KnowledgeGraph.findOne({
      rootTopic: new RegExp(`^${escapeRegex(cleanTopic)}$`, "i"),
    });

    if (existingByQuery) {
      const upgraded = ensureGraphHierarchy(existingByQuery);
      if (upgraded.nodes.length !== existingByQuery.nodes.length) {
        await KnowledgeGraph.updateOne(
          { _id: existingByQuery._id },
          { $set: { nodes: upgraded.nodes } }
        );
      }
      return upgraded;
    }

    const graph = await generateNodes(cleanTopic);

    const existingGraph = await KnowledgeGraph.findOne({
      rootTopic: new RegExp(`^${escapeRegex(graph.rootTopic)}$`, "i"),
    });

    if (existingGraph) {
      const upgraded = ensureGraphHierarchy(existingGraph);
      if (upgraded.nodes.length !== existingGraph.nodes.length) {
        await KnowledgeGraph.updateOne(
          { _id: existingGraph._id },
          { $set: { nodes: upgraded.nodes } }
        );
      }
      return upgraded;
    }

    const enriched = ensureGraphHierarchy(graph);
    const newGraph = await KnowledgeGraph.create(enriched);

    return ensureGraphHierarchy(newGraph);
  } catch (error) {
    console.error("Create Knowledge Graph Service Error:", error);

    throw new Error("Failed to create knowledge graph", {
      cause: error,
    });
  }
}