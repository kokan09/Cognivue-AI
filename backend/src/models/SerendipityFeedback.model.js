import mongoose from "mongoose";

export const FEEDBACK_ACTIONS = [
    "useful",
    "not_useful",
    "explored",
    "saved",
    "known",
    "dismissed",
];

/**
 * Records explicit learner actions/feedback on Cross-Domain Serendipity discoveries.
 * Strictly scoped to the authenticated learner.
 */
const serendipityFeedbackSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        discoveryId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "SerendipityDiscovery",
            required: true,
        },
        discoveryKey: {
            type: String,
            required: true,
            trim: true,
        },
        targetConceptId: {
            type: String,
            required: true,
            trim: true,
        },
        action: {
            type: String,
            enum: FEEDBACK_ACTIONS,
            required: true,
        },
        note: {
            type: String,
            trim: true,
            maxlength: 400,
            default: "",
        },
    },
    {
        timestamps: true,
    }
);

serendipityFeedbackSchema.index({ userId: 1, discoveryId: 1, action: 1 });
serendipityFeedbackSchema.index({ userId: 1, targetConceptId: 1, action: 1 });

export default mongoose.model("SerendipityFeedback", serendipityFeedbackSchema);
