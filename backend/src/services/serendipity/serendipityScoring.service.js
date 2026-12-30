import {
    CLASSIFICATION_THRESHOLDS,
    EXPOSURE_PENALTY,
    SCORING_WEIGHTS,
    SEMANTIC_THRESHOLDS,
} from "./serendipity.config.js";

function clamp01(value) {
    if (!Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, value));
}

/**
 * Evaluates a single candidate connection using transparent, normalized CDSM component scores.
 *
 * Key integrity rules:
 * - Very low semantic relevance rejects the candidate (prevents random noise).
 * - Missing learner data (curiosity/mastery) is NEVER treated as zero interest or zero mastery.
 * - Repeatedly exposed concepts receive reduced exposure novelty.
 * - Same-domain pairs cannot be classified as DISTANT_CONNECTION or CROSS_DOMAIN_CONNECTION.
 */
export function scoreSerendipityCandidate({
    source,
    target,
    domainInfo,
    semantic,
    graphMatch = null,
    learnerContext = {},
}) {
    const similarity = clamp01(semantic?.similarity ?? 0);
    const sharedTerms = Array.isArray(semantic?.sharedTerms) ? semantic.sharedTerms : [];
    const hasGraphPath = Boolean(graphMatch && Array.isArray(graphMatch.path) && graphMatch.path.length > 0);
    const hopCount = hasGraphPath ? graphMatch.path.length : null;

    // 1. Rejection guard: reject very low semantic relevance unless an explicit cross-domain graph bridge exists
    if (similarity < SEMANTIC_THRESHOLDS.minSemanticSimilarity && !hasGraphPath) {
        return {
            rejected: true,
            reason: "Semantic similarity is below minimum threshold and no graph path exists.",
        };
    }

    // 2. Semantic connection score (rewards meaningful similarity while slightly dampening trivial near-identical matches)
    let semanticScore = 0;
    if (similarity >= SEMANTIC_THRESHOLDS.sweetSpotLow && similarity <= SEMANTIC_THRESHOLDS.sweetSpotHigh) {
        semanticScore = clamp01(0.45 + ((similarity - SEMANTIC_THRESHOLDS.sweetSpotLow) / (SEMANTIC_THRESHOLDS.sweetSpotHigh - SEMANTIC_THRESHOLDS.sweetSpotLow)) * 0.55);
    } else if (similarity > SEMANTIC_THRESHOLDS.sweetSpotHigh) {
        // Near-identical in same domain is less surprising
        semanticScore = domainInfo.relation === "same" ? 0.35 : 0.85;
    } else {
        semanticScore = clamp01(similarity / Math.max(0.01, SEMANTIC_THRESHOLDS.sweetSpotLow)) * 0.45;
    }

    // 3. Graph bridge score (rewards real multi-hop paths with intermediate concepts)
    let graphBridgeScore = 0;
    if (hasGraphPath) {
        if (hopCount === 1) graphBridgeScore = 0.72;
        else if (hopCount === 2) graphBridgeScore = 1.0; // Ideal 1-intermediate bridge
        else graphBridgeScore = 0.8;
    } else if (sharedTerms.length >= 2) {
        graphBridgeScore = 0.25; // Weak semantic bridge evidence only
    }

    // 4. Domain novelty score (never rewards same-domain as serendipity)
    const domainNoveltyScore = clamp01(domainInfo?.distance ?? 0);

    // 5. Exposure novelty score (reduces novelty for previously explored/dismissed/known concepts)
    const visitCount = Number(learnerContext.targetVisits ?? 0);
    const isDismissedOrKnown = Boolean(learnerContext.isDismissed || learnerContext.isKnown);
    const exposurePenalty = isDismissedOrKnown
        ? EXPOSURE_PENALTY.knownOrDismissedPenalty
        : Math.min(EXPOSURE_PENALTY.maxPenalty, visitCount * EXPOSURE_PENALTY.perVisit);
    const exposureNoveltyScore = clamp01(1 - exposurePenalty);

    // 6. Relevance score (uses optional curiosity/interest context; neutral 0.5 if missing — NEVER zero!)
    const hasCuriositySignal = Number.isFinite(learnerContext.sourceCuriosityScore);
    const sourceCuriosityNorm = hasCuriositySignal
        ? clamp01(learnerContext.sourceCuriosityScore / 100)
        : 0.5;
    const isTargetFrontier = Boolean(learnerContext.isTargetFrontier);
    const relevanceScore = clamp01(
        sourceCuriosityNorm * 0.55 +
        semanticScore * 0.35 +
        (isTargetFrontier ? 0.1 : 0.0)
    );

    // 7. Accessibility assessment (optional KMM mastery check — missing mastery stays null, never 0!)
    const masteryByConcept = learnerContext.masteryByConcept || null;
    const prerequisiteGap = [];
    let accessibility = null;

    if (masteryByConcept && Array.isArray(target.prerequisites) && target.prerequisites.length > 0) {
        let knownCount = 0;
        let evaluatedCount = 0;
        for (const prereq of target.prerequisites) {
            const key = `${target.topicKey}::${String(prereq).trim().toLowerCase()}`;
            const mRec = masteryByConcept.get(key);
            if (mRec && Number.isFinite(mRec.m)) {
                evaluatedCount += 1;
                if (mRec.m >= 50) knownCount += 1;
                else prerequisiteGap.push(prereq);
            }
        }
        if (evaluatedCount > 0) {
            accessibility = Number((knownCount / evaluatedCount).toFixed(3));
        }
    }

    // Weighted total normalized to 0..100
    const weighted01 =
        relevanceScore * SCORING_WEIGHTS.relevance +
        graphBridgeScore * SCORING_WEIGHTS.graphBridge +
        semanticScore * SCORING_WEIGHTS.semanticConnection +
        domainNoveltyScore * SCORING_WEIGHTS.domainNovelty +
        exposureNoveltyScore * SCORING_WEIGHTS.exposureNovelty;

    // Slight dampening for same-domain candidates so they do not dominate cross-domain discovery
    const domainMultiplier = domainInfo.relation === "same" ? 0.55 : 1.0;
    const serendipityScore = Math.round(clamp01(weighted01 * domainMultiplier) * 100);

    // Evidence quality based strictly on actual available evidence
    let evidenceQuality = "low";
    if (hasGraphPath && similarity >= SEMANTIC_THRESHOLDS.sweetSpotLow) {
        evidenceQuality = "high";
    } else if (hasGraphPath || (similarity >= SEMANTIC_THRESHOLDS.sweetSpotLow && sharedTerms.length >= 2)) {
        evidenceQuality = "medium";
    } else if (similarity < SEMANTIC_THRESHOLDS.minSemanticSimilarity) {
        evidenceQuality = "none";
    }

    // Discovery classification
    let classification = "INSUFFICIENT_EVIDENCE";
    if (evidenceQuality === "none" || serendipityScore < CLASSIFICATION_THRESHOLDS.nearbyMinScore) {
        classification = "INSUFFICIENT_EVIDENCE";
    } else if (domainInfo.relation === "distant" && serendipityScore >= CLASSIFICATION_THRESHOLDS.distantMinScore) {
        classification = "DISTANT_CONNECTION";
    } else if (
        (domainInfo.relation === "cross_domain" || domainInfo.relation === "distant") &&
        serendipityScore >= CLASSIFICATION_THRESHOLDS.crossDomainMinScore
    ) {
        classification = "CROSS_DOMAIN_CONNECTION";
    } else if (domainInfo.relation === "nearby" || domainInfo.relation === "same") {
        classification = "NEARBY_CONNECTION";
    }

    const connectionType =
        hasGraphPath && similarity >= SEMANTIC_THRESHOLDS.minSemanticSimilarity
            ? "hybrid"
            : hasGraphPath
              ? "graph_path"
              : "semantic_candidate";

    const reasons = [];
    if (hasGraphPath) {
        reasons.push(`Connected through a ${hopCount}-step Knowledge Graph path.`);
    } else {
        reasons.push("Semantic candidate based on shared concept terminology (no direct graph edge yet).");
    }
    if (sharedTerms.length > 0) {
        reasons.push(`Shared conceptual terms: ${sharedTerms.slice(0, 4).join(", ")}.`);
    }
    if (domainInfo.relation === "distant") {
        reasons.push(`Spans distant domains: ${source.domainLabel} → ${target.domainLabel}.`);
    } else if (domainInfo.relation === "cross_domain") {
        reasons.push(`Crosses domains: ${source.domainLabel} → ${target.domainLabel}.`);
    }
    if (visitCount > 0) {
        reasons.push(`Novelty adjusted for ${visitCount} prior visit${visitCount === 1 ? "" : "s"}.`);
    }
    if (prerequisiteGap.length > 0) {
        reasons.push(`Suggested prerequisite gap to review: ${prerequisiteGap.slice(0, 2).join(", ")}.`);
    }
    if (!hasCuriositySignal) {
        reasons.push("Using neutral relevance baseline (no curiosity history recorded for source concept).");
    }

    return {
        rejected: false,
        connectionType,
        serendipityScore,
        classification,
        evidenceQuality,
        prerequisiteGap,
        scoreBreakdown: {
            relevance: Number(relevanceScore.toFixed(3)),
            graphBridge: Number(graphBridgeScore.toFixed(3)),
            semanticConnection: Number(semanticScore.toFixed(3)),
            domainNovelty: Number(domainNoveltyScore.toFixed(3)),
            exposureNovelty: Number(exposureNoveltyScore.toFixed(3)),
            accessibility,
            weightedTotal: Number((weighted01 * domainMultiplier).toFixed(3)),
        },
        reasons,
    };
}
