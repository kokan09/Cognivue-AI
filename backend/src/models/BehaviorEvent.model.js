import mongoose from "mongoose";

export const BEHAVIOR_EVENT_TYPES = [
    "session_start",
    "session_end",
    "search",
    "topic_open",
    "topic_switch",
    "back_to_search",
    "concept_open",
    "concept_close",
    "module_view",
    "module_switch",
    "code_copy",
    "mcq_answer",
    "test_attempt",
    "hint_toggle",
    "solution_reveal",
    "project_step",
    "video_select",
    "save",
    "unsave",
    "skip",
    "revisit",
    "scroll_depth",
    "video_play",
    "video_pause",
    "video_seek",
    "video_end",
    "video_rate_change",
    "video_watch_summary",
    "attention_check",
    "mouse_check_shown",
    "mouse_check_passed",
    "mouse_check_failed",
    "click",
    "frontier_view",
    "frontier_click",
    "frontier_dismiss",
    "frontier_follow",
];

export const MODULE_TYPES = ["concepts", "video", "mcq", "test", "project"];

const behaviorEventSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        sessionId: {
            type: String,
            trim: true,
            index: true,
        },
        type: {
            type: String,
            required: true,
            enum: BEHAVIOR_EVENT_TYPES,
        },
        topic: {
            type: String,
            trim: true,
        },
        nodeId: {
            type: String,
            trim: true,
        },
        nodeTitle: {
            type: String,
            trim: true,
        },
        moduleType: {
            type: String,
            enum: MODULE_TYPES,
        },
        durationMs: {
            type: Number,
            default: 0,
        },
        value: {
            type: mongoose.Schema.Types.Mixed,
        },
        clientTs: {
            type: Date,
        },
    },
    {
        timestamps: true,
    }
);

behaviorEventSchema.index({ userId: 1, createdAt: -1 });
behaviorEventSchema.index({ userId: 1, topic: 1, type: 1 });

export default mongoose.model("BehaviorEvent", behaviorEventSchema);
