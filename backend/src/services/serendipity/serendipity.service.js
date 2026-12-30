import mongoose from "mongoose";
import KnowledgeGraph from "../../models/KnowledgeGraph.js";
import BehaviorEvent from "../../models/BehaviorEvent.model.js";
import ConceptMastery from "../../models/ConceptMastery.model.js";
import CuriosityState from "../../models/CuriosityState.model.js";
import SerendipityDiscovery from "../../models/SerendipityDiscovery.model.js";
import SerendipityFeedback, { FEEDBACK_ACTIONS } from "../../models/SerendipityFeedback.model.js";
import { TRAVERSAL_LIMITS } from "./serendipity.config.js";
import { resolveGraphDomain, computeDomainDistance } from "./domainDistance.service.js";
import { buildConceptGraphIndex, findGraphBridgeCandidates } from "./graphBridge.service.js";
import { buildTfIdfIndex, compareConceptVectors } from "./semanticDiscovery.service.js";
import { scoreSerendipityCandidate } from "./serendipityScoring.service.js";
import { generateDiscoveryExplanation } from "./discoveryExplanation.service.js";

function toObjectId(userId) {
    if (!userId) return userId;
    if (userId instanceof mongoose.Types.ObjectId) return userId;
    if (mongoose.Types.ObjectId.isValid(userId)) {
        return new mongoose.Types.ObjectId(userId);
    }
    return userId;
}

function makeDiscoveryKey(sourceConceptId, targetConceptId) {
    return `${sourceConceptId}==> ${targetConceptId}`.replace(/\s+/g, "");
}

function sanitizeDiscovery(doc) {
    if (!doc) return null;
    return {
        _id: doc._id,
        discoveryKey: doc.discoveryKey,
        sourceConceptId: doc.sourceConceptId,
        sourceTopicKey: doc.sourceTopicKey,
        sourceTopic: doc.sourceTopic,
        sourceNodeId: doc.sourceNodeId,
        sourceTitle: doc.sourceTitle,
        sourceDomain: doc.sourceDomain,
        sourceDomainLabel: doc.sourceDomainLabel,
        targetConceptId: doc.targetConceptId,
        targetTopicKey: doc.targetTopicKey,
        targetTopic: doc.targetTopic,
        targetNodeId: doc.targetNodeId,
        targetTitle: doc.targetTitle,
        targetDomain: doc.targetDomain,
        targetDomainLabel: doc.targetDomainLabel,
        domainDistance: doc.domainDistance,
        domainRelation: doc.domainRelation,
        connectionType: doc.connectionType,
        graphPath: Array.isArray(doc.graphPath) ? doc.graphPath : [],
        intermediateConcepts: Array.isArray(doc.intermediateConcepts) ? doc.intermediateConcepts : [],
        semanticSimilarity: doc.semanticSimilarity,
        sharedTerms: Array.isArray(doc.sharedTerms) ? doc.sharedTerms : [],
        embeddingMethod: doc.embeddingMethod || "tfidf_concept_vector",
        scoreBreakdown: doc.scoreBreakdown || {},
        serendipityScore: doc.serendipityScore,
        classification: doc.classification,
        evidenceQuality: doc.evidenceQuality,
        prerequisiteGap: Array.isArray(doc.prerequisiteGap) ? doc.prerequisiteGap : [],
        explanation: doc.explanation || "",
        explanationSource: doc.explanationSource || "template_fallback",
        reasons: Array.isArray(doc.reasons) ? doc.reasons : [],
        status: doc.status || "active",
        feedbackValue: doc.feedbackValue ?? null,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
    };
}

/**
 * Loads optional learner context signals safely. Never fails the engine if a
 * secondary module has no records for the learner.
 */
async function loadLearnerContext(userId, deps = {}) {
    const ownerId = toObjectId(userId);
    const EventModel = deps.BehaviorEvent || BehaviorEvent;
    const MasteryModel = deps.ConceptMastery || ConceptMastery;
    const CuriosityModel = deps.CuriosityState || CuriosityState;
    const FeedbackModel = deps.SerendipityFeedback || SerendipityFeedback;

    const [events, masteries, curiosities, feedbacks] = await Promise.all([
        EventModel.find({ userId: ownerId })
            .sort({ clientTs: -1, createdAt: -1 })
            .limit(400)
            .select("topic nodeId nodeTitle type clientTs createdAt")
            .lean()
            .catch(() => []),
        MasteryModel.find({ userId: ownerId })
            .select("conceptId topicKey nodeId m state")
            .lean()
            .catch(() => []),
        CuriosityModel.find({ userId: ownerId })
            .select("topicKey nodeId curiosityScore state insufficientData")
            .lean()
            .catch(() => []),
        FeedbackModel.find({ userId: ownerId })
            .select("targetConceptId discoveryKey action")
            .lean()
            .catch(() => []),
    ]);

    const visitsByConcept = new Map();
    const recentConceptIds = [];
    const seenRecent = new Set();

    for (const ev of events) {
        if (!ev?.topic || !ev?.nodeId) continue;
        const conceptId = `${String(ev.topic).trim().toLowerCase()}::${String(ev.nodeId).trim()}`;
        visitsByConcept.set(conceptId, (visitsByConcept.get(conceptId) || 0) + 1);
        if (!seenRecent.has(conceptId)) {
            seenRecent.add(conceptId);
            recentConceptIds.push(conceptId);
        }
    }

    const masteryByConcept = new Map();
    for (const m of masteries) {
        if (m?.conceptId) {
            masteryByConcept.set(m.conceptId, m);
        }
    }

    const curiosityByConcept = new Map();
    for (const c of curiosities) {
        if (!c?.topicKey || !c?.nodeId || c.nodeId === "__topic__") continue;
        const conceptId = `${c.topicKey}::${c.nodeId}`;
        if (!c.insufficientData && Number.isFinite(c.curiosityScore)) {
            curiosityByConcept.set(conceptId, c);
        }
    }

    const dismissedTargets = new Set();
    const knownTargets = new Set();
    for (const fb of feedbacks) {
        if (fb.action === "dismissed") dismissedTargets.add(fb.targetConceptId);
        if (fb.action === "known") knownTargets.add(fb.targetConceptId);
    }

    return {
        visitsByConcept,
        recentConceptIds,
        masteryByConcept,
        curiosityByConcept,
        dismissedTargets,
        knownTargets,
    };
}

/**
 * Computes candidate discoveries for one source concept across the full graph + TF-IDF index.
 */
async function evaluateSourceConcept(
    sourceConceptId,
    graphIndex,
    tfidfIndex,
    learnerCtx,
    options = {}
) {
    const source = graphIndex.conceptsById.get(sourceConceptId);
    if (!source) return [];

    const sourceVector = tfidfIndex.get(sourceConceptId);
    const graphMatches = findGraphBridgeCandidates(sourceConceptId, graphIndex, {
        maxDepth: options.maxDepth ?? TRAVERSAL_LIMITS.maxDepth,
        maxCandidates: options.maxCandidates ?? TRAVERSAL_LIMITS.maxCandidatesPerSource,
    });

    const sourceCuriosityRec = learnerCtx.curiosityByConcept.get(sourceConceptId);
    const sourceCuriosityScore = sourceCuriosityRec ? sourceCuriosityRec.curiosityScore : null;

    const scoredCandidates = [];
    const seenTargets = new Set([sourceConceptId]);

    for (const [targetConceptId, target] of graphIndex.conceptsById.entries()) {
        if (seenTargets.has(targetConceptId)) continue;
        seenTargets.add(targetConceptId);

        const isDismissed = learnerCtx.dismissedTargets.has(targetConceptId);
        const isKnown = learnerCtx.knownTargets.has(targetConceptId);
        if (isDismissed && !options.includeDismissed) continue;

        const domainInfo = computeDomainDistance(source, target);
        const graphMatch = graphMatches.get(targetConceptId) || null;
        const targetVector = tfidfIndex.get(targetConceptId);
        const semantic = compareConceptVectors(sourceVector, targetVector);

        const targetVisits = learnerCtx.visitsByConcept.get(targetConceptId) || 0;
        const scored = scoreSerendipityCandidate({
            source,
            target,
            domainInfo,
            semantic,
            graphMatch,
            learnerContext: {
                sourceCuriosityScore,
                targetVisits,
                isDismissed,
                isKnown,
                masteryByConcept: learnerCtx.masteryByConcept,
            },
        });

        if (scored.rejected) continue;
        if (scored.classification === "INSUFFICIENT_EVIDENCE" && !options.includeInsufficient) continue;

        const intermediateConcepts =
            graphMatch && graphMatch.path.length > 1
                ? graphMatch.path.slice(0, -1).map((step) => step.toTitle || step.toConceptId)
                : [];

        scoredCandidates.push({
            discoveryKey: makeDiscoveryKey(sourceConceptId, targetConceptId),
            sourceConceptId: source.conceptId,
            sourceTopicKey: source.topicKey,
            sourceTopic: source.topic,
            sourceNodeId: source.nodeId,
            sourceTitle: source.title,
            sourceDomain: source.domain,
            sourceDomainLabel: source.domainLabel,
            targetConceptId: target.conceptId,
            targetTopicKey: target.topicKey,
            targetTopic: target.topic,
            targetNodeId: target.nodeId,
            targetTitle: target.title,
            targetDomain: target.domain,
            targetDomainLabel: target.domainLabel,
            domainDistance: domainInfo.distance,
            domainRelation: domainInfo.relation,
            connectionType: scored.connectionType,
            graphPath: graphMatch ? graphMatch.path : [],
            intermediateConcepts,
            semanticSimilarity: semantic.similarity,
            sharedTerms: semantic.sharedTerms,
            embeddingMethod: semantic.embeddingMethod,
            scoreBreakdown: scored.scoreBreakdown,
            serendipityScore: scored.serendipityScore,
            classification: scored.classification,
            evidenceQuality: scored.evidenceQuality,
            prerequisiteGap: scored.prerequisiteGap,
            reasons: scored.reasons,
            _source: source,
            _target: target,
        });
    }

    // Rank: cross-domain & distant prioritized ahead of same-domain, then by score
    const classOrder = {
        DISTANT_CONNECTION: 3,
        CROSS_DOMAIN_CONNECTION: 2,
        NEARBY_CONNECTION: 1,
        INSUFFICIENT_EVIDENCE: 0,
    };

    scoredCandidates.sort((a, b) => {
        const scoreDiff = b.serendipityScore - a.serendipityScore;
        if (Math.abs(scoreDiff) > 4) return scoreDiff;
        const classDiff = (classOrder[b.classification] || 0) - (classOrder[a.classification] || 0);
        if (classDiff !== 0) return classDiff;
        return scoreDiff;
    });

    return scoredCandidates;
}

/**
 * Generates and persists personalized cross-domain discoveries for the authenticated learner.
 */
export async function getPersonalizedDiscoveries(userId, options = {}) {
    const ownerId = toObjectId(userId);
    const deps = options.deps || {};
    const GraphModel = deps.KnowledgeGraph || KnowledgeGraph;
    const DiscoveryModel = deps.SerendipityDiscovery || SerendipityDiscovery;
    const limit = Math.min(24, Math.max(1, Number(options.limit) || TRAVERSAL_LIMITS.maxFinalRecommendations));

    const [graphs, learnerCtx] = await Promise.all([
        GraphModel.find({}).lean(),
        loadLearnerContext(ownerId, deps),
    ]);

    if (!graphs.length) {
        return {
            discoveries: [],
            summary: { total: 0, distant: 0, crossDomain: 0, nearby: 0, embeddingMethod: "tfidf_concept_vector" },
        };
    }

    const graphIndex = buildConceptGraphIndex(graphs, resolveGraphDomain);
    const tfidfIndex = buildTfIdfIndex([...graphIndex.conceptsById.values()]);

    // Select seed concepts: prefer learner's recent/curious concepts present in KnowledgeGraphs
    let seedConceptIds = [];
    for (const cid of learnerCtx.recentConceptIds) {
        if (graphIndex.conceptsById.has(cid) && !seedConceptIds.includes(cid)) {
            seedConceptIds.push(cid);
            if (seedConceptIds.length >= 6) break;
        }
    }
    if (seedConceptIds.length === 0) {
        for (const cid of learnerCtx.curiosityByConcept.keys()) {
            if (graphIndex.conceptsById.has(cid) && !seedConceptIds.includes(cid)) {
                seedConceptIds.push(cid);
                if (seedConceptIds.length >= 6) break;
            }
        }
    }
    // Cold-start fallback: pick diverse top-level concepts across different domains
    if (seedConceptIds.length === 0) {
        const seenDomains = new Set();
        for (const concept of graphIndex.conceptsById.values()) {
            if (!seenDomains.has(concept.domain)) {
                seenDomains.add(concept.domain);
                seedConceptIds.push(concept.conceptId);
                if (seedConceptIds.length >= 5) break;
            }
        }
    }

    const candidatePool = [];
    const seenTargetKeys = new Set();

    for (const seedId of seedConceptIds) {
        const candidates = await evaluateSourceConcept(
            seedId,
            graphIndex,
            tfidfIndex,
            learnerCtx,
            options
        );
        // Take top 4 diverse targets per seed concept
        let added = 0;
        for (const cand of candidates) {
            if (seenTargetKeys.has(cand.targetConceptId)) continue;
            seenTargetKeys.add(cand.targetConceptId);
            candidatePool.push(cand);
            added += 1;
            if (added >= 4) break;
        }
    }

    candidatePool.sort((a, b) => b.serendipityScore - a.serendipityScore);
    const topCandidates = candidatePool.slice(0, limit);

    // Generate explanations (deterministic fallback + optional Ollama) and persist idempotently
    const persisted = [];
    for (const cand of topCandidates) {
        const { _source, _target, ...persistable } = cand;
        const exp = await generateDiscoveryExplanation(
            {
                source: _source,
                target: _target,
                connectionType: cand.connectionType,
                graphPath: cand.graphPath,
                sharedTerms: cand.sharedTerms,
                domainRelation: cand.domainRelation,
                prerequisiteGap: cand.prerequisiteGap,
            },
            { useOllama: Boolean(options.useOllama), llmClient: options.llmClient }
        );

        const existing = await DiscoveryModel.findOne({
            userId: ownerId,
            discoveryKey: cand.discoveryKey,
        }).lean();

        const status = existing?.status || "active";
        const feedbackValue = existing?.feedbackValue ?? null;

        const saved = await DiscoveryModel.findOneAndUpdate(
            { userId: ownerId, discoveryKey: cand.discoveryKey },
            {
                $set: {
                    ...persistable,
                    userId: ownerId,
                    explanation: exp.explanation,
                    explanationSource: exp.explanationSource,
                },
                $setOnInsert: {
                    status,
                    feedbackValue,
                },
            },
            { upsert: true, new: true }
        ).lean();

        persisted.push(sanitizeDiscovery(saved));
    }

    const summary = {
        total: persisted.length,
        distant: persisted.filter((d) => d.classification === "DISTANT_CONNECTION").length,
        crossDomain: persisted.filter((d) => d.classification === "CROSS_DOMAIN_CONNECTION").length,
        nearby: persisted.filter((d) => d.classification === "NEARBY_CONNECTION").length,
        embeddingMethod: "tfidf_concept_vector",
        seedCount: seedConceptIds.length,
    };

    return { discoveries: persisted, summary };
}

/**
 * Discovers cross-domain connections for a specific conceptId ("topicKey::nodeId").
 */
export async function getConceptDiscoveries(userId, conceptId, options = {}) {
    const raw = String(conceptId ?? "").trim();
    if (!raw.includes("::")) {
        const err = new Error("Invalid conceptId format; expected topicKey::nodeId");
        err.statusCode = 400;
        throw err;
    }

    const [topicPart, ...rest] = raw.split("::");
    const normalizedConceptId = `${topicPart.trim().toLowerCase()}::${rest.join("::").trim()}`;
    const ownerId = toObjectId(userId);
    const deps = options.deps || {};
    const GraphModel = deps.KnowledgeGraph || KnowledgeGraph;
    const DiscoveryModel = deps.SerendipityDiscovery || SerendipityDiscovery;
    const limit = Math.min(20, Math.max(1, Number(options.limit) || 8));

    const [graphs, learnerCtx] = await Promise.all([
        GraphModel.find({}).lean(),
        loadLearnerContext(ownerId, deps),
    ]);

    const graphIndex = buildConceptGraphIndex(graphs, resolveGraphDomain);
    if (!graphIndex.conceptsById.has(normalizedConceptId)) {
        return null;
    }

    const tfidfIndex = buildTfIdfIndex([...graphIndex.conceptsById.values()]);
    const candidates = await evaluateSourceConcept(
        normalizedConceptId,
        graphIndex,
        tfidfIndex,
        learnerCtx,
        options
    );

    const top = candidates.slice(0, limit);
    const discoveries = [];

    for (const cand of top) {
        const { _source, _target, ...persistable } = cand;
        const exp = await generateDiscoveryExplanation(
            {
                source: _source,
                target: _target,
                connectionType: cand.connectionType,
                graphPath: cand.graphPath,
                sharedTerms: cand.sharedTerms,
                domainRelation: cand.domainRelation,
                prerequisiteGap: cand.prerequisiteGap,
            },
            { useOllama: Boolean(options.useOllama), llmClient: options.llmClient }
        );

        const saved = await DiscoveryModel.findOneAndUpdate(
            { userId: ownerId, discoveryKey: cand.discoveryKey },
            {
                $set: {
                    ...persistable,
                    userId: ownerId,
                    explanation: exp.explanation,
                    explanationSource: exp.explanationSource,
                },
                $setOnInsert: { status: "active", feedbackValue: null },
            },
            { upsert: true, new: true }
        ).lean();

        discoveries.push(sanitizeDiscovery(saved));
    }

    return {
        sourceConceptId: normalizedConceptId,
        discoveries,
    };
}

/**
 * Fetches a single discovery strictly scoped to the authenticated learner.
 */
export async function getDiscoveryById(userId, discoveryId, options = {}) {
    if (!mongoose.Types.ObjectId.isValid(discoveryId)) {
        const err = new Error("Invalid discoveryId");
        err.statusCode = 400;
        throw err;
    }
    const deps = options.deps || {};
    const DiscoveryModel = deps.SerendipityDiscovery || SerendipityDiscovery;
    const doc = await DiscoveryModel.findOne({
        _id: toObjectId(discoveryId),
        userId: toObjectId(userId),
    }).lean();
    return sanitizeDiscovery(doc);
}

/**
 * Returns the authenticated learner's discovery history.
 */
export async function getDiscoveryHistory(userId, options = {}) {
    const deps = options.deps || {};
    const DiscoveryModel = deps.SerendipityDiscovery || SerendipityDiscovery;
    const query = { userId: toObjectId(userId) };
    if (options.status) query.status = String(options.status).trim();
    const limit = Math.min(50, Math.max(1, Number(options.limit) || 25));

    const docs = await DiscoveryModel.find(query)
        .sort({ updatedAt: -1 })
        .limit(limit)
        .lean();

    return {
        history: docs.map(sanitizeDiscovery),
        total: docs.length,
    };
}

/**
 * Records explicit learner feedback/action on a discovery owned by req.user._id.
 */
export async function submitDiscoveryFeedback(userId, payload = {}, options = {}) {
    const ownerId = toObjectId(userId);
    const { discoveryId, action, note = "" } = payload;

    if (!discoveryId || !mongoose.Types.ObjectId.isValid(discoveryId)) {
        const err = new Error("Valid discoveryId is required");
        err.statusCode = 400;
        throw err;
    }
    if (!FEEDBACK_ACTIONS.includes(action)) {
        const err = new Error(`Invalid feedback action; allowed: ${FEEDBACK_ACTIONS.join(", ")}`);
        err.statusCode = 400;
        throw err;
    }

    const deps = options.deps || {};
    const DiscoveryModel = deps.SerendipityDiscovery || SerendipityDiscovery;
    const FeedbackModel = deps.SerendipityFeedback || SerendipityFeedback;

    const discovery = await DiscoveryModel.findOne({
        _id: toObjectId(discoveryId),
        userId: ownerId,
    });

    if (!discovery) {
        const err = new Error("Discovery not found");
        err.statusCode = 404;
        throw err;
    }

    if (action === "useful" || action === "not_useful") {
        discovery.feedbackValue = action;
    } else {
        discovery.status = action;
    }
    await discovery.save();

    await FeedbackModel.create({
        userId: ownerId,
        discoveryId: discovery._id,
        discoveryKey: discovery.discoveryKey,
        targetConceptId: discovery.targetConceptId,
        action,
        note: String(note || "").slice(0, 400),
    });

    return sanitizeDiscovery(discovery.toObject());
}
