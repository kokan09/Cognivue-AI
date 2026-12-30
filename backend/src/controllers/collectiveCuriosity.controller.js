import {
    getCollectiveConceptDetail,
    getCollectiveHistory,
    getCollectiveOverview,
    getRelatedCollectiveWaves,
    getTrendingCollectiveWaves,
} from "../services/collective-curiosity/collectiveCuriosity.service.js";

function handleError(res, error, fallbackMessage) {
    const status = error?.statusCode || 500;
    if (status >= 500) {
        console.error(fallbackMessage, error);
    }
    return res.status(status).json({
        success: false,
        message: error?.message || fallbackMessage,
    });
}

export async function getCollectiveOverviewController(req, res) {
    try {
        const data = await getCollectiveOverview({
            bucketType: req.query.bucketType,
            topic: req.query.topic,
        });
        return res.status(200).json({
            success: true,
            ...data,
        });
    } catch (error) {
        return handleError(res, error, "Failed to fetch collective curiosity overview");
    }
}

export async function getCollectiveTrendingController(req, res) {
    try {
        const data = await getTrendingCollectiveWaves({
            bucketType: req.query.bucketType,
            topic: req.query.topic,
            state: req.query.state,
            limit: req.query.limit,
        });
        return res.status(200).json({
            success: true,
            ...data,
        });
    } catch (error) {
        return handleError(res, error, "Failed to fetch trending collective curiosity waves");
    }
}

export async function getCollectiveConceptController(req, res) {
    try {
        const data = await getCollectiveConceptDetail(req.params.conceptId, {
            bucketType: req.query.bucketType,
        });
        if (!data) {
            return res.status(404).json({
                success: false,
                message: "Collective curiosity record not found for this concept",
            });
        }
        return res.status(200).json({
            success: true,
            ...data,
        });
    } catch (error) {
        return handleError(res, error, "Failed to fetch collective concept wave");
    }
}

export async function getCollectiveHistoryController(req, res) {
    try {
        const data = await getCollectiveHistory({
            topic: req.query.topic,
            nodeId: req.query.nodeId,
            bucketType: req.query.bucketType,
        });
        return res.status(200).json({
            success: true,
            ...data,
        });
    } catch (error) {
        return handleError(res, error, "Failed to fetch collective wave history");
    }
}

export async function getCollectiveRelatedController(req, res) {
    try {
        const data = await getRelatedCollectiveWaves(req.params.conceptId, {
            bucketType: req.query.bucketType,
        });
        if (!data) {
            return res.status(404).json({
                success: false,
                message: "Collective curiosity record not found for this concept",
            });
        }
        return res.status(200).json({
            success: true,
            ...data,
        });
    } catch (error) {
        return handleError(res, error, "Failed to fetch related collective waves");
    }
}
