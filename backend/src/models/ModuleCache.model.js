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
    mode: {
      type: String,
      enum: ["general", "academic"],
      default: "general",
    },
    category: {
      type: String,
      default: "other_technical",
    },
    schemaVersion: {
      type: Number,
      default: 2,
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

moduleCacheSchema.index(
  { topicKey: 1, nodeTitleKey: 1, mode: 1 },
  { unique: true }
);

export default mongoose.model("ModuleCache", moduleCacheSchema);
