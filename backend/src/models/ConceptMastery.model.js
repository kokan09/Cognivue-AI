import mongoose from "mongoose";

const historyEntrySchema = new mongoose.Schema(
    {
        t: {
            type: Date,
            required: true,
            default: Date.now,
        },
        type: {
            type: String,
            required: true,
            enum: ["diagnostic", "mcq", "test", "practice", "pow", "beh"],
        },
        s: {
            type: Number,
            default: null,
        },
        alpha: {
            type: Number,
            default: null,
        },
        m: {
            type: Number,
            default: null,
        },
        c: {
            type: Number,
            default: null,
        },
        note: {
            type: String,
            default: "",
        },
    },
    {
        _id: false,
    }
);

const conceptMasterySchema = new mongoose.Schema(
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
        m: {
            type: Number,
            min: 0,
            max: 100,
            default: null,
        },
        peakM: {
            type: Number,
            min: 0,
            max: 100,
            default: null,
        },
        E: {
            type: Number,
            min: 0,
            default: 0,
        },
        c: {
            type: Number,
            min: 0,
            max: 1,
            default: 0,
        },
        state: {
            type: String,
            default: "not_assessed",
        },
        confidenceLabel: {
            type: String,
            default: null,
        },
        lastActivity: {
            type: Date,
            default: null,
        },
        lastUpdated: {
            type: Date,
            default: null,
        },
        lastWasSurprise: {
            type: Boolean,
            default: false,
        },
        needsReview: {
            type: Boolean,
            default: false,
        },
        needsConfirmation: {
            type: Boolean,
            default: false,
        },
        insufficientData: {
            type: Boolean,
            default: true,
        },
        lastBehAt: {
            type: Date,
            default: null,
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

conceptMasterySchema.index({ userId: 1, conceptId: 1 }, { unique: true });

export default mongoose.model("ConceptMastery", conceptMasterySchema);
