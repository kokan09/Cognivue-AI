import mongoose from "mongoose";

const savedItemSchema = new mongoose.Schema(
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
            default: null,
        },
        nodeTitle: {
            type: String,
            trim: true,
        },
    },
    {
        timestamps: true,
    }
);

savedItemSchema.index({ userId: 1, topic: 1, nodeId: 1 }, { unique: true });

export default mongoose.model("SavedItem", savedItemSchema);
