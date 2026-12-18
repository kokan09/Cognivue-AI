import {
    recordEventsBatch,
    getProgress,
    getSummary,
    saveItem,
    unsaveItem,
    getSavedItems,
} from "../services/behavior.service.js";

export async function postEventsController(req, res) {
    try {
        const result = await recordEventsBatch(req.user._id, req.body.events);
        return res.status(202).json({
            success: true,
            accepted: result.accepted,
        });
    } catch (error) {
        console.error("Record Behavior Events Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to record behavior events",
        });
    }
}

export async function getProgressController(req, res) {
    try {
        const progress = await getProgress(req.user._id, req.query.topic);
        return res.status(200).json({
            success: true,
            progress,
        });
    } catch (error) {
        console.error("Get Learning Progress Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch learning progress",
        });
    }
}

export async function getSummaryController(req, res) {
    try {
        const summary = await getSummary(req.user._id);
        return res.status(200).json({
            success: true,
            summary,
        });
    } catch (error) {
        console.error("Get Behavior Summary Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch behavior summary",
        });
    }
}

export async function postSaveController(req, res) {
    try {
        const item = await saveItem(req.user._id, req.body);
        return res.status(201).json({
            success: true,
            item,
        });
    } catch (error) {
        console.error("Save Item Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to save item",
        });
    }
}

export async function deleteSaveController(req, res) {
    try {
        const deleted = await unsaveItem(req.user._id, req.body);
        return res.status(200).json({
            success: true,
            deleted,
        });
    } catch (error) {
        console.error("Unsave Item Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to remove saved item",
        });
    }
}

export async function getSavedController(req, res) {
    try {
        const items = await getSavedItems(req.user._id);
        return res.status(200).json({
            success: true,
            items,
        });
    } catch (error) {
        console.error("Get Saved Items Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch saved items",
        });
    }
}
