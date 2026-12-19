import {
    ALPHA_BEH,
    ALPHA_MCQ,
    ALPHA_POW,
    BEH_CAP,
    BEH_WEIGHTS,
    CONFIDENCE_SCALE,
    DECAY_FLOOR,
    DIFFICULTY,
    EXPECTED_ACTIVE_MS_PER_NODE,
    FRONTIER_LEVEL,
    LAMBDA,
    LAMBDA_E,
    MASTERED_C,
    MCQ_REFERENCE_SIZE,
    MIN_BEH_EVENTS,
    MIN_SESSION_DAYS,
    OMEGA,
    POW_EVIDENCE_WEIGHT,
    POW_SPREAD_LIMIT,
    R_CAP,
    RETAKE_DECAY,
    SESSION_DAYS_CAP,
    SLIP_DROP,
    THRESHOLDS,
} from "./mastery.config.js";

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const ASSESSMENT_TYPES = new Set(["diagnostic", "mcq", "test", "practice", "pow"]);

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function getDifficultyMultiplier(difficulty) {
    if (typeof difficulty === "number" && Number.isFinite(difficulty) && difficulty > 0) {
        return difficulty;
    }
    if (typeof difficulty === "string") {
        const key = difficulty.trim().toLowerCase();
        if (key in DIFFICULTY) return DIFFICULTY[key];
    }
    return DIFFICULTY.medium;
}

export function confidence(Eeff) {
    if (!Number.isFinite(Eeff) || Eeff <= 0) return 0;
    return clamp(1 - Math.exp(-Eeff / CONFIDENCE_SCALE), 0, 1);
}

export function confidenceLabel(c) {
    if (!Number.isFinite(c) || c <= 0) return "none";
    if (c < 0.3) return "low";
    if (c < MASTERED_C) return "medium";
    return "high";
}

export function gOf(C) {
    const c = clamp(Number.isFinite(C) ? C : 0, 0, 1);
    return 1.2 - 0.6 * c;
}

export function classify(M, C, Eeff) {
    if (!Number.isFinite(Eeff) || Eeff <= 0 || !Number.isFinite(M)) {
        return "not_assessed";
    }
    if (M < THRESHOLDS.unexplored) return "unexplored";
    if (M < THRESHOLDS.emerging) return "emerging";
    if (M < THRESHOLDS.developing) return "developing";
    if (M >= THRESHOLDS.developing && Number.isFinite(C) && C >= MASTERED_C) {
        return "mastered";
    }
    return "developing";
}

export function decay(m, E, peakM, lastActivity, now = Date.now()) {
    const safeE = Number.isFinite(E) && E > 0 ? E : 0;

    if (!Number.isFinite(m)) {
        return {
            m: null,
            E: 0,
            daysElapsed: 0,
            decayed: false,
        };
    }

    const lastMs = lastActivity ? new Date(lastActivity).getTime() : NaN;
    const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();

    if (!Number.isFinite(lastMs) || !Number.isFinite(nowMs) || nowMs <= lastMs) {
        return {
            m,
            E: safeE,
            daysElapsed: 0,
            decayed: false,
        };
    }

    const daysElapsed = (nowMs - lastMs) / MS_PER_DAY;
    const rawM = m * Math.exp(-LAMBDA * daysElapsed);
    const effectivePeak = Number.isFinite(peakM) ? peakM : m;
    const floor = DECAY_FLOOR * effectivePeak;
    // Never pull an already below-floor mastery upward during decay
    const decayedM = Math.min(m, Math.max(floor, rawM));
    const decayedE = safeE * Math.exp(-LAMBDA_E * daysElapsed);

    return {
        m: decayedM,
        E: decayedE,
        daysElapsed,
        decayed: decayedM !== m || decayedE !== safeE,
    };
}

export function difficultyWeight(avgD, S, M) {
    const d = getDifficultyMultiplier(avgD);
    if (!Number.isFinite(M) || S >= M) {
        return d;
    }
    // Missing easier questions hurts more; missing harder questions hurts less
    return clamp(2 - d, 0.5, 1.5);
}

export function mcqScore(items, masteryByConcept = {}) {
    if (!Array.isArray(items) || items.length === 0) {
        return {
            overall: null,
            n: 0,
            avgDifficulty: DIFFICULTY.medium,
            byConcept: {},
        };
    }

    let correctCount = 0;
    let diffSum = 0;
    const byConcept = {};

    const ensureBucket = (id) => {
        if (!byConcept[id]) {
            byConcept[id] = {
                correctWeight: 0,
                totalWeight: 0,
                n: 0,
                diffSum: 0,
                weights: [],
            };
        }
        return byConcept[id];
    };

    for (const item of items) {
        const isCorrect = Boolean(item?.correct);
        const mult = getDifficultyMultiplier(item?.difficulty);
        if (isCorrect) correctCount += 1;
        diffSum += mult;

        const conceptIds = Array.isArray(item?.conceptIds)
            ? [...new Set(item.conceptIds.filter(Boolean))]
            : [];

        if (conceptIds.length === 0) continue;

        if (conceptIds.length === 1) {
            const cid = conceptIds[0];
            const bucket = ensureBucket(cid);
            bucket.correctWeight += isCorrect ? 1 : 0;
            bucket.totalWeight += 1;
            bucket.n += 1;
            bucket.diffSum += mult;
            bucket.weights.push(1);
            continue;
        }

        const K = conceptIds.length;
        if (isCorrect) {
            for (const cid of conceptIds) {
                const bucket = ensureBucket(cid);
                bucket.correctWeight += 1;
                bucket.totalWeight += 1;
                bucket.n += 1;
                bucket.diffSum += mult;
                bucket.weights.push(1);
            }
            continue;
        }

        // Blame-weighted multi-concept credit for incorrect items: w_k = K * b_k
        const gaps = conceptIds.map((cid) => {
            const prior = masteryByConcept instanceof Map
                ? masteryByConcept.get(cid)
                : masteryByConcept?.[cid];
            const mPrior = Number.isFinite(prior) ? clamp(prior, 0, 100) : 50;
            return 100 - mPrior;
        });

        const totalGap = gaps.reduce((sum, gap) => sum + gap, 0);

        conceptIds.forEach((cid, idx) => {
            const b_k = totalGap > 0 ? gaps[idx] / totalGap : 1 / K;
            const w_k = K * b_k;
            const bucket = ensureBucket(cid);
            bucket.totalWeight += w_k;
            bucket.n += 1;
            bucket.diffSum += mult;
            bucket.weights.push(w_k);
        });
    }

    const formattedByConcept = {};
    for (const [cid, bucket] of Object.entries(byConcept)) {
        formattedByConcept[cid] = {
            score: bucket.totalWeight > 0 ? (100 * bucket.correctWeight) / bucket.totalWeight : null,
            correctWeight: bucket.correctWeight,
            totalWeight: bucket.totalWeight,
            n: bucket.n,
            avgDifficulty: bucket.n > 0 ? bucket.diffSum / bucket.n : DIFFICULTY.medium,
            weights: bucket.weights,
        };
    }

    return {
        overall: (100 * correctCount) / items.length,
        n: items.length,
        avgDifficulty: diffSum / items.length,
        byConcept: formattedByConcept,
    };
}

function resolveEvidenceWeight(event) {
    if (Number.isFinite(event.r) && event.r >= 0) {
        return event.r;
    }
    switch (event.type) {
        case "diagnostic":
        case "mcq": {
            const n = Number.isFinite(event.n) && event.n > 0 ? event.n : MCQ_REFERENCE_SIZE;
            return Math.min(1, n / MCQ_REFERENCE_SIZE);
        }
        case "test":
            return OMEGA.test;
        case "practice":
            return OMEGA.practice;
        case "pow":
            return POW_EVIDENCE_WEIGHT;
        case "beh":
        default:
            return 0;
    }
}

export function applyUpdate(state = {}, event = {}) {
    const M = Number.isFinite(state.M) ? state.M : null;
    const E = Number.isFinite(state.E) && state.E > 0 ? state.E : 0;
    const C = Number.isFinite(state.C) ? clamp(state.C, 0, 1) : confidence(E);
    const peakM = Number.isFinite(state.peakM) ? state.peakM : M;
    const lastWasSurprise = Boolean(state.lastWasSurprise);
    const prevNeedsConfirmation = Boolean(state.needsConfirmation);
    const prevNeedsReview = Boolean(state.needsReview);

    const type = event.type;
    if (!Number.isFinite(event.s)) {
        return {
            M,
            E,
            C,
            peakM,
            alpha: 0,
            lastWasSurprise,
            needsConfirmation: prevNeedsConfirmation,
            needsReview: prevNeedsReview,
            coldStart: false,
            state: classify(M, C, E),
            confidenceLabel: confidenceLabel(C),
        };
    }

    const S = clamp(event.s, 0, 100);
    const isRetake = Boolean(event.isRetake);
    const isAssessment = ASSESSMENT_TYPES.has(type);

    // Cold start: first assessment when E_eff == 0 acts as diagnostic (M = S, E = min(1, n/ref))
    if (E <= 0 && isAssessment) {
        const baseR = resolveEvidenceWeight(event);
        const newE = isRetake ? baseR * RETAKE_DECAY : baseR;
        const newM = S;
        const newC = confidence(newE);
        return {
            M: newM,
            E: newE,
            C: newC,
            peakM: newM,
            alpha: 1,
            lastWasSurprise: false,
            needsConfirmation: false,
            needsReview: Boolean(event.needsReview ?? prevNeedsReview),
            coldStart: true,
            state: classify(newM, newC, newE),
            confidenceLabel: confidenceLabel(newC),
        };
    }

    // Behaviour update: weak signal capped at BEH_CAP (60), never adds assessment evidence E
    if (type === "beh") {
        if (M !== null && M >= BEH_CAP) {
            return {
                M,
                E,
                C,
                peakM,
                alpha: 0,
                lastWasSurprise,
                needsConfirmation: prevNeedsConfirmation,
                needsReview: prevNeedsReview,
                coldStart: false,
                state: classify(M, C, E),
                confidenceLabel: confidenceLabel(C),
            };
        }

        const baseM = M !== null ? M : 0;
        const targetS = Math.min(S, BEH_CAP);
        const alphaEff = ALPHA_BEH * gOf(C);
        const newM = clamp(Math.min(BEH_CAP, baseM + alphaEff * (targetS - baseM)), 0, BEH_CAP);
        const newPeakM = peakM !== null ? Math.max(peakM, newM) : (E > 0 ? newM : null);

        return {
            M: newM,
            E,
            C,
            peakM: newPeakM,
            alpha: alphaEff,
            lastWasSurprise,
            needsConfirmation: prevNeedsConfirmation,
            needsReview: prevNeedsReview,
            coldStart: false,
            state: classify(newM, C, E),
            confidenceLabel: confidenceLabel(C),
        };
    }

    // Standard assessment update
    const baseR = resolveEvidenceWeight(event);
    const eGain = isRetake ? baseR * RETAKE_DECAY : baseR;
    const baseM = M !== null ? M : S;

    let alphaBase;
    if (type === "pow") {
        alphaBase = ALPHA_POW * gOf(C);
    } else {
        const wD = difficultyWeight(event.avgD, S, baseM);
        const alphaWeight = Number.isFinite(event.omega) ? event.omega : baseR;
        alphaBase = ALPHA_MCQ * alphaWeight * gOf(C) * wD;
    }

    // Slip guard: halve alpha on an unexpected large drop once
    const isSlip = baseM - S >= SLIP_DROP && !lastWasSurprise;
    const alphaEff = isSlip ? alphaBase * 0.5 : alphaBase;
    const nextLastWasSurprise = isSlip;
    const nextNeedsConfirmation = isSlip;

    const newM = clamp(baseM + alphaEff * (S - baseM), 0, 100);
    const newE = E + eGain;
    const newC = confidence(newE);
    const newPeakM = Math.max(peakM !== null ? peakM : baseM, newM);

    return {
        M: newM,
        E: newE,
        C: newC,
        peakM: newPeakM,
        alpha: alphaEff,
        lastWasSurprise: nextLastWasSurprise,
        needsConfirmation: nextNeedsConfirmation,
        needsReview: Boolean(event.needsReview ?? prevNeedsReview),
        coldStart: false,
        state: classify(newM, newC, newE),
        confidenceLabel: confidenceLabel(newC),
    };
}

export function powScore(grades) {
    if (!Array.isArray(grades)) {
        return { score: null, spread: 0, r: 0, needsReview: false };
    }

    const valid = grades
        .filter((g) => Number.isFinite(g))
        .map((g) => clamp(g, 0, 100))
        .sort((a, b) => a - b);

    if (valid.length === 0) {
        return { score: null, spread: 0, r: 0, needsReview: false };
    }

    const mid = Math.floor(valid.length / 2);
    const median =
        valid.length % 2 === 1
            ? valid[mid]
            : (valid[mid - 1] + valid[mid]) / 2;
    const spread = valid[valid.length - 1] - valid[0];

    return {
        score: median,
        spread,
        r: POW_EVIDENCE_WEIGHT,
        needsReview: spread > POW_SPREAD_LIMIT,
    };
}

export function behaviourScore(beh = {}, M = null) {
    const activeMs = Number.isFinite(beh.activeMs) && beh.activeMs > 0 ? beh.activeMs : 0;
    const revisits = Number.isFinite(beh.revisits) && beh.revisits > 0 ? beh.revisits : 0;
    const skips = Number.isFinite(beh.skips) && beh.skips > 0 ? beh.skips : 0;
    const itemsViewed = Number.isFinite(beh.itemsViewed) && beh.itemsViewed > 0 ? beh.itemsViewed : 0;
    const sessionDays = Number.isFinite(beh.sessionDays) && beh.sessionDays > 0 ? beh.sessionDays : 0;
    const totalEvents = Number.isFinite(beh.totalEvents) && beh.totalEvents > 0 ? beh.totalEvents : 0;

    const skipDenom = skips + itemsViewed;
    const skipRate = skipDenom > 0 ? skips / skipDenom : 0;

    const timeNorm = clamp(activeMs / EXPECTED_ACTIVE_MS_PER_NODE, 0, 1);
    const revisitNorm = clamp(revisits / R_CAP, 0, 1);
    const engagementNorm = clamp(1 - skipRate, 0, 1);
    const consistencyNorm = clamp(sessionDays / SESSION_DAYS_CAP, 0, 1);
    const artifactRaw = Number.isFinite(beh.artifactScore)
        ? beh.artifactScore
        : (beh.saved ? 0.5 : 0) + (beh.codeCopies > 0 ? 0.5 : 0);
    const artifactNorm = clamp(artifactRaw, 0, 1);

    const weights = Number.isFinite(M) && M >= THRESHOLDS.emerging
        ? BEH_WEIGHTS.high
        : BEH_WEIGHTS.low;

    const weighted =
        weights[0] * timeNorm +
        weights[1] * revisitNorm +
        weights[2] * engagementNorm +
        weights[3] * consistencyNorm +
        weights[4] * artifactNorm;

    const rawScore = 100 * weighted;
    const score = Math.min(BEH_CAP, rawScore);
    const insufficientData = totalEvents < MIN_BEH_EVENTS || sessionDays < MIN_SESSION_DAYS;

    return {
        score,
        rawScore,
        skipRate,
        insufficientData,
        capped: rawScore > BEH_CAP,
        components: {
            timeNorm,
            revisitNorm,
            engagementNorm,
            consistencyNorm,
            artifactNorm,
        },
    };
}

export function explain(record) {
    if (!record || record.state === "not_assessed" || !Number.isFinite(record.m)) {
        return "Not yet assessed: no assessment evidence recorded.";
    }

    const mRounded = Math.round(record.m * 10) / 10;
    const cPct = Number.isFinite(record.c) ? Math.round(record.c * 100) : 0;
    const label = record.confidenceLabel || confidenceLabel(record.c);
    const stateLabel = String(record.state || classify(record.m, record.c, record.E))
        .replace(/_/g, " ");

    const parts = [
        `Mastery ${mRounded}/100 (${stateLabel}) with ${cPct}% confidence (${label}).`,
    ];

    if (record.needsConfirmation || record.lastWasSurprise) {
        parts.push("A sharp unexpected drop was damped by the slip guard and awaits confirmation.");
    }
    if (record.needsReview) {
        parts.push("Flagged for review due to wide score spread.");
    }
    if (record.insufficientData) {
        parts.push("Behavioural evidence is still limited.");
    }

    return parts.join(" ");
}

export function frontier(concepts = [], prereqMap = {}) {
    const masteryById = new Map();
    for (const c of concepts) {
        if (c?.conceptId) {
            masteryById.set(c.conceptId, c.m);
        }
    }

    const getPrereqs = (conceptId) => {
        if (prereqMap instanceof Map) return prereqMap.get(conceptId) || [];
        return prereqMap?.[conceptId] || [];
    };

    return concepts.filter((concept) => {
        if (!concept?.conceptId) return false;
        const m = concept.m;
        // Already at or above frontier level
        if (Number.isFinite(m) && m >= FRONTIER_LEVEL) return false;

        const prereqs = getPrereqs(concept.conceptId);
        return prereqs.every((pid) => {
            const pm = masteryById.get(pid);
            return Number.isFinite(pm) && pm >= FRONTIER_LEVEL;
        });
    });
}
