import mongoose from "mongoose";

export const BUCKET_TYPES = ["daily", "weekly"];

/**
 * Stores strictly anonymized, population-level concept activity per time bucket.
 * Privacy invariant: NEVER store userId, sessionId, email, or raw event sequences here.
 */
const collectiveActivitySchema = new mongoose.Schema(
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
        timeBucket: {
            type: String,
            required: true,
            trim: true,
        },
        bucketType: {
            type: String,
            required: true,
            enum: BUCKET_TYPES,
            default: "weekly",
        },
        bucketStart: {
            type: Date,
            required: true,
        },
        // Suppressed (null) when below privacy cohort thresholds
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
        normalizedInterest: {
            type: Number,
            min: 0,
            max: 100,
            default: null,
        },
        exploratoryActivity: {
            type: Number,
            min: 0,
            default: 0,
        },
        engagementActivity: {
            type: Number,
            min: 0,
            default: 0,
        },
        assessmentActivity: {
            type: Number,
            min: 0,
            default: 0,
        },
        totalWeightedInterest: {
            type: Number,
            min: 0,
            default: 0,
        },
        growthRate: {
            type: Number,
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
        burstIntensity: {
            type: Number,
            min: 0,
            max: 100,
            default: 0,
        },
        suppressed: {
            type: Boolean,
            default: false,
        },
        // Internal privacy gate marker (never returned when suppressed)
        dataQuality: {
            type: String,
            enum: ["ok", "suppressed", "zero_population", "sparse"],
            default: "ok",
        },
    },
    {
        timestamps: true,
    }
);

collectiveActivitySchema.index(
    { topicKey: 1, nodeId: 1, bucketType: 1, timeBucket: 1 },
    { unique: true }
);
collectiveActivitySchema.index({ bucketType: 1, bucketStart: -1 });
collectiveActivitySchema.index({ conceptId: 1, bucketType: 1, bucketStart: 1 });

export default mongoose.model("CollectiveActivity", collectiveActivitySchema);
