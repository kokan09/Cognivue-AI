import express from "express";
import { verifyToken } from "../middleware/auth.middleware.js";
import {
    getConceptCuriosityController,
    getCuriosityHistoryController,
    getTopicCuriosityController,
    listCuriosityController,
} from "../controllers/curiosity.controller.js";

const router = express.Router();

// All endpoints enforce authentication; userId is always sourced strictly from req.user._id
router.use(verifyToken);

router.get("/", listCuriosityController);
router.get("/history", getCuriosityHistoryController);
router.get("/topic/:topicKey", getTopicCuriosityController);
router.get("/concept/:conceptId", getConceptCuriosityController);

export default router;
