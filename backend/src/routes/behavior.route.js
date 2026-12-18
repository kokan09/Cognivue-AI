import express from "express";
import { body } from "express-validator";
import { verifyToken } from "../middleware/auth.middleware.js";
import { validateRequest } from "../validator/auth.validator.js";
import {
    BEHAVIOR_EVENT_TYPES,
    MODULE_TYPES,
} from "../models/BehaviorEvent.model.js";
import {
    postEventsController,
    getProgressController,
    getSummaryController,
    postSaveController,
    deleteSaveController,
    getSavedController,
} from "../controllers/behavior.controller.js";

const router = express.Router();

// Simple in-memory per-user rate limiter (no external packages)
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 120;
const rateBuckets = new Map();

function rateLimitPerUser(req, res, next) {
    const key = String(req.user?._id || req.ip);
    const now = Date.now();

    if (rateBuckets.size > 1000) {
        for (const [bucketKey, bucket] of rateBuckets.entries()) {
            if (now >= bucket.resetAt) {
                rateBuckets.delete(bucketKey);
            }
        }
    }

    let bucket = rateBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
        bucket = { count: 0, resetAt: now + RATE_WINDOW_MS };
        rateBuckets.set(key, bucket);
    }

    bucket.count += 1;
    if (bucket.count > RATE_MAX_REQUESTS) {
        return res.status(429).json({
            success: false,
            message: "Too many requests, please try again shortly",
        });
    }

    next();
}

const validateEventsBatch = [
    body("events")
        .isArray({ min: 1, max: 100 })
        .withMessage("events must be an array with 1 to 100 items"),
    body("events.*.type")
        .isString()
        .isIn(BEHAVIOR_EVENT_TYPES)
        .withMessage("Invalid behavior event type"),
    body("events.*.durationMs")
        .optional({ values: "null" })
        .isFloat({ min: 0 })
        .withMessage("durationMs must be a non-negative number"),
    body("events.*.moduleType")
        .optional({ values: "null" })
        .isIn(MODULE_TYPES)
        .withMessage("Invalid moduleType"),
    body("events.*.topic")
        .optional({ values: "null" })
        .isString()
        .withMessage("topic must be a string"),
    body("events.*.nodeId")
        .optional({ values: "null" })
        .isString()
        .withMessage("nodeId must be a string"),
    body("events.*.nodeTitle")
        .optional({ values: "null" })
        .isString()
        .withMessage("nodeTitle must be a string"),
    body("events.*.sessionId")
        .optional({ values: "null" })
        .isString()
        .withMessage("sessionId must be a string"),
    body("events.*.clientTs")
        .optional({ values: "null" })
        .isISO8601()
        .withMessage("clientTs must be a valid ISO-8601 date"),
    validateRequest,
];

const validateSaveBody = [
    body("topic")
        .isString()
        .trim()
        .notEmpty()
        .withMessage("topic is required"),
    body("nodeId")
        .optional({ values: "null" })
        .isString()
        .withMessage("nodeId must be a string or null"),
    body("nodeTitle")
        .optional({ values: "null" })
        .isString()
        .withMessage("nodeTitle must be a string"),
    validateRequest,
];

const validateUnsaveBody = [
    body("topic")
        .isString()
        .trim()
        .notEmpty()
        .withMessage("topic is required"),
    body("nodeId")
        .optional({ values: "null" })
        .isString()
        .withMessage("nodeId must be a string or null"),
    validateRequest,
];

router.use(verifyToken);
router.use(rateLimitPerUser);

router.post("/events", validateEventsBatch, postEventsController);
router.get("/progress", getProgressController);
router.get("/summary", getSummaryController);
router.post("/save", validateSaveBody, postSaveController);
router.delete("/save", validateUnsaveBody, deleteSaveController);
router.get("/saved", getSavedController);

export default router;
