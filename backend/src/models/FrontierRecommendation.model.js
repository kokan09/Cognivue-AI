import mongoose from "mongoose";

const recommendationItemSchema = new mongoose.Schema(
  {
    nodeId: { type: String, required: true, trim: true },
    zone: { type: String, required: true },
    rank: { type: Number, required: true },
    score: { type: Number, required: true },
    parts: { type: mongoose.Schema.Types.Mixed, default: {} },
    reason: { type: String, default: "" },
  },
  { _id: false }
);

const frontierRecommendationSchema = new mongoose.Schema(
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
    mode: {
      type: String,
      enum: ["general", "academic"],
      default: "general",
    },
    scope: {
      type: String,
      enum: ["subject", "unit", "chapter", "concept"],
      default: "subject",
    },
    configVersion: {
      type: String,
      required: true,
    },
    generatedAt: {
      type: Date,
      default: Date.now,
    },
    followedNodeIds: {
      type: [String],
      default: [],
    },
    items: {
      type: [recommendationItemSchema],
      default: [],
    },
  },
  { timestamps: true }
);

frontierRecommendationSchema.index({ userId: 1, topicKey: 1, generatedAt: -1 });

export default mongoose.model(
  "FrontierRecommendation",
  frontierRecommendationSchema
);
