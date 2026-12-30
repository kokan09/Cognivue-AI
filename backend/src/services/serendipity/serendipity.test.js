import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { resolveGraphDomain, computeDomainDistance } from "./domainDistance.service.js";
import { buildConceptGraphIndex, findGraphBridgeCandidates } from "./graphBridge.service.js";
import { buildTfIdfIndex, compareConceptVectors } from "./semanticDiscovery.service.js";
import { scoreSerendipityCandidate } from "./serendipityScoring.service.js";
import {
    buildTemplateExplanation,
    generateDiscoveryExplanation,
    validateGroundedExplanation,
} from "./discoveryExplanation.service.js";
import {
    getConceptDiscoveries,
    getDiscoveryById,
    getDiscoveryHistory,
    getPersonalizedDiscoveries,
    submitDiscoveryFeedback,
} from "./serendipity.service.js";

function makeSampleGraphs() {
    return [
        {
            rootTopic: "Neural Networks",
            category: "advanced_cs",
            categoryLabel: "Artificial Intelligence",
            nodes: [
                {
                    id: "nn-opt",
                    title: "Gradient Optimization",
                    description: "Iterative optimization process minimizing loss across candidate parameter spaces using feedback signals.",
                    level: 1,
                    parentId: null,
                    prerequisites: ["Linear Algebra"],
                },
                {
                    id: "nn-backprop",
                    title: "Backpropagation",
                    description: "Propagating error gradients backwards through layered weights during training.",
                    level: 2,
                    parentId: "nn-opt",
                    prerequisites: ["Gradient Optimization"],
                },
                {
                    id: "nn-gd",
                    title: "Stochastic Gradient Descent",
                    description: "Iterative optimization process minimizing loss across parameter spaces with mini-batches.",
                    level: 2,
                    parentId: "nn-opt",
                    prerequisites: ["Gradient Optimization"],
                },
                {
                    id: "shared-bridge",
                    title: "Optimization",
                    description: "General optimization process balancing exploration and convergence over search spaces.",
                    level: 1,
                    parentId: null,
                    prerequisites: [],
                },
            ],
            edges: [
                { from: "nn-opt", to: "shared-bridge", relationship: "RELATED_TO" },
                { from: "nn-opt", to: "nn-backprop", relationship: "prerequisite" },
                { from: "nn-opt", to: "nn-gd", relationship: "prerequisite" },
            ],
        },
        {
            rootTopic: "Evolutionary Algorithms",
            category: "other_technical",
            categoryLabel: "Nature-Inspired Computing",
            nodes: [
                {
                    id: "ea-bridge",
                    title: "Optimization",
                    description: "Iterative optimization process exploring candidate solutions using selection and variation.",
                    level: 1,
                    parentId: null,
                    prerequisites: [],
                },
                {
                    id: "ea-ga",
                    title: "Genetic Algorithms",
                    description: "Population-based optimization exploring candidate solutions using mutation, crossover, and selection feedback.",
                    level: 2,
                    parentId: "ea-bridge",
                    prerequisites: ["Probability Basics"],
                },
            ],
            edges: [
                { from: "ea-bridge", to: "ea-ga", relationship: "prerequisite" },
            ],
        },
        {
            rootTopic: "Culinary History",
            category: "non_technical",
            categoryLabel: "Humanities",
            nodes: [
                {
                    id: "cul-bread",
                    title: "Sourdough Fermentation",
                    description: "Traditional yeast baking recipes using flour, water, salt, and oven crust temperatures.",
                    level: 1,
                    parentId: null,
                    prerequisites: [],
                },
            ],
            edges: [],
        },
    ];
}

function makeInMemoryDeps(graphs = makeSampleGraphs(), { events = [], masteries = [], curiosities = [], feedbacks = [] } = {}) {
    const discoveriesStore = [];
    const feedbackStore = [...feedbacks];

    const makeChain = (value) => ({
        sort: () => makeChain(value),
        limit: (n) => makeChain(Array.isArray(value) ? value.slice(0, n) : value),
        select: () => makeChain(value),
        lean: async () => value,
    });

    const matches = (doc, query = {}) =>
        Object.entries(query).every(([k, v]) => {
            if (v && typeof v === "object" && v instanceof mongoose.Types.ObjectId) {
                return String(doc[k]) === String(v);
            }
            return String(doc[k]) === String(v);
        });

    return {
        KnowledgeGraph: {
            find: () => makeChain(graphs),
        },
        BehaviorEvent: {
            find: (q) => makeChain(events.filter((e) => !q.userId || String(e.userId) === String(q.userId))),
        },
        ConceptMastery: {
            find: (q) => makeChain(masteries.filter((m) => !q.userId || String(m.userId) === String(q.userId))),
        },
        CuriosityState: {
            find: (q) => makeChain(curiosities.filter((c) => !q.userId || String(c.userId) === String(q.userId))),
        },
        SerendipityDiscovery: {
            find: (q) => makeChain(discoveriesStore.filter((d) => matches(d, q))),
            findOne: (q) => {
                const found = discoveriesStore.find((d) => matches(d, q)) || null;
                if (!found) {
                    return { lean: async () => null };
                }
                const wrapper = {
                    ...found,
                    save: async () => {
                        const idx = discoveriesStore.findIndex((d) => String(d._id) === String(found._id));
                        if (idx >= 0) discoveriesStore[idx] = { ...found, status: wrapper.status, feedbackValue: wrapper.feedbackValue };
                        return wrapper;
                    },
                    toObject: () => ({ ...found, status: wrapper.status, feedbackValue: wrapper.feedbackValue }),
                    lean: async () => ({ ...found }),
                };
                return wrapper;
            },
            findOneAndUpdate: (filter, update, opts = {}) => {
                let idx = discoveriesStore.findIndex((d) => matches(d, filter));
                if (idx === -1 && opts.upsert) {
                    const doc = {
                        _id: new mongoose.Types.ObjectId(),
                        ...(update.$setOnInsert || {}),
                        ...(update.$set || {}),
                        createdAt: new Date(),
                        updatedAt: new Date(),
                    };
                    discoveriesStore.push(doc);
                    return { lean: async () => ({ ...doc }) };
                }
                if (idx >= 0) {
                    discoveriesStore[idx] = {
                        ...discoveriesStore[idx],
                        ...(update.$set || {}),
                        updatedAt: new Date(),
                    };
                    return { lean: async () => ({ ...discoveriesStore[idx] }) };
                }
                return { lean: async () => null };
            },
            _store: discoveriesStore,
        },
        SerendipityFeedback: {
            find: (q) => makeChain(feedbackStore.filter((f) => matches(f, q))),
            create: async (doc) => {
                const saved = { _id: new mongoose.Types.ObjectId(), ...doc, createdAt: new Date() };
                feedbackStore.push(saved);
                return saved;
            },
            _store: feedbackStore,
        },
    };
}

describe("Cross-Domain Serendipity Model (CDSM)", () => {
    it("1. discovers a meaningful graph path across different domains", () => {
        const graphIndex = buildConceptGraphIndex(makeSampleGraphs(), resolveGraphDomain);
        const matches = findGraphBridgeCandidates("neural networks::nn-opt", graphIndex, { maxDepth: 3 });
        const bridgeTarget = matches.get("evolutionary algorithms::ea-ga");
        assert.ok(bridgeTarget, "Expected path to Genetic Algorithms via Optimization bridge");
        assert.ok(bridgeTarget.path.length >= 2);
    });

    it("2. discovers semantic similarity even without an explicit graph path", () => {
        const graphs = [
            {
                rootTopic: "Distributed Systems",
                category: "core_cs",
                nodes: [{ id: "ds-1", title: "Decentralized Coordination", description: "Autonomous agents coordinating consensus without central control." }],
                edges: [],
            },
            {
                rootTopic: "Swarm Intelligence",
                category: "other_technical",
                nodes: [{ id: "sw-1", title: "Ant Colony Optimization", description: "Autonomous agents coordinating collective consensus using local pheromone feedback." }],
                edges: [],
            },
        ];
        const graphIndex = buildConceptGraphIndex(graphs, resolveGraphDomain);
        const tfidf = buildTfIdfIndex([...graphIndex.conceptsById.values()]);
        const cmp = compareConceptVectors(
            tfidf.get("distributed systems::ds-1"),
            tfidf.get("swarm intelligence::sw-1")
        );
        assert.ok(cmp.similarity >= 0.15);
        assert.ok(cmp.sharedTerms.length >= 2);
    });

    it("3. rejects unrelated concepts with low semantic relevance and no graph path", () => {
        const graphIndex = buildConceptGraphIndex(makeSampleGraphs(), resolveGraphDomain);
        const tfidf = buildTfIdfIndex([...graphIndex.conceptsById.values()]);
        const source = graphIndex.conceptsById.get("neural networks::nn-opt");
        const target = graphIndex.conceptsById.get("culinary history::cul-bread");
        const semantic = compareConceptVectors(tfidf.get(source.conceptId), tfidf.get(target.conceptId));
        const domainInfo = computeDomainDistance(source, target);
        const result = scoreSerendipityCandidate({ source, target, domainInfo, semantic, graphMatch: null });
        assert.equal(result.rejected, true);
    });

    it("4. does not classify same-domain highly similar concepts as distant serendipity", () => {
        const graphIndex = buildConceptGraphIndex(makeSampleGraphs(), resolveGraphDomain);
        const tfidf = buildTfIdfIndex([...graphIndex.conceptsById.values()]);
        const source = graphIndex.conceptsById.get("neural networks::nn-opt");
        const target = graphIndex.conceptsById.get("neural networks::nn-gd");
        const semantic = compareConceptVectors(tfidf.get(source.conceptId), tfidf.get(target.conceptId));
        const domainInfo = computeDomainDistance(source, target);
        const result = scoreSerendipityCandidate({ source, target, domainInfo, semantic });
        assert.equal(domainInfo.relation, "same");
        assert.notEqual(result.classification, "DISTANT_CONNECTION");
        assert.notEqual(result.classification, "CROSS_DOMAIN_CONNECTION");
    });

    it("5. captures intermediate conceptual bridge nodes for distant connections", async () => {
        const userId = new mongoose.Types.ObjectId();
        const deps = makeInMemoryDeps();
        const res = await getConceptDiscoveries(userId, "neural networks::nn-opt", { deps });
        const ga = res.discoveries.find((d) => d.targetConceptId === "evolutionary algorithms::ea-ga");
        assert.ok(ga);
        assert.ok(ga.intermediateConcepts.length >= 1);
    });

    it("6. does not recommend a candidate repeatedly after being dismissed", async () => {
        const userId = new mongoose.Types.ObjectId();
        const deps = makeInMemoryDeps();
        const first = await getConceptDiscoveries(userId, "neural networks::nn-opt", { deps });
        const target = first.discoveries[0];
        assert.ok(target);
        await submitDiscoveryFeedback(userId, { discoveryId: target._id, action: "dismissed" }, { deps });
        const second = await getConceptDiscoveries(userId, "neural networks::nn-opt", { deps });
        assert.equal(
            second.discoveries.some((d) => d.targetConceptId === target.targetConceptId),
            false
        );
    });

    it("7. reduces exposure novelty for previously explored concepts", () => {
        const graphIndex = buildConceptGraphIndex(makeSampleGraphs(), resolveGraphDomain);
        const source = graphIndex.conceptsById.get("neural networks::nn-opt");
        const target = graphIndex.conceptsById.get("evolutionary algorithms::ea-ga");
        const domainInfo = computeDomainDistance(source, target);
        const semantic = { similarity: 0.4, sharedTerms: ["optimization", "feedback"] };

        const fresh = scoreSerendipityCandidate({ source, target, domainInfo, semantic, learnerContext: { targetVisits: 0 } });
        const visited = scoreSerendipityCandidate({ source, target, domainInfo, semantic, learnerContext: { targetVisits: 4 } });
        assert.ok(visited.scoreBreakdown.exposureNovelty < fresh.scoreBreakdown.exposureNovelty);
    });

    it("8. uses neutral relevance baseline when learner history is missing (no fabricated curiosity)", () => {
        const graphIndex = buildConceptGraphIndex(makeSampleGraphs(), resolveGraphDomain);
        const source = graphIndex.conceptsById.get("neural networks::nn-opt");
        const target = graphIndex.conceptsById.get("evolutionary algorithms::ea-ga");
        const domainInfo = computeDomainDistance(source, target);
        const semantic = { similarity: 0.4, sharedTerms: ["optimization"] };

        const result = scoreSerendipityCandidate({ source, target, domainInfo, semantic, learnerContext: {} });
        assert.ok(result.reasons.some((r) => r.includes("neutral relevance baseline")));
    });

    it("9. keeps accessibility null when mastery information is missing (never treats as 0)", () => {
        const graphIndex = buildConceptGraphIndex(makeSampleGraphs(), resolveGraphDomain);
        const source = graphIndex.conceptsById.get("neural networks::nn-opt");
        const target = graphIndex.conceptsById.get("evolutionary algorithms::ea-ga");
        const domainInfo = computeDomainDistance(source, target);
        const semantic = { similarity: 0.4, sharedTerms: ["optimization"] };

        const result = scoreSerendipityCandidate({ source, target, domainInfo, semantic, learnerContext: {} });
        assert.equal(result.scoreBreakdown.accessibility, null);
    });

    it("10. surfaces unmet prerequisites as a prerequisiteGap explanation", () => {
        const graphIndex = buildConceptGraphIndex(makeSampleGraphs(), resolveGraphDomain);
        const source = graphIndex.conceptsById.get("neural networks::nn-opt");
        const target = graphIndex.conceptsById.get("evolutionary algorithms::ea-ga");
        const domainInfo = computeDomainDistance(source, target);
        const semantic = { similarity: 0.4, sharedTerms: ["optimization"] };
        const masteryByConcept = new Map([["evolutionary algorithms::probability basics", { m: 22 }]]);

        const result = scoreSerendipityCandidate({
            source,
            target,
            domainInfo,
            semantic,
            learnerContext: { masteryByConcept },
        });
        assert.deepEqual(result.prerequisiteGap, ["Probability Basics"]);
    });

    it("11. rejects LLM explanations that invent unsupported graph edges", () => {
        const valid = validateGroundedExplanation(
            "This concept is explicitly linked in the knowledge graph via a direct graph edge.",
            { graphPath: [], connectionType: "semantic_candidate" }
        );
        assert.equal(valid, false);
    });

    it("12. falls back gracefully to deterministic template when Ollama fails", async () => {
        const failingClient = { invoke: async () => { throw new Error("Ollama offline"); } };
        const res = await generateDiscoveryExplanation(
            {
                source: { title: "Neural Networks", domainLabel: "AI" },
                target: { title: "Evolutionary Algorithms", domainLabel: "Nature Computing" },
                connectionType: "semantic_candidate",
                graphPath: [],
                sharedTerms: ["optimization"],
                domainRelation: "distant",
            },
            { useOllama: true, llmClient: failingClient }
        );
        assert.equal(res.explanationSource, "template_fallback");
        assert.ok(res.explanation.includes("Neural Networks"));
    });

    it("13. handles invalid concept IDs with a 400 error", async () => {
        const userId = new mongoose.Types.ObjectId();
        await assert.rejects(
            () => getConceptDiscoveries(userId, "not-a-valid-id", { deps: makeInMemoryDeps() }),
            (err) => err.statusCode === 400
        );
    });

    it("14. prevents a learner from accessing another learner's discovery history or record", async () => {
        const userA = new mongoose.Types.ObjectId();
        const userB = new mongoose.Types.ObjectId();
        const deps = makeInMemoryDeps();
        const created = await getPersonalizedDiscoveries(userA, { deps });
        assert.ok(created.discoveries.length > 0);
        const histB = await getDiscoveryHistory(userB, { deps });
        assert.equal(histB.total, 0);
        const leakAttempt = await getDiscoveryById(userB, created.discoveries[0]._id, { deps });
        assert.equal(leakAttempt, null);
    });

    it("15. controls duplicate discoveries via upsert discoveryKey", async () => {
        const userId = new mongoose.Types.ObjectId();
        const deps = makeInMemoryDeps();
        await getPersonalizedDiscoveries(userId, { deps });
        const countAfterFirst = deps.SerendipityDiscovery._store.length;
        await getPersonalizedDiscoveries(userId, { deps });
        assert.equal(deps.SerendipityDiscovery._store.length, countAfterFirst);
    });

    it("16. respects configured graph traversal depth and candidate caps", () => {
        const graphIndex = buildConceptGraphIndex(makeSampleGraphs(), resolveGraphDomain);
        const limited = findGraphBridgeCandidates("neural networks::nn-opt", graphIndex, { maxDepth: 1, maxCandidates: 2 });
        assert.ok(limited.size <= 2);
        for (const match of limited.values()) {
            assert.equal(match.depth, 1);
        }
    });

    it("17. ranks cross-domain candidates consistently ahead of same-domain noise", async () => {
        const userId = new mongoose.Types.ObjectId();
        const deps = makeInMemoryDeps();
        const res = await getConceptDiscoveries(userId, "neural networks::nn-opt", { deps });
        assert.ok(res.discoveries.length > 0);
        assert.notEqual(res.discoveries[0].domainRelation, "same");
    });

    it("18. generates template explanations grounded in actual shared terms", () => {
        const text = buildTemplateExplanation({
            source: { title: "Distributed Systems", domainLabel: "Core CS" },
            target: { title: "Ant Colony Optimization", domainLabel: "Applied Tech" },
            connectionType: "semantic_candidate",
            graphPath: [],
            sharedTerms: ["coordination", "feedback"],
            domainRelation: "distant",
        });
        assert.ok(text.includes("coordination"));
        assert.ok(text.includes("no direct Knowledge Graph edge"));
    });
});
