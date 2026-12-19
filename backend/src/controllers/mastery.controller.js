import { getLatestAttempts, submitAssessment } from "../services/mastery/assessment.service.js";
import {
    getConceptDetail,
    getFrontier,
    getTopicRollup,
    listConcepts,
} from "../services/mastery/mastery.service.js";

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

export async function postAssessmentController(req, res) {
    try {
        const result = await submitAssessment(req.user._id, {
            topic: req.body.topic,
            nodeId: req.body.nodeId,
            nodeTitle: req.body.nodeTitle,
            source: req.body.source,
            attemptId: req.body.attemptId,
            answers: req.body.answers,
            meta: req.body.meta,
        });

        return res.status(result.duplicate ? 200 : 201).json({
            success: true,
            duplicate: result.duplicate,
            attempt: result.attempt,
            mastery: result.mastery,
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to submit assessment");
    }
}

export async function getLatestAttemptsController(req, res) {
    try {
        const attempts = await getLatestAttempts(req.user._id, {
            topic: req.query.topic,
            nodeId: req.query.nodeId,
        });
        return res.status(200).json({
            success: true,
            attempts,
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to fetch saved attempts");
    }
}

export async function listMasteryController(req, res) {
    try {
        const concepts = await listConcepts(req.user._id, {
            topic: req.query.topic,
        });
        return res.status(200).json({
            success: true,
            concepts,
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to fetch concept mastery");
    }
}

export async function getTopicMasteryController(req, res) {
    try {
        const rollup = await getTopicRollup(req.user._id, req.params.topicKey);
        return res.status(200).json({
            success: true,
            ...rollup,
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to fetch topic mastery");
    }
}

export async function getFrontierController(req, res) {
    try {
        const topic = req.query.topic;
        if (!topic || !String(topic).trim()) {
            return res.status(400).json({
                success: false,
                message: "topic query parameter is required",
            });
        }

        const result = await getFrontier(req.user._id, topic);
        return res.status(200).json({
            success: true,
            ...result,
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to fetch frontier concepts");
    }
}

export async function getConceptMasteryController(req, res) {
    try {
        const detail = await getConceptDetail(req.user._id, req.params.conceptId);
        if (!detail) {
            return res.status(404).json({
                success: false,
                message: "Concept mastery record not found",
            });
        }

        return res.status(200).json({
            success: true,
            concept: detail,
        });
    } catch (error) {
        return handleControllerError(res, error, "Failed to fetch concept mastery detail");
    }
}
