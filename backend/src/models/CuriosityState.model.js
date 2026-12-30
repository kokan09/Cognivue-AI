import mongoose from "mongoose";

export const CURIOSITY_STATES = [
    "INCREASING",
    "STABLE",
    "DECLINING",
    "DORMANT",
    "RESURFACING",
    "INSUFFICIENT_DATA",
    "NO_EVIDENCE",
];

const historyEntrySchema = new mongoose.Schema(
    {
        t: {
            type: Date,
            required: true,
        },
        fromState: {
            type: String,
            enum: CURIOSITY_STATES,
            default: null,
        },
        toState: {
            type: String,
            enum: CURIOSITY_STATES,
            required: true,
        },
        curiosityScore: {
            type: Number,
            default: null,
        },
        trend: {
            type: Number,
            default: null,
        },
        confidence: {
            type: Number,
            default: 0,
        },
        reason: {
            type: String,
            default: "",
        },
        transitionKey: {
            type: String,
            required: true,
        },
    },
    {
        _id: false,
    }
);

const evidenceSummarySchema = new mongoose.Schema(
    {
        totalEvents: { type: Number, default: 0 },
        qualifyingEvents: { type: Number, default: 0 },
        exploratoryEvents: { type: Number, default: 0 },
        engagementEvents: { type: Number, default: 0 },
        assessmentEvents: { type: Number, default: 0 },
        disengagementEvents: { type: Number, default: 0 },
        distinctActiveDays: { type: Number, default: 0 },
        shortTermActiveDays: { type: Number, default: 0 },
        hasEverBeenDormant: { type: Boolean, default: false },
        platformInactive: { type: Boolean, default: false },
        daysSinceExploratory: { type: Number, default: null },
        daysSinceAnyConceptActivity: { type: Number, default: null },
        daysSincePlatformActivity: { type: Number, default: null },
    },
    {
        _id: false,
    }
);

const curiosityStateSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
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
        curiosityScore: {
            type: Number,
            min: 0,
            max: 100,
            default: null,
        },
        shortTermIntensity: {
            type: Number,
            min: 0,
            default: 0,
        },
        mediumTermIntensity: {
            type: Number,
            min: 0,
            default: 0,
        },
        longTermIntensity: {
            type: Number,
            min: 0,
            default: 0,
        },
        curiosityTrend: {
            type: Number,
            min: -1,
            max: 1,
            default: null,
        },
        state: {
            type: String,
            enum: CURIOSITY_STATES,
            default: "NO_EVIDENCE",
        },
        previousState: {
            type: String,
            enum: CURIOSITY_STATES,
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
            default: "none",
        },
        insufficientData: {
            type: Boolean,
            default: true,
        },
        reasons: {
            type: [String],
            default: [],
        },
        lastExploratoryActivity: {
            type: Date,
            default: null,
        },
        lastMeaningfulActivity: {
            type: Date,
            default: null,
        },
        lastProcessedEventAt: {
            type: Date,
            default: null,
        },
        lastProcessedAt: {
            type: Date,
            default: null,
        },
        evidenceSummary: {
            type: evidenceSummarySchema,
            default: () => ({}),
        },
        history: {
            type: [historyEntrySchema],
            default: [],
        },
    },
    {
        timestamps: true,
    }
);

curiosityStateSchema.index({ userId: 1, topicKey: 1, nodeId: 1 }, { unique: true });
curiosityStateSchema.index({ userId: 1, state: 1 });
curiosityStateSchema.index({ userId: 1, topicKey: 1, updatedAt: -1 });

export default mongoose.model("CuriosityState", curiosityStateSchema);
