import mongoose from "mongoose";

export const DISCOVERY_CLASSIFICATIONS = [
    "NEARBY_CONNECTION",
    "CROSS_DOMAIN_CONNECTION",
    "DISTANT_CONNECTION",
    "INSUFFICIENT_EVIDENCE",
];

export const DISCOVERY_STATUSES = [
    "active",
    "explored",
    "saved",
    "known",
    "dismissed",
];

export const EVIDENCE_QUALITY_LABELS = [
    "none",
    "low",
    "medium",
    "high",
];

const graphPathStepSchema = new mongoose.Schema(
    {
        fromConceptId: { type: String, required: true, trim: true },
        fromTitle: { type: String, default: "" },
        fromTopicKey: { type: String, default: "" },
        toConceptId: { type: String, required: true, trim: true },
        toTitle: { type: String, default: "" },
        toTopicKey: { type: String, default: "" },
        relationship: { type: String, required: true, trim: true },
        evidenceType: {
            type: String,
            enum: ["explicit_edge", "hierarchy", "prerequisite_field", "semantic_bridge"],
            default: "explicit_edge",
        },
    },
    { _id: false }
);

const scoreBreakdownSchema = new mongoose.Schema(
    {
        relevance: { type: Number, default: 0 },
        graphBridge: { type: Number, default: 0 },
        semanticConnection: { type: Number, default: 0 },
        domainNovelty: { type: Number, default: 0 },
        exposureNovelty: { type: Number, default: 0 },
        accessibility: { type: Number, default: null },
        weightedTotal: { type: Number, default: 0 },
    },
    { _id: false }
);

/**
 * Stores personalized Cross-Domain Serendipity Model (CDSM) discoveries per learner.
 * Avoids duplicating full KnowledgeGraph node documents; stores references + evidence snapshots.
 */
const serendipityDiscoverySchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        discoveryKey: {
            type: String,
            required: true,
            trim: true,
        },
        sourceConceptId: {
            type: String,
            required: true,
            trim: true,
        },
        sourceTopicKey: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        sourceTopic: {
            type: String,
            trim: true,
            default: "",
        },
        sourceNodeId: {
            type: String,
            required: true,
            trim: true,
        },
        sourceTitle: {
            type: String,
            trim: true,
            default: "",
        },
        sourceDomain: {
            type: String,
            trim: true,
            default: "unknown",
        },
        sourceDomainLabel: {
            type: String,
            trim: true,
            default: "Unknown Domain",
        },
        targetConceptId: {
            type: String,
            required: true,
            trim: true,
        },
        targetTopicKey: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        targetTopic: {
            type: String,
            trim: true,
            default: "",
        },
        targetNodeId: {
            type: String,
            required: true,
            trim: true,
        },
        targetTitle: {
            type: String,
            trim: true,
            default: "",
        },
        targetDomain: {
            type: String,
            trim: true,
            default: "unknown",
        },
        targetDomainLabel: {
            type: String,
            trim: true,
            default: "Unknown Domain",
        },
        domainDistance: {
            type: Number,
            min: 0,
            max: 1,
            default: 0,
        },
        domainRelation: {
            type: String,
            enum: ["same", "nearby", "cross_domain", "distant"],
            default: "same",
        },
        connectionType: {
            type: String,
            enum: ["graph_path", "semantic_candidate", "hybrid"],
            default: "semantic_candidate",
        },
        graphPath: {
            type: [graphPathStepSchema],
            default: [],
        },
        intermediateConcepts: {
            type: [String],
            default: [],
        },
        semanticSimilarity: {
            type: Number,
            min: 0,
            max: 1,
            default: 0,
        },
        sharedTerms: {
            type: [String],
            default: [],
        },
        embeddingMethod: {
            type: String,
            default: "tfidf_concept_vector",
        },
        scoreBreakdown: {
            type: scoreBreakdownSchema,
            default: () => ({}),
        },
        serendipityScore: {
            type: Number,
            min: 0,
            max: 100,
            default: 0,
        },
        classification: {
            type: String,
            enum: DISCOVERY_CLASSIFICATIONS,
            default: "INSUFFICIENT_EVIDENCE",
        },
        evidenceQuality: {
            type: String,
            enum: EVIDENCE_QUALITY_LABELS,
            default: "low",
        },
        prerequisiteGap: {
            type: [String],
            default: [],
        },
        explanation: {
            type: String,
            default: "",
        },
        explanationSource: {
            type: String,
            enum: ["ollama_grounded", "template_fallback"],
            default: "template_fallback",
        },
        reasons: {
            type: [String],
            default: [],
        },
        status: {
            type: String,
            enum: DISCOVERY_STATUSES,
            default: "active",
        },
        feedbackValue: {
            type: String,
            enum: ["useful", "not_useful", null],
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

serendipityDiscoverySchema.index({ userId: 1, discoveryKey: 1 }, { unique: true });
serendipityDiscoverySchema.index({ userId: 1, status: 1, serendipityScore: -1 });
serendipityDiscoverySchema.index({ userId: 1, sourceConceptId: 1 });

export default mongoose.model("SerendipityDiscovery", serendipityDiscoverySchema);
