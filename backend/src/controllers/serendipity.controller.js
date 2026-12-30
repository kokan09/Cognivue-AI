import {
    getConceptDiscoveries,
    getDiscoveryById,
    getDiscoveryHistory,
    getPersonalizedDiscoveries,
    submitDiscoveryFeedback,
} from "../services/serendipity/serendipity.service.js";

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

export async function getRecommendationsController(req, res) {
    try {
        const data = await getPersonalizedDiscoveries(req.user._id, {
            limit: req.query.limit,
            useOllama: req.query.useOllama === "true",
        });
        return res.status(200).json({
            success: true,
            ...data,
        });
    } catch (error) {
        return handleError(res, error, "Failed to load cross-domain serendipity discoveries");
    }
}

export async function getConceptDiscoveriesController(req, res) {
    try {
        const data = await getConceptDiscoveries(req.user._id, req.params.conceptId, {
            limit: req.query.limit,
            useOllama: req.query.useOllama === "true",
        });
        if (!data) {
            return res.status(404).json({
                success: false,
                message: "Concept not found in Knowledge Graph",
            });
        }
        return res.status(200).json({
            success: true,
            ...data,
        });
    } catch (error) {
        return handleError(res, error, "Failed to discover connections for concept");
    }
}

export async function getDiscoveryByIdController(req, res) {
    try {
        const discovery = await getDiscoveryById(req.user._id, req.params.discoveryId);
        if (!discovery) {
            return res.status(404).json({
                success: false,
                message: "Discovery not found",
            });
        }
        return res.status(200).json({
            success: true,
            discovery,
        });
    } catch (error) {
        return handleError(res, error, "Failed to fetch discovery detail");
    }
}

export async function getDiscoveryHistoryController(req, res) {
    try {
        const data = await getDiscoveryHistory(req.user._id, {
            status: req.query.status,
            limit: req.query.limit,
        });
        return res.status(200).json({
            success: true,
            ...data,
        });
    } catch (error) {
        return handleError(res, error, "Failed to fetch discovery history");
    }
}

export async function submitFeedbackController(req, res) {
    try {
        const discovery = await submitDiscoveryFeedback(req.user._id, req.body);
        return res.status(200).json({
            success: true,
            discovery,
        });
    } catch (error) {
        return handleError(res, error, "Failed to save discovery feedback");
    }
}
