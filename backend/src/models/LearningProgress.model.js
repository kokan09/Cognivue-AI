import mongoose from "mongoose";

const moduleStatSchema = new mongoose.Schema(
    {
        timeMs: {
            type: Number,
            default: 0,
        },
        visits: {
            type: Number,
            default: 0,
        },
        completed: {
            type: Boolean,
            default: false,
        },
    },
    {
        _id: false,
    }
);

const learningProgressSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        topic: {
            type: String,
            required: true,
            trim: true,
        },
        nodeId: {
            type: String,
            required: true,
            trim: true,
        },
        nodeTitle: {
            type: String,
            trim: true,
        },
        parentId: {
            type: String,
            default: null,
        },
        readingTimeMs: {
            type: Number,
            default: 0,
        },
        visits: {
            type: Number,
            default: 0,
        },
        skips: {
            type: Number,
            default: 0,
        },
        completionPct: {
            type: Number,
            default: 0,
            min: 0,
            max: 100,
        },
        moduleStats: {
            concepts: { type: moduleStatSchema, default: () => ({}) },
            video: { type: moduleStatSchema, default: () => ({}) },
            mcq: { type: moduleStatSchema, default: () => ({}) },
            test: { type: moduleStatSchema, default: () => ({}) },
            project: { type: moduleStatSchema, default: () => ({}) },
        },
        lastModuleType: {
            type: String,
            enum: ["concepts", "video", "mcq", "test", "project"],
        },
        lastVisitedAt: {
            type: Date,
        },
    },
    {
        timestamps: true,
    }
);

learningProgressSchema.index({ userId: 1, topic: 1, nodeId: 1 }, { unique: true });

export default mongoose.model("LearningProgress", learningProgressSchema);
