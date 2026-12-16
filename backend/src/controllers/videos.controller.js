import youtube from "../utils/ytVideo.js";

/**
 * @route GET /api/youtube/search
 * @param {*} req 
 * @param {*} res 
 * @returns 
 */
export const getYouTubeVideos = async (req, res) => {
    try {
        const {
            query,
            maxResults = 1,
        } = req.query;

        if (!query) {
            return res.status(400).json({
                success: false,
                message: "Search query is required"
            });
        }

        const response = await youtube.get("/search", {
            params: {
                part: "snippet",
                q: query,
                type: "video",
                maxResults: Math.min(Number(maxResults) || 10, 50),
                regionCode: "IN",
                relevanceLanguage: "en"
            }
        });

        const videos = response.data.items.map((video) => ({
            videoId: video.id.videoId,

            title: video.snippet.title,

            description: video.snippet.description,

            channelTitle: video.snippet.channelTitle,

            channelId: video.snippet.channelId,

            publishedAt: video.snippet.publishedAt,

            thumbnail:
                video.snippet.thumbnails.high?.url ||
                video.snippet.thumbnails.medium?.url,

            videoUrl: `https://www.youtube.com/watch?v=${video.id.videoId}`
        }));

        return res.status(200).json({
            success: true,
            totalResults: response.data.pageInfo.totalResults,
            nextPageToken: response.data.nextPageToken || null,
            videos
        });

    } catch (error) {
        console.error(
            "YouTube API Error:",
            error.response?.data || error.message
        );

        return res.status(500).json({
            success: false,
            message: "Failed to fetch YouTube videos"
        });
    }
};