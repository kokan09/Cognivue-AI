import express from "express";
import {createGraph, createNodeModules,} from "../controllers/knowledgeGraph.controller.js";


//Route /api/knowledge-graph
const router = express.Router();

router.post("/generate", createGraph);
router.post("/modules/generate", createNodeModules);

router.post("/generate", createGraph);

export default router;