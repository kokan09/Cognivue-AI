import express from "express";

import {
    getYouTubeVideos
} from "../controllers/videos.controller.js";

const router = express.Router();


router.get("/search", getYouTubeVideos);

export default router;