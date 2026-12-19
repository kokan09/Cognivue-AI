import { findEducationalVideosWithMeta } from "../services/video.service.js";

/**
 * @route GET /api/youtube/search
 */
export const getYouTubeVideos = async (req, res) => {
  try {
    const {
      query = "",
      topic = "",
      parentConcept = "",
      concept = "",
      level = "",
      maxResults = 6,
    } = req.query;

    if (!query && !concept && !topic) {
      return res.status(400).json({
        success: false,
        code: "MISSING_QUERY",
        message: "Search query, topic, or concept is required",
      });
    }

    const result = await findEducationalVideosWithMeta({
      query: query || `${concept || topic} ${concept && topic ? topic : ""} explained`.replace(/\s+/g, " ").trim(),
      topic,
      parentConcept,
      concept,
      level,
      maxResults,
    });

    if (result.videos.length === 0) {
      return res.status(200).json({
        success: true,
        totalResults: 0,
        provider: result.provider,
        fromCache: result.fromCache,
        message: "No relevant videos were found for this concept.",
        videos: [],
      });
    }

    return res.status(200).json({
      success: true,
      totalResults: result.videos.length,
      provider: result.provider,
      fromCache: result.fromCache,
      videos: result.videos,
    });
  } catch (error) {
    const status = error?.statusCode || 500;
    const code = error?.code || "PROVIDER_UNAVAILABLE";
    console.error("YouTube Search Error:", code, error?.message);

    return res.status(status).json({
      success: false,
      code,
      message: error?.message || "YouTube search is temporarily unavailable.",
    });
  }
};
