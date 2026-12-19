import mongoose from "mongoose";

const moduleCacheSchema = new mongoose.Schema(
    {
        topicKey: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        nodeId: {
            type: String,
            trim: true,
            default: null,
        },
        nodeTitleKey: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        modules: {
            type: mongoose.Schema.Types.Mixed,
            required: true,
        },
    },
    {
        timestamps: true,
    }
);

moduleCacheSchema.index({ topicKey: 1, nodeTitleKey: 1 }, { unique: true });

export default mongoose.model("ModuleCache", moduleCacheSchema);
