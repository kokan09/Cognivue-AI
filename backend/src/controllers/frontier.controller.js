import {
  flagEdge,
  getFrontierExplain,
  getFrontierMap,
  getFrontierNext,
  getFrontierPath,
  getFrontierSummary,
  reviewEdge,
} from "../services/frontier/frontier.service.js";

function handleError(res, error, fallbackMessage) {
  const status = error?.statusCode || 500;
  if (status >= 500) console.error(fallbackMessage, error);
  return res.status(status).json({
    success: false,
    message: error?.message || fallbackMessage,
  });
}

export async function getMapController(req, res) {
  try {
    const data = await getFrontierMap(req.user._id, req.query.topic, {
      mode: req.query.mode,
      scope: req.query.scope,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return handleError(res, error, "Failed to compute frontier map");
  }
}

export async function getNextController(req, res) {
  try {
    const data = await getFrontierNext(req.user._id, req.query.topic, {
      mode: req.query.mode,
      scope: req.query.scope,
      limit: req.query.limit,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return handleError(res, error, "Failed to compute frontier recommendations");
  }
}

export async function getPathController(req, res) {
  try {
    const data = await getFrontierPath(
      req.user._id,
      req.query.topic,
      req.query.target,
      { mode: req.query.mode, scope: req.query.scope }
    );
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return handleError(res, error, "Failed to compute learning path");
  }
}

export async function getExplainController(req, res) {
  try {
    const data = await getFrontierExplain(
      req.user._id,
      req.query.topic,
      req.params.nodeId,
      { mode: req.query.mode, scope: req.query.scope }
    );
    if (!data) {
      return res.status(404).json({
        success: false,
        message: "Node not found in topic graph",
      });
    }
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return handleError(res, error, "Failed to explain frontier node");
  }
}

export async function getSummaryController(req, res) {
  try {
    const data = await getFrontierSummary(req.user._id, req.query.topic, {
      mode: req.query.mode,
      scope: req.query.scope,
    });
    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    return handleError(res, error, "Failed to fetch frontier summary");
  }
}

export async function postReviewEdgeController(req, res) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({
      success: false,
      message: "Admin role required to review prerequisite edges",
    });
  }
  try {
    const edge = await reviewEdge(req.user._id, req.body);
    return res.status(200).json({ success: true, edge });
  } catch (error) {
    return handleError(res, error, "Failed to review edge");
  }
}

export async function postFlagEdgeController(req, res) {
  try {
    const result = await flagEdge(req.user._id, req.body);
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return handleError(res, error, "Failed to flag edge");
  }
}
