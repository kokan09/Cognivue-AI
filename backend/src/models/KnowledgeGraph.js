import mongoose from "mongoose";

const knowledgeGraphSchema = new mongoose.Schema(
  {
    rootTopic: {
      type: String,
      required: true,
      trim: true,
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
    category: {
      type: String,
      default: "other_technical",
    },
    categoryLabel: {
      type: String,
      default: "Technical Subject",
    },
    schemaVersion: {
      type: Number,
      default: 2,
    },
    classification: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },

    nodes: [
      {
        id: {
          type: String,
          required: true,
        },
        title: {
          type: String,
          required: true,
        },
        description: String,
        level: Number,
        parentId: {
          type: String,
          default: null,
        },
        difficulty: {
          type: String,
          enum: ["beginner", "intermediate", "advanced"],
          default: "intermediate",
        },
        category: {
          type: String,
          default: "",
        },
        learningObjectives: [
          {
            type: String,
          },
        ],
        prerequisites: [
          {
            type: String,
          },
        ],
      },
    ],

    edges: [
      {
        from: String,
        to: String,
        relationship: String,
      },
    ],
  },
  {
    timestamps: true,
  }
);

knowledgeGraphSchema.index({ rootTopic: 1, mode: 1, scope: 1 }, { unique: true });

export default mongoose.model("KnowledgeGraph", knowledgeGraphSchema);
