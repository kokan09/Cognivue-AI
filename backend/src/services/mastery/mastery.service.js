import mongoose from "mongoose";
import ConceptMastery from "../../models/ConceptMastery.model.js";
import KnowledgeGraph from "../../models/KnowledgeGraph.js";
import {
    classify,
    confidence,
    confidenceLabel,
    decay,
    applyUpdate,
    explain,
    frontier,
} from "./mastery.math.js";

const ASSESSMENT_TYPES = new Set(["diagnostic", "mcq", "test", "practice", "pow"]);

function escapeRegex(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toObjectId(userId) {
    if (!userId) return userId;
    if (userId instanceof mongoose.Types.ObjectId) return userId;
    if (mongoose.Types.ObjectId.isValid(userId)) {
        return new mongoose.Types.ObjectId(userId);
    }
    return userId;
}

export function makeConceptId(topic, nodeId) {
    const topicKey = String(topic ?? "").trim().toLowerCase();
    const cleanNodeId = String(nodeId ?? "").trim();
    if (!topicKey || !cleanNodeId) {
        const err = new Error("topic and nodeId are required to build conceptId");
        err.statusCode = 400;
        throw err;
    }
    return `${topicKey}::${cleanNodeId}`;
}

export function parseConceptId(conceptId) {
    const raw = String(conceptId ?? "").trim();
    const sepIndex = raw.indexOf("::");
    if (sepIndex <= 0 || sepIndex + 2 >= raw.length) {
        const err = new Error("Invalid conceptId format; expected topicKey::nodeId");
        err.statusCode = 400;
        throw err;
    }
    const topicKey = raw.slice(0, sepIndex).trim().toLowerCase();
    const nodeId = raw.slice(sepIndex + 2).trim();
    if (!topicKey || !nodeId) {
        const err = new Error("Invalid conceptId format; expected topicKey::nodeId");
        err.statusCode = 400;
        throw err;
    }
    return { topicKey, nodeId, conceptId: `${topicKey}::${nodeId}` };
}

function applyLazyDecay(doc, now) {
    if (!doc) {
        return {
            m: null,
            E: 0,
            c: 0,
            peakM: null,
            state: "not_assessed",
            confidenceLabel: "none",
            needsReview: false,
            needsConfirmation: false,
            lastWasSurprise: false,
            insufficientData: true,
        };
    }

    const decayed = decay(doc.m, doc.E, doc.peakM, doc.lastActivity, now);
    const c = confidence(decayed.E);
    const state = classify(decayed.m, c, decayed.E);
    const label = confidenceLabel(c);

    return {
        m: decayed.m,
        E: decayed.E,
        c,
        peakM: doc.peakM ?? null,
        state,
        confidenceLabel: label,
        needsReview: Boolean(doc.needsReview),
        needsConfirmation: Boolean(doc.needsConfirmation),
        lastWasSurprise: Boolean(doc.lastWasSurprise),
        insufficientData: Boolean(doc.insufficientData),
    };
}

function buildDefaultNote(event, updated) {
    if (updated.coldStart) return `cold start (${event.type})`;
    if (updated.needsConfirmation) return `${event.type} (slip guard)`;
    if (event.type === "beh") return "behaviour update";
    return `${event.type} update`;
}

export async function applyEvent(userId, conceptId, event = {}, options = {}) {
    const ownerId = toObjectId(userId);
    const parsed = parseConceptId(conceptId);
    const now = event.t
        ? new Date(event.t)
        : options.now
          ? new Date(options.now)
          : new Date();

    const deps = options.deps || {};
    const MasteryModel = deps.ConceptMastery || ConceptMastery;

    const existing = await MasteryModel.findOne({
        userId: ownerId,
        conceptId: parsed.conceptId,
    }).lean();

    const base = applyLazyDecay(existing, now);

    const updated = applyUpdate(
        {
            M: base.m,
            E: base.E,
            C: base.c,
            peakM: base.peakM,
            lastWasSurprise: base.lastWasSurprise,
            needsConfirmation: base.needsConfirmation,
            needsReview: base.needsReview,
        },
        event
    );

    const isAssessment = ASSESSMENT_TYPES.has(event.type);
    const insufficientData =
        event.insufficientData !== undefined
            ? Boolean(event.insufficientData)
            : isAssessment && updated.E > 0
              ? false
              : existing?.insufficientData ?? updated.E <= 0;

    const lastActivity = isAssessment
        ? now
        : existing?.lastActivity ?? now;

    const lastBehAt =
        event.type === "beh"
            ? event.latestEventAt
                ? new Date(event.latestEventAt)
                : now
            : existing?.lastBehAt ?? null;

    const historyEntry = {
        t: now,
        type: event.type,
        s: Number.isFinite(event.s) ? event.s : null,
        alpha: updated.alpha,
        m: updated.M,
        c: updated.C,
        note: typeof event.note === "string" && event.note.trim()
            ? event.note.trim()
            : buildDefaultNote(event, updated),
    };

    await MasteryModel.updateOne(
        { userId: ownerId, conceptId: parsed.conceptId },
        {
            $set: {
                userId: ownerId,
                conceptId: parsed.conceptId,
                topicKey: parsed.topicKey,
                nodeId: parsed.nodeId,
                m: updated.M,
                peakM: updated.peakM,
                E: updated.E,
                c: updated.C,
                state: updated.state,
                confidenceLabel: updated.confidenceLabel,
                lastActivity,
                lastUpdated: now,
                lastWasSurprise: updated.lastWasSurprise,
                needsReview: updated.needsReview,
                needsConfirmation: updated.needsConfirmation,
                insufficientData,
                lastBehAt,
            },
            $push: {
                history: historyEntry,
            },
        },
        { upsert: true }
    );

    const record = {
        m: updated.M,
        c: updated.C,
        E: updated.E,
        state: updated.state,
        confidenceLabel: updated.confidenceLabel,
        needsReview: updated.needsReview,
        needsConfirmation: updated.needsConfirmation,
        lastWasSurprise: updated.lastWasSurprise,
        insufficientData,
    };

    return {
        conceptId: parsed.conceptId,
        topicKey: parsed.topicKey,
        nodeId: parsed.nodeId,
        m: updated.M,
        c: updated.C,
        state: updated.state,
        confidenceLabel: updated.confidenceLabel,
        needsReview: updated.needsReview,
        needsConfirmation: updated.needsConfirmation,
        insufficientData,
        explanation: explain(record),
    };
}

export async function listConcepts(userId, { topic } = {}, options = {}) {
    const ownerId = toObjectId(userId);
    const now = options.now ? new Date(options.now) : new Date();
    const deps = options.deps || {};
    const MasteryModel = deps.ConceptMastery || ConceptMastery;

    const query = { userId: ownerId };
    if (typeof topic === "string" && topic.trim()) {
        query.topicKey = topic.trim().toLowerCase();
    }

    const docs = await MasteryModel.find(query).lean();

    return docs.map((doc) => {
        const view = applyLazyDecay(doc, now);
        return {
            conceptId: doc.conceptId,
            topicKey: doc.topicKey,
            nodeId: doc.nodeId,
            m: view.m,
            c: view.c,
            E: view.E,
            state: view.state,
            confidenceLabel: view.confidenceLabel,
            needsReview: view.needsReview,
            needsConfirmation: view.needsConfirmation,
            insufficientData: view.insufficientData,
            lastActivity: doc.lastActivity ?? null,
            lastUpdated: doc.lastUpdated ?? null,
            explanation: explain(view),
        };
    });
}

export async function getConceptDetail(userId, conceptId, options = {}) {
    const ownerId = toObjectId(userId);
    const parsed = parseConceptId(conceptId);
    const now = options.now ? new Date(options.now) : new Date();
    const deps = options.deps || {};
    const MasteryModel = deps.ConceptMastery || ConceptMastery;

    const doc = await MasteryModel.findOne({
        userId: ownerId,
        conceptId: parsed.conceptId,
    }).lean();

    if (!doc) {
        return null;
    }

    const view = applyLazyDecay(doc, now);
    return {
        conceptId: doc.conceptId,
        topicKey: doc.topicKey,
        nodeId: doc.nodeId,
        m: view.m,
        c: view.c,
        E: view.E,
        peakM: view.peakM,
        state: view.state,
        confidenceLabel: view.confidenceLabel,
        needsReview: view.needsReview,
        needsConfirmation: view.needsConfirmation,
        lastWasSurprise: view.lastWasSurprise,
        insufficientData: view.insufficientData,
        lastActivity: doc.lastActivity ?? null,
        lastUpdated: doc.lastUpdated ?? null,
        lastBehAt: doc.lastBehAt ?? null,
        history: Array.isArray(doc.history) ? doc.history : [],
        explanation: explain(view),
    };
}

function buildPrereqMap(graph, topicKey) {
    const prereqMap = {};
    const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
    const nodeIds = new Set(nodes.map((n) => n.id));
    // Root topic nodes (parentId === null or level === 0) are structural headers,
    // not assessable concepts, so they must not block level-1 concepts in the frontier.
    const rootNodeIds = new Set(
        nodes.filter((n) => n.parentId === null || n.level === 0).map((n) => n.id)
    );

    for (const node of nodes) {
        const cid = `${topicKey}::${node.id}`;
        const set = new Set();
        if (Array.isArray(node.prerequisites)) {
            for (const pid of node.prerequisites) {
                if (nodeIds.has(pid) && !rootNodeIds.has(pid)) set.add(`${topicKey}::${pid}`);
            }
        }
        prereqMap[cid] = [...set];
    }

    const edges = Array.isArray(graph?.edges) ? graph.edges : [];
    for (const edge of edges) {
        if (edge?.relationship !== "prerequisite" && edge?.relationship !== "PREREQUISITE_OF") continue;
        if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) continue;
        if (rootNodeIds.has(edge.from)) continue;
        const target = `${topicKey}::${edge.to}`;
        const prereq = `${topicKey}::${edge.from}`;
        if (!prereqMap[target]) prereqMap[target] = [];
        if (!prereqMap[target].includes(prereq)) {
            prereqMap[target].push(prereq);
        }
    }

    return prereqMap;
}

export async function getTopicRollup(userId, topicKeyInput, options = {}) {
    const ownerId = toObjectId(userId);
    const topicKey = String(topicKeyInput ?? "").trim().toLowerCase();
    const now = options.now ? new Date(options.now) : new Date();
    const deps = options.deps || {};
    const MasteryModel = deps.ConceptMastery || ConceptMastery;
    const GraphModel = deps.KnowledgeGraph || KnowledgeGraph;

    const topicRegex = new RegExp(`^${escapeRegex(topicKey)}$`, "i");
    const [graph, docs] = await Promise.all([
        GraphModel.findOne({ rootTopic: topicRegex }).lean(),
        MasteryModel.find({ userId: ownerId, topicKey }).lean(),
    ]);

    const masteryByNode = new Map();
    for (const doc of docs) {
        const view = applyLazyDecay(doc, now);
        masteryByNode.set(doc.nodeId, { ...view, conceptId: doc.conceptId, nodeId: doc.nodeId });
    }

    const stateCounts = {
        not_assessed: 0,
        unexplored: 0,
        emerging: 0,
        developing: 0,
        mastered: 0,
    };

    const incrementState = (state) => {
        const key = state || "not_assessed";
        stateCounts[key] = (stateCounts[key] || 0) + 1;
    };

    const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];

    if (nodes.length === 0) {
        const assessed = [...masteryByNode.values()].filter(
            (v) => v.E > 0 && Number.isFinite(v.m)
        );
        for (const v of masteryByNode.values()) {
            incrementState(v.state);
        }
        const topicMastery =
            assessed.length > 0
                ? assessed.reduce((sum, v) => sum + v.m, 0) / assessed.length
                : null;

        return {
            topicKey,
            topicMastery,
            hasEvidence: assessed.length > 0,
            stateCounts,
            level1Concepts: [],
            conceptCount: masteryByNode.size,
        };
    }

    const nonRootNodes = nodes.filter((n) => n.parentId !== null && n.level !== 0);
    const level1Nodes = nonRootNodes.filter((n) => n.level === 1);
    const childrenByParent = new Map();

    for (const node of nonRootNodes) {
        if (!childrenByParent.has(node.parentId)) {
            childrenByParent.set(node.parentId, []);
        }
        childrenByParent.get(node.parentId).push(node);
    }

    for (const node of nonRootNodes) {
        const record = masteryByNode.get(node.id);
        incrementState(record ? record.state : "not_assessed");
    }

    const level1Concepts = level1Nodes.map((l1) => {
        const children = childrenByParent.get(l1.id) || [];
        const childRecords = children
            .map((child) => masteryByNode.get(child.id))
            .filter((r) => r && r.E > 0 && Number.isFinite(r.m));

        let m = null;
        let hasEvidence = false;
        if (childRecords.length > 0) {
            m = childRecords.reduce((sum, r) => sum + r.m, 0) / childRecords.length;
            hasEvidence = true;
        } else {
            const self = masteryByNode.get(l1.id);
            if (self && self.E > 0 && Number.isFinite(self.m)) {
                m = self.m;
                hasEvidence = true;
            }
        }

        const selfState = masteryByNode.get(l1.id)?.state;
        const state = hasEvidence
            ? selfState || classify(m, 0, 1)
            : "not_assessed";

        return {
            conceptId: `${topicKey}::${l1.id}`,
            nodeId: l1.id,
            title: l1.title,
            m,
            hasEvidence,
            assessedChildren: childRecords.length,
            totalChildren: children.length,
            state,
        };
    });

    const assessedLevel1 = level1Concepts.filter((c) => c.hasEvidence && Number.isFinite(c.m));
    const topicMastery =
        assessedLevel1.length > 0
            ? assessedLevel1.reduce((sum, c) => sum + c.m, 0) / assessedLevel1.length
            : null;

    return {
        topicKey,
        topicMastery,
        hasEvidence: assessedLevel1.length > 0,
        stateCounts,
        level1Concepts,
        conceptCount: nonRootNodes.length,
    };
}

export async function getFrontier(userId, topicInput, options = {}) {
    const ownerId = toObjectId(userId);
    const topicKey = String(topicInput ?? "").trim().toLowerCase();
    const now = options.now ? new Date(options.now) : new Date();
    const deps = options.deps || {};
    const MasteryModel = deps.ConceptMastery || ConceptMastery;
    const GraphModel = deps.KnowledgeGraph || KnowledgeGraph;

    const topicRegex = new RegExp(`^${escapeRegex(topicKey)}$`, "i");
    const [graph, docs] = await Promise.all([
        GraphModel.findOne({ rootTopic: topicRegex }).lean(),
        MasteryModel.find({ userId: ownerId, topicKey }).lean(),
    ]);

    if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) {
        return {
            topicKey,
            frontier: [],
        };
    }

    const masteryByConceptId = new Map();
    for (const doc of docs) {
        const view = applyLazyDecay(doc, now);
        masteryByConceptId.set(doc.conceptId, view);
    }

    const prereqMap = buildPrereqMap(graph, topicKey);
    const nonRootNodes = graph.nodes.filter((n) => n.parentId !== null && n.level !== 0);

    // Note: in frontier(), missing prerequisites are unsatisfied (equivalent to M = 0).
    // Returned items retain m: null when unassessed so missing evidence is never faked as 0.
    const concepts = nonRootNodes.map((node) => {
        const cid = `${topicKey}::${node.id}`;
        const view = masteryByConceptId.get(cid);
        return {
            conceptId: cid,
            topicKey,
            nodeId: node.id,
            title: node.title,
            level: node.level,
            parentId: node.parentId,
            prerequisites: prereqMap[cid] || [],
            m: view ? view.m : null,
            c: view ? view.c : 0,
            E: view ? view.E : 0,
            state: view ? view.state : "not_assessed",
            confidenceLabel: view ? view.confidenceLabel : "none",
            explanation: explain(view),
        };
    });

    return {
        topicKey,
        frontier: frontier(concepts, prereqMap),
    };
}
