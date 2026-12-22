import express from "express";
import { body, param, query } from "express-validator";
import { verifyToken } from "../middleware/auth.middleware.js";
import { validateRequest } from "../validator/auth.validator.js";
import {
  getExplainController,
  getMapController,
  getNextController,
  getPathController,
  getSummaryController,
  postFlagEdgeController,
  postReviewEdgeController,
} from "../controllers/frontier.controller.js";

const router = express.Router();

const validateTopicQuery = [
  query("topic").isString().trim().notEmpty().withMessage("topic is required"),
  query("mode").optional().isIn(["general", "academic"]),
  query("scope").optional().isIn(["subject", "unit", "chapter", "concept"]),
  validateRequest,
];

const validateNextQuery = [
  ...validateTopicQuery.slice(0, -1),
  query("limit").optional().isInt({ min: 1, max: 20 }),
  validateRequest,
];

const validatePathQuery = [
  ...validateTopicQuery.slice(0, -1),
  query("target").isString().trim().notEmpty().withMessage("target nodeId is required"),
  validateRequest,
];

const validateExplain = [
  param("nodeId").isString().trim().notEmpty().withMessage("nodeId is required"),
  ...validateTopicQuery,
];

const validateEdgeReview = [
  body("topic").isString().trim().notEmpty(),
  body("mode").optional().isIn(["general", "academic"]),
  body("scope").optional().isIn(["subject", "unit", "chapter", "concept"]),
  body("from").isString().trim().notEmpty(),
  body("to").isString().trim().notEmpty(),
  body("status").isIn(["accepted", "rejected"]),
  body("note").optional().isString(),
  validateRequest,
];

const validateEdgeFlag = [
  body("topic").isString().trim().notEmpty(),
  body("mode").optional().isIn(["general", "academic"]),
  body("scope").optional().isIn(["subject", "unit", "chapter", "concept"]),
  body("from").isString().trim().notEmpty(),
  body("to").isString().trim().notEmpty(),
  validateRequest,
];

router.use(verifyToken);

router.get("/map", validateTopicQuery, getMapController);
router.get("/next", validateNextQuery, getNextController);
router.get("/path", validatePathQuery, getPathController);
router.get("/explain/:nodeId", validateExplain, getExplainController);
router.get("/summary", validateTopicQuery, getSummaryController);
router.post("/edges/review", validateEdgeReview, postReviewEdgeController);
router.post("/edges/flag", validateEdgeFlag, postFlagEdgeController);

export default router;
