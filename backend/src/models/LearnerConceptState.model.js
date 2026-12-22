import mongoose from "mongoose";

const learnerConceptStateSchema = new mongoose.Schema(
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
    model: {
      type: String,
      enum: ["BKT"],
      default: "BKT",
    },
    modelVersion: {
      type: String,
      default: "bkt-v1",
    },
    masteryProbability: {
      type: Number,
      min: 0,
      max: 1,
      required: true,
    },
    // Defined as 4 * p * (1 - p): 0 when certain (p=0 or p=1), 1 when maximally uncertain (p=0.5).
    uncertainty: {
      type: Number,
      min: 0,
      max: 1,
      default: 1,
    },
    attemptCount: {
      type: Number,
      min: 0,
      default: 0,
    },
    lastObservedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

learnerConceptStateSchema.index(
  { userId: 1, conceptId: 1, model: 1 },
  { unique: true }
);

export default mongoose.model("LearnerConceptState", learnerConceptStateSchema);
