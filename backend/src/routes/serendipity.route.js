import express from "express";
import { verifyToken } from "../middleware/auth.middleware.js";
import {
    getConceptDiscoveriesController,
    getDiscoveryByIdController,
    getDiscoveryHistoryController,
    getRecommendationsController,
    submitFeedbackController,
} from "../controllers/serendipity.controller.js";

const router = express.Router();

// All serendipity endpoints enforce authentication; user identity comes strictly from req.user._id
router.use(verifyToken);

router.get("/recommendations", getRecommendationsController);
router.get("/concept/:conceptId", getConceptDiscoveriesController);
router.get("/discovery/:discoveryId", getDiscoveryByIdController);
router.get("/history", getDiscoveryHistoryController);
router.post("/feedback", submitFeedbackController);

export default router;
