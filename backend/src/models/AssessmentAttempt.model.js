import mongoose from "mongoose";

const assessmentItemSchema = new mongoose.Schema(
    {
        questionId: {
            type: String,
            trim: true,
        },
        difficulty: {
            type: String,
            enum: ["easy", "medium", "hard"],
            default: "medium",
        },
        correct: {
            type: Boolean,
            required: true,
        },
        conceptIds: {
            type: [String],
            default: [],
        },
    },
    {
        _id: false,
    }
);

const assessmentAttemptSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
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
        nodeId: {
            type: String,
            required: true,
            trim: true,
        },
        attemptId: {
            type: String,
            required: true,
            trim: true,
        },
        source: {
            type: String,
            required: true,
            enum: ["mcq", "test", "practice"],
        },
        items: {
            type: [assessmentItemSchema],
            default: [],
        },
        score: {
            type: Number,
            required: true,
            min: 0,
            max: 100,
        },
        meta: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },
        attemptNumber: {
            type: Number,
            min: 1,
            default: 1,
        },
        attemptedAt: {
            type: Date,
            default: Date.now,
        },
    },
    {
        timestamps: true,
    }
);

assessmentAttemptSchema.index({ userId: 1, attemptId: 1 }, { unique: true });
assessmentAttemptSchema.index({ userId: 1, conceptId: 1, attemptedAt: 1 });

export default mongoose.model("AssessmentAttempt", assessmentAttemptSchema);
