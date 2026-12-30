import {
    getConceptCuriosity,
    getCuriosityHistory,
    getTopicCuriosity,
    listCuriosityStates,
} from "../services/curiosity/curiosity.service.js";

function handleControllerError(res, error, fallbackMessage) {
    const status = error?.statusCode || 500;
    if (status >= 500) {
        console.error(fallbackMessage, error);
    }
    return res.status(status).json({
        success: false,
        message: error?.message || fallbackMessage,
    });
}

/**
 * @route GET /api/curiosity?topic=
 */
export async function listCuriosityController(req, res) {
    try {
        const result = await listCuriosityStates(req.user._id, {
            topic: req.query.topic,
        });
        return res.status(200).json({
            success: true,
            ...result,
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to fetch curiosity states");
    }
}

/**
 * @route GET /api/curiosity/concept/:conceptId
 * Accepts either "topicKey::nodeId" or raw nodeId (with optional ?topic=).
 */
export async function getConceptCuriosityController(req, res) {
    try {
        const concept = await getConceptCuriosity(req.user._id, req.params.conceptId, {
            topic: req.query.topic,
        });
        if (!concept) {
            return res.status(404).json({
                success: false,
                message: "Curiosity record not found for this concept",
            });
        }
        return res.status(200).json({
            success: true,
            concept,
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to fetch concept curiosity detail");
    }
}

/**
 * @route GET /api/curiosity/topic/:topicKey
 */
export async function getTopicCuriosityController(req, res) {
    try {
        const result = await getTopicCuriosity(req.user._id, req.params.topicKey);
        return res.status(200).json({
            success: true,
            ...result,
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to fetch topic curiosity summary");
    }
}

/**
 * @route GET /api/curiosity/history?topic=&nodeId=
 */
export async function getCuriosityHistoryController(req, res) {
    try {
        const result = await getCuriosityHistory(req.user._id, {
            topic: req.query.topic,
            nodeId: req.query.nodeId,
        });
        return res.status(200).json({
            success: true,
            ...result,
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to fetch curiosity history");
    }
}
