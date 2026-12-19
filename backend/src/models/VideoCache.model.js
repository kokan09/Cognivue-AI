import mongoose from "mongoose";

const cachedVideoItemSchema = new mongoose.Schema(
  {
    videoId: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    channelTitle: { type: String, default: "YouTube Educator" },
    channelId: { type: String, default: "" },
    publishedAt: { type: Date, default: null },
    duration: { type: String, default: "" },
    thumbnail: { type: String, default: "" },
    videoUrl: { type: String, required: true },
    relevanceScore: { type: Number, default: 0 },
  },
  { _id: false }
);

const videoCacheSchema = new mongoose.Schema(
  {
    cacheKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    topicKey: { type: String, trim: true, lowercase: true, default: "" },
    conceptKey: { type: String, trim: true, lowercase: true, default: "" },
    query: { type: String, required: true, trim: true },
    provider: {
      type: String,
      enum: ["youtube_api", "youtube_public", "none"],
      default: "youtube_public",
    },
    cacheVersion: { type: Number, default: 2 },
    fetchedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    videos: {
      type: [cachedVideoItemSchema],
      default: [],
    },
  },
  { timestamps: true }
);

videoCacheSchema.index({ expiresAt: 1 });

export default mongoose.model("VideoCache", videoCacheSchema);
