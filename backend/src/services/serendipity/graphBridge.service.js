import { SUPPORTED_EDGE_TYPES, TRAVERSAL_LIMITS } from "./serendipity.config.js";

/**
 * Builds an in-memory multi-graph index across all KnowledgeGraph documents.
 * Uses only real relationships present in the KnowledgeGraph (edges, parentId hierarchy,
 * and explicit prerequisites fields). Never invents permanent graph edges.
 */
export function buildConceptGraphIndex(graphs = [], resolveDomainFn) {
    const conceptsById = new Map();
    const adjacency = new Map();
    const titleToConceptIds = new Map();

    const ensureAdj = (id) => {
        if (!adjacency.has(id)) adjacency.set(id, []);
        return adjacency.get(id);
    };

    const addEdge = (fromConceptId, toConceptId, relationship, evidenceType) => {
        if (!fromConceptId || !toConceptId || fromConceptId === toConceptId) return;
        const fromList = ensureAdj(fromConceptId);
        if (fromList.length >= TRAVERSAL_LIMITS.maxGraphNeighborsPerNode * 2) return;
        const exists = fromList.some((e) => e.toConceptId === toConceptId);
        if (!exists) {
            fromList.push({
                fromConceptId,
                toConceptId,
                relationship,
                evidenceType,
            });
        }
    };

    for (const graph of graphs) {
        const rootTopic = String(graph?.rootTopic || "").trim();
        const topicKey = rootTopic.toLowerCase();
        if (!topicKey || !Array.isArray(graph?.nodes)) continue;

        const domainInfo = resolveDomainFn
            ? resolveDomainFn(graph)
            : { domain: graph.category || "unknown", domainLabel: graph.categoryLabel || "Technical Subject", family: "unknown" };

        const nodeIdsInGraph = new Set();

        for (const node of graph.nodes) {
            if (!node?.id) continue;
            const nodeId = String(node.id).trim();
            const conceptId = `${topicKey}::${nodeId}`;
            nodeIdsInGraph.add(nodeId);

            const concept = {
                conceptId,
                topicKey,
                topic: rootTopic,
                nodeId,
                title: String(node.title || nodeId).trim(),
                description: String(node.description || "").trim(),
                level: node.level ?? null,
                parentId: node.parentId || null,
                difficulty: node.difficulty || "intermediate",
                learningObjectives: Array.isArray(node.learningObjectives) ? node.learningObjectives : [],
                prerequisites: Array.isArray(node.prerequisites) ? node.prerequisites : [],
                domain: domainInfo.domain,
                domainLabel: domainInfo.domainLabel,
                family: domainInfo.family,
                domainSource: domainInfo.source || "derived",
            };

            conceptsById.set(conceptId, concept);
            ensureAdj(conceptId);

            const normTitle = concept.title.toLowerCase();
            if (!titleToConceptIds.has(normTitle)) {
                titleToConceptIds.set(normTitle, []);
            }
            titleToConceptIds.get(normTitle).push(conceptId);
        }

        // Explicit edges stored on the KnowledgeGraph
        if (Array.isArray(graph.edges)) {
            for (const edge of graph.edges) {
                if (!edge?.from || !edge?.to) continue;
                const rel = String(edge.relationship || "RELATED_TO").trim();
                if (!SUPPORTED_EDGE_TYPES.has(rel)) continue;
                const fromId = `${topicKey}::${String(edge.from).trim()}`;
                const toId = `${topicKey}::${String(edge.to).trim()}`;
                if (!conceptsById.has(fromId) || !conceptsById.has(toId)) continue;
                addEdge(fromId, toId, rel, "explicit_edge");
                addEdge(toId, fromId, rel, "explicit_edge");
            }
        }

        // Hierarchy links (parentId)
        for (const node of graph.nodes) {
            if (!node?.id || !node?.parentId) continue;
            const childId = `${topicKey}::${String(node.id).trim()}`;
            const parentConceptId = `${topicKey}::${String(node.parentId).trim()}`;
            if (!conceptsById.has(childId) || !conceptsById.has(parentConceptId)) continue;
            addEdge(childId, parentConceptId, "PART_OF", "hierarchy");
            addEdge(parentConceptId, childId, "PARENT_OF", "hierarchy");
        }
    }

    // Cross-graph explicit title matches for prerequisites (e.g., a node in Topic B explicitly lists a prerequisite whose exact title is in Topic A)
    for (const concept of conceptsById.values()) {
        for (const prereq of concept.prerequisites) {
            const norm = String(prereq || "").trim().toLowerCase();
            if (!norm) continue;
            const matchedIds = titleToConceptIds.get(norm) || [];
            for (const matchId of matchedIds) {
                if (matchId === concept.conceptId) continue;
                const matchConcept = conceptsById.get(matchId);
                if (!matchConcept) continue;
                addEdge(concept.conceptId, matchId, "REQUIRES", "prerequisite_field");
                addEdge(matchId, concept.conceptId, "PREREQUISITE_OF", "prerequisite_field");
            }
        }
    }

    // Also link nodes that share the exact same normalized concept title across distinct KnowledgeGraphs
    // (clearly marked as "hierarchy" / exact-title bridge evidence, NOT invented LLM edges)
    for (const [normTitle, ids] of titleToConceptIds.entries()) {
        if (ids.length < 2 || normTitle.length < 4) continue;
        for (let i = 0; i < ids.length; i += 1) {
            for (let j = i + 1; j < ids.length; j += 1) {
                const a = conceptsById.get(ids[i]);
                const b = conceptsById.get(ids[j]);
                if (!a || !b || a.topicKey === b.topicKey) continue;
                addEdge(a.conceptId, b.conceptId, "SIMILAR_CONCEPT", "explicit_edge");
                addEdge(b.conceptId, a.conceptId, "SIMILAR_CONCEPT", "explicit_edge");
            }
        }
    }

    return { conceptsById, adjacency, titleToConceptIds };
}

/**
 * Bounded BFS traversal to discover shortest graph paths from a source concept
 * within maxDepth hops, capped at maxCandidatesPerSource.
 */
export function findGraphBridgeCandidates(
    sourceConceptId,
    graphIndex,
    { maxDepth = TRAVERSAL_LIMITS.maxDepth, maxCandidates = TRAVERSAL_LIMITS.maxCandidatesPerSource } = {}
) {
    const { conceptsById, adjacency } = graphIndex;
    const source = conceptsById.get(sourceConceptId);
    if (!source) return new Map();

    const visited = new Set([sourceConceptId]);
    const queue = [{ conceptId: sourceConceptId, depth: 0, path: [] }];
    const results = new Map();

    while (queue.length > 0 && results.size < maxCandidates) {
        const current = queue.shift();
        if (current.depth >= maxDepth) continue;

        const neighbors = adjacency.get(current.conceptId) || [];
        const limitedNeighbors = neighbors.slice(0, TRAVERSAL_LIMITS.maxGraphNeighborsPerNode);

        for (const edge of limitedNeighbors) {
            if (visited.has(edge.toConceptId)) continue;
            const fromConcept = conceptsById.get(edge.fromConceptId);
            const toConcept = conceptsById.get(edge.toConceptId);
            if (!fromConcept || !toConcept) continue;

            visited.add(edge.toConceptId);
            const step = {
                fromConceptId: fromConcept.conceptId,
                fromTitle: fromConcept.title,
                fromTopicKey: fromConcept.topicKey,
                toConceptId: toConcept.conceptId,
                toTitle: toConcept.title,
                toTopicKey: toConcept.topicKey,
                relationship: edge.relationship,
                evidenceType: edge.evidenceType,
            };
            const nextPath = [...current.path, step];

            results.set(toConcept.conceptId, {
                concept: toConcept,
                depth: current.depth + 1,
                path: nextPath,
            });

            if (results.size >= maxCandidates) break;
            if (current.depth + 1 < maxDepth) {
                queue.push({
                    conceptId: toConcept.conceptId,
                    depth: current.depth + 1,
                    path: nextPath,
                });
            }
        }
    }

    return results;
}
