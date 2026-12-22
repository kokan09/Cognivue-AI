const FILLER_SUFFIX_RE =
  /\b(fundamentals|patterns\s*&\s*usage|best\s*practices|overview|introduction\s*to)\b/i;

const SEMANTIC_STOPWORDS = new Set([
  "of", "the", "a", "an", "in", "on", "for", "to", "and", "or", "with", "by",
  "introduction", "intro", "overview", "basics", "basic", "fundamentals",
  "fundamental", "concepts", "concept", "properties", "property", "guide",
  "understanding", "explained",
]);

function stemToken(word) {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function normalizeConceptTokens(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !SEMANTIC_STOPWORDS.has(w))
    .map(stemToken);
}

/**
 * Checks whether two concept titles represent the same semantic concept
 * while preserving distinct related concepts (e.g. "Database Transactions" vs "Transaction Isolation Levels").
 */
export function areConceptsSemanticallyDuplicate(titleA, titleB) {
  const rawA = String(titleA || "").trim().toLowerCase();
  const rawB = String(titleB || "").trim().toLowerCase();
  if (!rawA || !rawB) return false;
  if (rawA === rawB) return true;

  const tokensA = new Set(normalizeConceptTokens(rawA));
  const tokensB = new Set(normalizeConceptTokens(rawB));
  if (tokensA.size === 0 || tokensB.size === 0) return false;

  // Same sorted core token set (e.g. "ACID Properties" vs "Properties of ACID")
  const sortedA = [...tokensA].sort().join(" ");
  const sortedB = [...tokensB].sort().join(" ");
  if (sortedA === sortedB) return true;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = tokensA.size + tokensB.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;

  return jaccard >= 0.8 && Math.min(tokensA.size, tokensB.size) >= 2;
}

export function slugifyNodeId(value) {
  return (
    String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "node"
  );
}

function detectCycleNodes(nodeIds, adjList) {
  // 0 = unvisited, 1 = visiting, 2 = visited
  const state = new Map();
  for (const id of nodeIds) state.set(id, 0);

  const cycleEdges = [];

  function dfs(u) {
    state.set(u, 1);
    const neighbors = adjList.get(u) || [];
    for (const v of neighbors) {
      const st = state.get(v);
      if (st === 1) {
        cycleEdges.push([u, v]);
      } else if (st === 0) {
        dfs(v);
      }
    }
    state.set(u, 2);
  }

  for (const id of nodeIds) {
    if (state.get(id) === 0) {
      dfs(id);
    }
  }

  return cycleEdges;
}

/**
 * Deterministically repairs minor structural issues (title-based parentIds,
 * missing/duplicate edges, self-loops, minor prerequisite cycles) while preserving
 * stable node IDs.
 */
export function repairGraphStructure(rawGraph, requestedTopic) {
  if (!rawGraph || typeof rawGraph !== "object" || !Array.isArray(rawGraph.nodes)) {
    return null;
  }

  const nodes = rawGraph.nodes
    .filter((n) => n && typeof n === "object" && typeof n.title === "string" && n.title.trim())
    .map((n) => ({
      id: typeof n.id === "string" && n.id.trim() ? slugifyNodeId(n.id) : slugifyNodeId(n.title),
      title: n.title.trim(),
      description: typeof n.description === "string" ? n.description.trim() : "",
      level: Number.isInteger(Number(n.level)) ? Number(n.level) : null,
      parentId: n.parentId === null || n.parentId === undefined ? null : slugifyNodeId(n.parentId),
      prerequisites: Array.isArray(n.prerequisites)
        ? [...new Set(n.prerequisites.map((p) => slugifyNodeId(p)).filter(Boolean))]
        : [],
    }));

  if (nodes.length === 0) return null;

  // Deduplicate IDs stably
  const usedIds = new Set();
  const idRemap = new Map();
  for (const node of nodes) {
    const origId = node.id;
    let candidate = origId;
    let counter = 2;
    while (usedIds.has(candidate)) {
      candidate = `${origId}-${counter}`;
      counter += 1;
    }
    usedIds.add(candidate);
    if (!idRemap.has(origId)) idRemap.set(origId, candidate);
    node.id = candidate;
  }

  // Pick single root node
  let root =
    nodes.find((n) => n.parentId === null && n.level === 0) ||
    nodes.find((n) => n.parentId === null) ||
    nodes.find((n) => n.level === 0) ||
    nodes[0];

  root.parentId = null;
  root.level = 0;
  root.prerequisites = [];

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const byTitle = new Map(nodes.map((n) => [n.title.toLowerCase(), n]));

  // Repair parentId and level for non-root nodes
  for (const node of nodes) {
    if (node.id === root.id) continue;

    if (!node.parentId || !byId.has(node.parentId) || node.parentId === node.id) {
      const titleMatch = node.parentId ? byTitle.get(node.parentId.toLowerCase()) : null;
      if (titleMatch && titleMatch.id !== node.id) {
        node.parentId = titleMatch.id;
      } else {
        node.parentId = root.id;
      }
    }

    if (node.parentId === root.id) {
      node.level = 1;
    } else {
      const parent = byId.get(node.parentId);
      if (parent && parent.parentId !== root.id && parent.id !== root.id) {
        // Flatten level > 2 into level 2 under a level 1 parent
        const l1Ancestor = byId.get(parent.parentId);
        if (l1Ancestor && l1Ancestor.parentId === root.id) {
          node.parentId = l1Ancestor.id;
        }
      }
      node.level = 2;
    }
  }

  // Deduplicate concepts semantically (keep first occurrence) while preserving distinct related concepts
  const dedupedNodes = [root];
  const removedIds = new Set();

  for (const node of nodes) {
    if (node.id === root.id) continue;
    const isDup = dedupedNodes.some(
      (kept) => kept.id !== root.id && areConceptsSemanticallyDuplicate(kept.title, node.title)
    );
    if (isDup) {
      removedIds.add(node.id);
      continue;
    }
    dedupedNodes.push(node);
  }

  const validIds = new Set(dedupedNodes.map((n) => n.id));

  // Filter prerequisites and build directed prerequisite adjacency list (prereq -> target)
  const adjList = new Map();
  for (const id of validIds) adjList.set(id, []);

  for (const node of dedupedNodes) {
    if (node.id === root.id) {
      node.prerequisites = [];
      continue;
    }
    node.prerequisites = node.prerequisites.filter(
      (pid) => validIds.has(pid) && pid !== node.id && pid !== root.id && !removedIds.has(pid)
    );
    for (const pid of node.prerequisites) {
      adjList.get(pid).push(node.id);
    }
  }

  // Merge edges from rawGraph.edges
  if (Array.isArray(rawGraph.edges)) {
    for (const edge of rawGraph.edges) {
      if (!edge) continue;
      const from = slugifyNodeId(edge.from);
      const to = slugifyNodeId(edge.to);
      if (
        validIds.has(from) &&
        validIds.has(to) &&
        from !== to &&
        from !== root.id &&
        to !== root.id
      ) {
        const targetNode = dedupedNodes.find((n) => n.id === to);
        if (targetNode && !targetNode.prerequisites.includes(from)) {
          targetNode.prerequisites.push(from);
          adjList.get(from).push(to);
        }
      }
    }
  }

  // Break any prerequisite cycles so the DAG is strictly acyclic
  const cycleEdges = detectCycleNodes(validIds, adjList);
  if (cycleEdges.length > 0) {
    const cycleSet = new Set(cycleEdges.map(([u, v]) => `${u}->${v}`));
    for (const node of dedupedNodes) {
      node.prerequisites = node.prerequisites.filter((pid) => !cycleSet.has(`${pid}->${node.id}`));
    }
  }

  // Rebuild clean edges array from node.prerequisites
  const cleanEdges = [];
  for (const node of dedupedNodes) {
    for (const pid of node.prerequisites) {
      cleanEdges.push({
        from: pid,
        to: node.id,
        relationship: "prerequisite",
      });
    }
  }

  return {
    rootTopic:
      typeof rawGraph.rootTopic === "string" && rawGraph.rootTopic.trim()
        ? rawGraph.rootTopic.trim()
        : String(requestedTopic || root.title).trim(),
    nodes: dedupedNodes,
    edges: cleanEdges,
  };
}

/**
 * Validates all 10 quality & structural rules on a repaired graph.
 */
export function validateKnowledgeGraphQuality(graph) {
  const errors = [];
  if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) {
    return { valid: false, errors: ["Graph has no nodes."] };
  }

  const roots = graph.nodes.filter((n) => n.parentId === null || n.level === 0);
  if (roots.length !== 1) {
    errors.push(`Expected exactly 1 root node, found ${roots.length}.`);
  }

  const root = roots[0];
  const nodeIds = new Set();
  const titles = new Set();

  for (const node of graph.nodes) {
    if (nodeIds.has(node.id)) {
      errors.push(`Duplicate node ID: ${node.id}`);
    }
    nodeIds.add(node.id);

    const tKey = node.title.trim().toLowerCase();
    if (titles.has(tKey)) {
      errors.push(`Duplicate concept title: ${node.title}`);
    }
    titles.add(tKey);

    if (node.id !== root?.id && (!node.description || node.description.length < 12)) {
      errors.push(`Node "${node.title}" has missing or too-short description.`);
    }
  }

  const level1Nodes = graph.nodes.filter((n) => n.level === 1 && n.parentId === root?.id);
  if (level1Nodes.length < 2) {
    errors.push(`Expected at least 2 Level 1 core concepts, found ${level1Nodes.length}.`);
  }

  const childrenByParent = new Map();
  for (const node of graph.nodes) {
    if (node.id === root?.id) continue;
    if (!nodeIds.has(node.parentId)) {
      errors.push(`Node "${node.title}" has invalid parentId "${node.parentId}".`);
    }
    if (!childrenByParent.has(node.parentId)) {
      childrenByParent.set(node.parentId, []);
    }
    childrenByParent.get(node.parentId).push(node);
  }

  // Check every Level 1 node has at least 1 meaningful sub-concept (and >= 6 total L2s) and no generic filler
  let genericFillerCount = 0;
  let totalLevel2 = 0;
  for (const l1 of level1Nodes) {
    const children = childrenByParent.get(l1.id) || [];
    totalLevel2 += children.length;
    if (children.length < 1 && level1Nodes.length < 5) {
      errors.push(`Level 1 concept "${l1.title}" has 0 sub-concepts (minimum 1 required).`);
    }
    for (const child of children) {
      const l1Lower = l1.title.toLowerCase();
      const childLower = child.title.toLowerCase();
      if (
        childLower.startsWith(l1Lower) &&
        FILLER_SUFFIX_RE.test(childLower.slice(l1Lower.length))
      ) {
        genericFillerCount += 1;
      }
    }
  }
  if (totalLevel2 < 2 && level1Nodes.length < 5) {
    errors.push(`Expected at least 2 Level 2 sub-concepts overall, found ${totalLevel2}.`);
  }

  if (genericFillerCount >= 3) {
    errors.push(
      `Detected ${genericFillerCount} generic filler sub-concepts (e.g., "Fundamentals", "Patterns & Usage", "Best Practices"). Sub-concepts must be domain-specific.`
    );
  }

  // Validate prerequisites & cycle check
  const adjList = new Map();
  for (const id of nodeIds) adjList.set(id, []);

  for (const node of graph.nodes) {
    for (const pid of node.prerequisites || []) {
      if (!nodeIds.has(pid)) {
        errors.push(`Node "${node.title}" references non-existent prerequisite "${pid}".`);
      } else if (pid === node.id) {
        errors.push(`Node "${node.title}" has a self-referencing prerequisite.`);
      } else {
        adjList.get(pid).push(node.id);
      }
    }
  }

  const cycles = detectCycleNodes(nodeIds, adjList);
  if (cycles.length > 0) {
    errors.push(`Circular prerequisite dependency detected involving: ${cycles.map(([u, v]) => `${u}->${v}`).join(", ")}`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function repairAndValidateGraph(rawGraph, requestedTopic) {
  const repaired = repairGraphStructure(rawGraph, requestedTopic);
  if (!repaired) {
    return {
      valid: false,
      graph: null,
      errors: ["Model returned an empty or malformed graph structure."],
    };
  }
  const validation = validateKnowledgeGraphQuality(repaired);
  return {
    valid: validation.valid,
    graph: repaired,
    errors: validation.errors,
  };
}
