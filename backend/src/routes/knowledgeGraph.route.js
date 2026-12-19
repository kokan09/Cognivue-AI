import express from "express";
import {
  createGraph,
  createNodeModules,
  createSingleNodeModule,
  expandGraphController,
} from "../controllers/knowledgeGraph.controller.js";

// Route /api/knowledge-graph
const router = express.Router();

router.post("/generate", createGraph);
router.post("/expand", expandGraphController);
router.post("/modules/generate", createNodeModules);
router.post("/modules/generate-one", createSingleNodeModule);

export default router;
