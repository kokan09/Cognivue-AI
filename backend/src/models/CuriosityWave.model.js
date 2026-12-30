import mongoose from "mongoose";

export const WAVE_STATES = [
    "EMERGING",
    "ACCELERATING",
    "PEAK",
    "STABILIZING",
    "DECLINING",
    "STEADY",
    "INSUFFICIENT_DATA",
    "SUPPRESSED",
];

const relatedConceptSchema = new mongoose.Schema(
    {
        conceptId: { type: String, required: true, trim: true },
        topicKey: { type: String, required: true, trim: true, lowercase: true },
        nodeId: { type: String, required: true, trim: true },
        nodeTitle: { type: String, trim: true, default: "" },
        relationship: { type: String, trim: true, default: "related" },
        waveState: { type: String, enum: WAVE_STATES, default: "INSUFFICIENT_DATA" },
        normalizedInterest: { type: Number, default: null },
        growthRate: { type: Number, default: null },
        coGrowing: { type: Boolean, default: false },
    },
    { _id: false }
);

const waveHistoryEntrySchema = new mongoose.Schema(
    {
        t: { type: Date, required: true },
        bucket: { type: String, required: true, trim: true },
        fromState: { type: String, enum: WAVE_STATES, default: null },
        toState: { type: String, enum: WAVE_STATES, required: true },
        intensity: { type: Number, min: 0, max: 100, default: 0 },
        normalizedInterest: { type: Number, default: null },
        smoothedActivity: { type: Number, default: null },
        anomalyScore: { type: Number, default: null },
        growthRate: { type: Number, default: null },
        confidence: { type: Number, min: 0, max: 1, default: 0 },
        reason: { type: String, default: "" },
        transitionKey: { type: String, required: true },
    },
    { _id: false }
);

/**
 * Stores detected collective curiosity wave state per concept and bucket granularity.
 * Privacy invariant: contains ONLY aggregated, anonymized population-level metrics.
 */
const curiosityWaveSchema = new mongoose.Schema(
    {
        conceptId: {
            type: String,
            required: true,
            trim: true,
        },
        topicKey: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        topic: {
            type: String,
            trim: true,
            default: "",
        },
        nodeId: {
            type: String,
            required: true,
            trim: true,
        },
        nodeTitle: {
            type: String,
            trim: true,
            default: "",
        },
        bucketType: {
            type: String,
            enum: ["daily", "weekly"],
            default: "weekly",
        },
        waveState: {
            type: String,
            enum: WAVE_STATES,
            default: "INSUFFICIENT_DATA",
        },
        previousState: {
            type: String,
            enum: WAVE_STATES,
            default: null,
        },
        intensity: {
            type: Number,
            min: 0,
            max: 100,
            default: 0,
        },
        currentInterest: {
            type: Number,
            min: 0,
            max: 100,
            default: null,
        },
        smoothedActivity: {
            type: Number,
            min: 0,
            max: 100,
            default: null,
        },
        baseline: {
            type: Number,
            min: 0,
            max: 100,
            default: null,
        },
        baselineMad: {
            type: Number,
            min: 0,
            default: null,
        },
        anomalyScore: {
            type: Number,
            default: null,
        },
        burstScore: {
            type: Number,
            min: 0,
            max: 100,
            default: 0,
        },
        growthRate: {
            type: Number,
            default: null,
        },
        confidence: {
            type: Number,
            min: 0,
            max: 1,
            default: 0,
        },
        confidenceLabel: {
            type: String,
            enum: ["none", "insufficient", "low", "medium", "high"],
            default: "insufficient",
        },
        uniqueLearners: {
            type: Number,
            min: 0,
            default: null,
        },
        activePopulation: {
            type: Number,
            min: 0,
            default: null,
        },
        suppressed: {
            type: Boolean,
            default: false,
        },
        isHistoricallyPopular: {
            type: Boolean,
            default: false,
        },
        detectedAt: {
            type: Date,
            default: null,
        },
        peakAt: {
            type: Date,
            default: null,
        },
        lastBucket: {
            type: String,
            default: null,
        },
        lastUpdatedAt: {
            type: Date,
            default: null,
        },
        reasons: {
            type: [String],
            default: [],
        },
        relatedConcepts: {
            type: [relatedConceptSchema],
            default: [],
        },
        history: {
            type: [waveHistoryEntrySchema],
            default: [],
        },
    },
    {
        timestamps: true,
    }
);

curiosityWaveSchema.index({ conceptId: 1, bucketType: 1 }, { unique: true });
curiosityWaveSchema.index({ bucketType: 1, waveState: 1, intensity: -1 });
curiosityWaveSchema.index({ topicKey: 1, bucketType: 1, waveState: 1 });

export default mongoose.model("CuriosityWave", curiosityWaveSchema);
