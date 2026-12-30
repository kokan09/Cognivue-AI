import express from "express";
import { verifyToken } from "../middleware/auth.middleware.js";
import {
    getCollectiveConceptController,
    getCollectiveHistoryController,
    getCollectiveOverviewController,
    getCollectiveRelatedController,
    getCollectiveTrendingController,
} from "../controllers/collectiveCuriosity.controller.js";

const router = express.Router();

// All collective curiosity endpoints require authentication.
// No individual userId is accepted from client input or returned in responses.
router.use(verifyToken);

router.get("/overview", getCollectiveOverviewController);
router.get("/trending", getCollectiveTrendingController);
router.get("/history", getCollectiveHistoryController);
router.get("/concept/:conceptId", getCollectiveConceptController);
router.get("/related/:conceptId", getCollectiveRelatedController);

export default router;
