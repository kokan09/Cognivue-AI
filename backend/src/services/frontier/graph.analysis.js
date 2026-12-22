const DEFAULT_METHOD = "llm_generated";
const DEFAULT_STATUS = "proposed";
const DEFAULT_STRENGTH = "hard";
const DEFAULT_CONFIDENCE = null;

function normalizeEdge(edge) {
  return {
    from: edge.from,
    to: edge.to,
    relationship: edge.relationship || "prerequisite",
    method: edge.method ?? DEFAULT_METHOD,
    status: edge.status ?? DEFAULT_STATUS,
    strength: edge.strength ?? DEFAULT_STRENGTH,
    confidence:
      typeof edge.confidence === "number" && Number.isFinite(edge.confidence)
        ? edge.confidence
        : DEFAULT_CONFIDENCE,
  };
}

function edgeWeaknessScore(edge) {
  // Lower score = weaker edge (preferred to drop first when breaking cycles for analysis).
  const strengthScore = edge.strength === "soft" ? 0 : 1;
  const statusScore = edge.status === "proposed" ? 0 : 1;
  const confScore =
    typeof edge.confidence === "number" && Number.isFinite(edge.confidence)
      ? edge.confidence
      : 1;
  return [strengthScore, confScore, statusScore, `${edge.from}->${edge.to}`];
}

function compareEdgesByWeakness(a, b) {
  const sa = edgeWeaknessScore(a);
  const sb = edgeWeaknessScore(b);
  for (let i = 0; i < 3; i += 1) {
    if (sa[i] !== sb[i]) return sa[i] - sb[i];
  }
  return String(sa[3]).localeCompare(String(sb[3]));
}

function compareNodesDeterministic(a, b) {
  const levelA = Number.isFinite(a?.level) ? a.level : 0;
  const levelB = Number.isFinite(b?.level) ? b.level : 0;
  if (levelA !== levelB) return levelA - levelB;

  const titleA = String(a?.title ?? a?.id ?? "");
  const titleB = String(b?.title ?? b?.id ?? "");
  const titleCmp = titleA.toLowerCase().localeCompare(titleB.toLowerCase());
  if (titleCmp !== 0) return titleCmp;

  return String(a?.id ?? "").localeCompare(String(b?.id ?? ""));
}

function buildAdjacency(nodeIds, edges) {
  const prereqsOf = new Map();
  const dependentsOf = new Map();
  for (const id of nodeIds) {
    prereqsOf.set(id, []);
    dependentsOf.set(id, []);
  }
  for (const edge of edges) {
    if (!prereqsOf.has(edge.to) || !dependentsOf.has(edge.from)) continue;
    prereqsOf.get(edge.to).push(edge.from);
    dependentsOf.get(edge.from).push(edge.to);
  }
  return { prereqsOf, dependentsOf };
}

/**
 * Pure prerequisite graph builder over { nodes, edges }.
 * - Ignores rejected edges.
 * - Combines edges[] (relationship === "prerequisite") and node.prerequisites[].
 * - Deduplicates edges, drops self-edges and edges referencing unknown node ids.
 * - Treats missing optional edge metadata as defaults.
 */
export function buildPrerequisiteGraph({ nodes = [], edges = [] } = {}) {
  const safeNodes = Array.isArray(nodes) ? nodes.filter((n) => n && n.id) : [];
  const nodeMap = new Map();
  const nodeIds = [];

  for (const node of safeNodes) {
    if (!nodeMap.has(node.id)) {
      nodeMap.set(node.id, node);
      nodeIds.push(node.id);
    }
  }

  const edgeMap = new Map(); // key: `${from}->${to}`
  const warnings = [];

  // 1. Explicit edges[] take precedence for metadata when present.
  const safeEdges = Array.isArray(edges) ? edges : [];
  for (const rawEdge of safeEdges) {
    if (!rawEdge || rawEdge.relationship !== "prerequisite") continue;
    const status = rawEdge.status ?? DEFAULT_STATUS;
    if (status === "rejected") continue;

    const { from, to } = rawEdge;
    if (!from || !to) continue;
    if (from === to) {
      warnings.push(`Dropped self-edge on node "${from}".`);
      continue;
    }
    if (!nodeMap.has(from) || !nodeMap.has(to)) {
      warnings.push(`Dropped edge "${from}->${to}" referencing unknown node id.`);
      continue;
    }

    const key = `${from}->${to}`;
    if (!edgeMap.has(key)) {
      edgeMap.set(key, normalizeEdge(rawEdge));
    }
  }

  // 2. Merge node.prerequisites[] (fill in missing edges with defaults).
  for (const node of nodeMap.values()) {
    if (!Array.isArray(node.prerequisites)) continue;
    for (const prereqId of node.prerequisites) {
      if (!prereqId) continue;
      if (prereqId === node.id) {
        warnings.push(`Dropped self-prerequisite on node "${node.id}".`);
        continue;
      }
      if (!nodeMap.has(prereqId)) {
        warnings.push(
          `Dropped prerequisite "${prereqId}->${node.id}" referencing unknown node id.`
        );
        continue;
      }
      const key = `${prereqId}->${node.id}`;
      if (!edgeMap.has(key)) {
        edgeMap.set(
          key,
          normalizeEdge({ from: prereqId, to: node.id, relationship: "prerequisite" })
        );
      }
    }
  }

  const normalizedEdges = [...edgeMap.values()];
  const { prereqsOf, dependentsOf } = buildAdjacency(nodeIds, normalizedEdges);

  return {
    nodes: [...nodeMap.values()],
    nodeMap,
    nodeIds,
    edges: normalizedEdges,
    prereqsOf,
    dependentsOf,
    warnings,
  };
}

/**
 * Detects directed prerequisite cycles using DFS and returns:
 * - cycles: array of cycles (each an array of node ids in cycle order)
 * - droppedEdges: weakest edge dropped from each cycle (for analysis only)
 * - warnings: human-readable cycle warnings
 * - acyclicGraph: graph copy with droppedEdges removed
 */
export function detectCycles(graph) {
  const baseGraph = graph?.prereqsOf ? graph : buildPrerequisiteGraph(graph);
  const { nodeIds, nodeMap, nodes } = baseGraph;
  const edgeByKey = new Map(baseGraph.edges.map((e) => [`${e.from}->${e.to}`, e]));

  const cycles = [];
  const droppedEdgeKeys = new Set();
  const droppedEdges = [];
  const warnings = [];

  // Iteratively detect one cycle at a time and drop its weakest edge until acyclic.
  // Bounded by edge count so termination is guaranteed.
  const maxIterations = Math.max(baseGraph.edges.length, 1);

  for (let iter = 0; iter < maxIterations; iter += 1) {
    const activeEdges = baseGraph.edges.filter(
      (e) => !droppedEdgeKeys.has(`${e.from}->${e.to}`)
    );
    const { dependentsOf } = buildAdjacency(nodeIds, activeEdges);

    // 0 = unvisited, 1 = on stack, 2 = done
    const color = new Map();
    const stack = [];
    const stackIndex = new Map();
    let foundCycle = null;

    const dfs = (u) => {
      if (foundCycle) return;
      color.set(u, 1);
      stackIndex.set(u, stack.length);
      stack.push(u);

      const neighbors = [...(dependentsOf.get(u) || [])].sort();
      for (const v of neighbors) {
        if (foundCycle) return;
        const c = color.get(v) || 0;
        if (c === 1) {
          const startIdx = stackIndex.get(v);
          foundCycle = stack.slice(startIdx).concat(v);
          return;
        }
        if (c === 0) {
          dfs(v);
        }
      }

      stack.pop();
      stackIndex.delete(u);
      color.set(u, 2);
    };

    const sortedIds = [...nodeIds].sort();
    for (const id of sortedIds) {
      if ((color.get(id) || 0) === 0) {
        dfs(id);
        if (foundCycle) break;
      }
    }

    if (!foundCycle) break;

    cycles.push(foundCycle);

    // Collect edges in the found cycle and pick the weakest to drop.
    const cycleEdges = [];
    for (let i = 0; i < foundCycle.length - 1; i += 1) {
      const key = `${foundCycle[i]}->${foundCycle[i + 1]}`;
      const edge = edgeByKey.get(key);
      if (edge) cycleEdges.push(edge);
    }

    cycleEdges.sort(compareEdgesByWeakness);
    const weakest = cycleEdges[0];
    if (!weakest) break;

    const weakKey = `${weakest.from}->${weakest.to}`;
    droppedEdgeKeys.add(weakKey);
    droppedEdges.push(weakest);
    warnings.push(
      `Cycle detected (${foundCycle.join(" -> ")}). Dropped weakest edge "${weakKey}" (strength=${weakest.strength}, confidence=${weakest.confidence ?? "null"}) for analysis only.`
    );
  }

  const remainingEdges = baseGraph.edges.filter(
    (e) => !droppedEdgeKeys.has(`${e.from}->${e.to}`)
  );
  const { prereqsOf, dependentsOf } = buildAdjacency(nodeIds, remainingEdges);

  return {
    cycles,
    droppedEdges,
    warnings,
    acyclicGraph: {
      nodes,
      nodeMap,
      nodeIds,
      edges: remainingEdges,
      prereqsOf,
      dependentsOf,
      warnings: [...(baseGraph.warnings || []), ...warnings],
    },
  };
}

/**
 * Deterministic topological ordering (Kahn's algorithm).
 * Tie-break: node.level ascending, then node.title (case-insensitive), then node.id.
 * Automatically breaks cycles via detectCycles for analysis so it never loops forever.
 */
export function topologicalOrder(graph) {
  const baseGraph = graph?.prereqsOf ? graph : buildPrerequisiteGraph(graph);
  const { acyclicGraph } = detectCycles(baseGraph);
  const { nodeIds, nodeMap, prereqsOf, dependentsOf } = acyclicGraph;

  const inDegree = new Map();
  for (const id of nodeIds) {
    inDegree.set(id, (prereqsOf.get(id) || []).length);
  }

  const ready = nodeIds.filter((id) => inDegree.get(id) === 0);
  const order = [];

  while (ready.length > 0) {
    ready.sort((idA, idB) => compareNodesDeterministic(nodeMap.get(idA), nodeMap.get(idB)));
    const current = ready.shift();
    order.push(current);

    for (const next of dependentsOf.get(current) || []) {
      const updated = inDegree.get(next) - 1;
      inDegree.set(next, updated);
      if (updated === 0) {
        ready.push(next);
      }
    }
  }

  return order;
}

/**
 * Returns all transitive prerequisite ancestors of nodeId (excluding nodeId itself)
 * in deterministic topological order.
 */
export function ancestorsOf(graph, nodeId) {
  const baseGraph = graph?.prereqsOf ? graph : buildPrerequisiteGraph(graph);
  if (!baseGraph.nodeMap.has(nodeId)) return [];

  const visited = new Set();
  const stack = [...(baseGraph.prereqsOf.get(nodeId) || [])];

  while (stack.length > 0) {
    const current = stack.pop();
    if (visited.has(current) || current === nodeId) continue;
    visited.add(current);
    for (const next of baseGraph.prereqsOf.get(current) || []) {
      if (!visited.has(next) && next !== nodeId) {
        stack.push(next);
      }
    }
  }

  const order = topologicalOrder(baseGraph);
  return order.filter((id) => visited.has(id));
}

/**
 * Returns all transitive dependent descendants of nodeId (excluding nodeId itself)
 * in deterministic topological order.
 */
export function descendantsOf(graph, nodeId) {
  const baseGraph = graph?.dependentsOf ? graph : buildPrerequisiteGraph(graph);
  if (!baseGraph.nodeMap.has(nodeId)) return [];

  const visited = new Set();
  const stack = [...(baseGraph.dependentsOf.get(nodeId) || [])];

  while (stack.length > 0) {
    const current = stack.pop();
    if (visited.has(current) || current === nodeId) continue;
    visited.add(current);
    for (const next of baseGraph.dependentsOf.get(current) || []) {
      if (!visited.has(next) && next !== nodeId) {
        stack.push(next);
      }
    }
  }

  const order = topologicalOrder(baseGraph);
  return order.filter((id) => visited.has(id));
}

/**
 * Computes shortest prerequisite hop distance from sourceSet along prerequisite edges (from -> to).
 * Nodes in sourceSet have distance 0. Unreachable nodes are omitted from the returned Map.
 */
export function hopsFromSet(graph, sourceSet) {
  const baseGraph = graph?.dependentsOf ? graph : buildPrerequisiteGraph(graph);
  const sources = sourceSet instanceof Set ? [...sourceSet] : Array.isArray(sourceSet) ? sourceSet : [];

  const distances = new Map();
  const queue = [];

  for (const id of sources) {
    if (baseGraph.nodeMap.has(id) && !distances.has(id)) {
      distances.set(id, 0);
      queue.push(id);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    const dist = distances.get(current);
    for (const next of baseGraph.dependentsOf.get(current) || []) {
      if (!distances.has(next)) {
        distances.set(next, dist + 1);
        queue.push(next);
      }
    }
  }

  return distances;
}

/**
 * Returns unmet prerequisite ancestors of targetId in topological order.
 */
export function unmetAncestorsInOrder(graph, targetId, isUnderstood) {
  const ancestors = ancestorsOf(graph, targetId);
  const check = typeof isUnderstood === "function" ? isUnderstood : () => false;
  return ancestors.filter((id) => !check(id));
}

/**
 * Returns prerequisite edges whose source (from) is known and target (to) is not.
 */
export function boundaryEdges(graph, isKnown) {
  const baseGraph = graph?.edges ? graph : buildPrerequisiteGraph(graph);
  const { acyclicGraph } = detectCycles(baseGraph);
  const check = typeof isKnown === "function" ? isKnown : () => false;

  return acyclicGraph.edges.filter((edge) => Boolean(check(edge.from)) && !check(edge.to));
}
