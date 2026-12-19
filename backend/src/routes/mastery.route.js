import express from "express";
import { body, query } from "express-validator";
import { verifyToken } from "../middleware/auth.middleware.js";
import { validateRequest } from "../validator/auth.validator.js";
import {
    getConceptMasteryController,
    getFrontierController,
    getLatestAttemptsController,
    getTopicMasteryController,
    listMasteryController,
    postAssessmentController,
} from "../controllers/mastery.controller.js";

const router = express.Router();

const validateAssessment = [
    body("topic")
        .isString()
        .trim()
        .notEmpty()
        .withMessage("topic is required"),
    body("nodeId")
        .isString()
        .trim()
        .notEmpty()
        .withMessage("nodeId is required"),
    body("nodeTitle")
        .isString()
        .trim()
        .notEmpty()
        .withMessage("nodeTitle is required"),
    body("source")
        .isString()
        .isIn(["mcq", "test", "practice"])
        .withMessage("source must be mcq, test, or practice"),
    body("attemptId")
        .isString()
        .trim()
        .notEmpty()
        .withMessage("attemptId is required"),
    body("answers")
        .exists()
        .withMessage("answers is required"),
    body("meta")
        .optional({ values: "null" })
        .isObject()
        .withMessage("meta must be an object"),
    validateRequest,
];

const validateFrontierQuery = [
    query("topic")
        .isString()
        .trim()
        .notEmpty()
        .withMessage("topic query parameter is required"),
    validateRequest,
];

const validateAttemptsQuery = [
    query("topic")
        .isString()
        .trim()
        .notEmpty()
        .withMessage("topic query parameter is required"),
    query("nodeId")
        .isString()
        .trim()
        .notEmpty()
        .withMessage("nodeId query parameter is required"),
    validateRequest,
];

router.use(verifyToken);

router.post("/assessments", validateAssessment, postAssessmentController);
router.get("/attempts", validateAttemptsQuery, getLatestAttemptsController);
router.get("/", listMasteryController);
router.get("/topic/:topicKey", getTopicMasteryController);
router.get("/frontier", validateFrontierQuery, getFrontierController);
router.get("/concept/:conceptId", getConceptMasteryController);

export default router;
