import mongoose from "mongoose";
import AssessmentAttempt from "../../models/AssessmentAttempt.model.js";
import ConceptMastery from "../../models/ConceptMastery.model.js";
import ModuleCache from "../../models/ModuleCache.model.js";
import {
    DIFFICULTY,
    MCQ_REFERENCE_SIZE,
    OMEGA,
    RETAKE_DECAY,
    TEST_SCORING,
} from "./mastery.config.js";
import { mcqScore } from "./mastery.math.js";
import {
    applyEvent as defaultApplyEvent,
    getConceptDetail as defaultGetConceptDetail,
    makeConceptId,
} from "./mastery.service.js";

const VALID_SOURCES = new Set(["mcq", "test", "practice"]);
const VALID_DIFFICULTIES = new Set(["easy", "medium", "hard"]);
const GITHUB_REPO_RE =
    /^https:\/\/(www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\.git)?\/?$/i;

function normalizeCodeForCheck(code) {
    return String(code ?? "")
        .replace(/\r\n/g, "\n")
        .replace(/\/\/.*$/gm, "")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .split("\n")
        .map((line) => line.trim().replace(/\s+/g, " "))
        .filter((line) => line.length > 0);
}

function tokenizeCode(lines) {
    return lines
        .join(" ")
        .replace(/;+$/g, "")
        .split(/([^A-Za-z0-9_$]+)/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && t !== ";");
}

export function checkSubmittedCode(submittedCode, correctSolution) {
    const subLines = normalizeCodeForCheck(submittedCode);
    const refLines = normalizeCodeForCheck(correctSolution);

    if (subLines.length === 0) {
        return {
            passed: false,
            matchPct: 0,
            feedback: "Code submission is empty. Fix the snippet and submit again.",
        };
    }

    if (refLines.length === 0) {
        return {
            passed: true,
            matchPct: 100,
            feedback: "Code recorded successfully.",
        };
    }

    const subNorm = subLines.join("\n").replace(/;/g, "");
    const refNorm = refLines.join("\n").replace(/;/g, "");

    if (subNorm === refNorm) {
        return {
            passed: true,
            matchPct: 100,
            feedback: "Exact syntax match! Your fix matches the reference solution.",
        };
    }

    const subTokens = tokenizeCode(subLines);
    const refTokens = tokenizeCode(refLines);
    const refCounts = new Map();
    for (const tok of refTokens) {
        refCounts.set(tok, (refCounts.get(tok) || 0) + 1);
    }

    let matched = 0;
    for (const tok of subTokens) {
        const left = refCounts.get(tok) || 0;
        if (left > 0) {
            matched += 1;
            refCounts.set(tok, left - 1);
        }
    }

    const denom = Math.max(refTokens.length, subTokens.length, 1);
    const matchPct = Math.round((matched / denom) * 100);
    const passed = matchPct >= 90;

    let feedback;
    if (passed) {
        feedback = `Great fix (${matchPct}% syntax match). Minor formatting differences only.`;
    } else {
        const firstDiffIdx = refLines.findIndex((line, idx) => {
            const subLine = (subLines[idx] || "").replace(/;/g, "");
            return subLine !== line.replace(/;/g, "");
        });
        feedback =
            firstDiffIdx >= 0
                ? `Not quite yet (${matchPct}% match). Check line ${firstDiffIdx + 1} against the challenge requirements.`
                : `Not quite yet (${matchPct}% match). Compare your fix with the challenge hints.`;
    }

    return { passed, matchPct, feedback };
}

function createHttpError(statusCode, message) {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
}

function toObjectId(userId) {
    if (!userId) return userId;
    if (userId instanceof mongoose.Types.ObjectId) return userId;
    if (mongoose.Types.ObjectId.isValid(userId)) {
        return new mongoose.Types.ObjectId(userId);
    }
    return userId;
}

function scoreMcqSubmission(mcqModule, answers, conceptId, masteryByConcept) {
    const questions = Array.isArray(mcqModule?.content?.questions)
        ? mcqModule.content.questions
        : [];

    if (questions.length === 0) {
        throw createHttpError(400, "No MCQ questions cached for this node");
    }

    if (!Array.isArray(answers) || answers.length === 0) {
        throw createHttpError(400, "MCQ answers must be a non-empty array");
    }

    const questionMap = new Map();
    for (const q of questions) {
        if (q && q.id !== undefined && q.id !== null) {
            questionMap.set(String(q.id).trim(), q);
        }
    }

    const seenIds = new Set();
    const items = [];
    const answersMap = {};
    const answerDetails = [];

    for (const ans of answers) {
        const qid =
            ans?.questionId !== undefined && ans?.questionId !== null
                ? String(ans.questionId).trim()
                : "";
        if (!qid || !questionMap.has(qid)) {
            throw createHttpError(400, `Unknown questionId: ${qid || "(missing)"}`);
        }
        if (seenIds.has(qid)) {
            throw createHttpError(400, `Duplicate questionId in submission: ${qid}`);
        }
        seenIds.add(qid);

        const q = questionMap.get(qid);
        const selectedIndex = Number(ans.selectedIndex);
        const correctIndex = Number(q.correctIndex);
        const correct = Number.isInteger(selectedIndex) && selectedIndex === correctIndex;

        const rawDiff =
            typeof q.difficulty === "string" ? q.difficulty.trim().toLowerCase() : "medium";
        const difficulty = VALID_DIFFICULTIES.has(rawDiff) ? rawDiff : "medium";
        const conceptIds =
            Array.isArray(q.conceptIds) && q.conceptIds.length > 0
                ? q.conceptIds.map((c) => String(c).trim()).filter(Boolean)
                : [conceptId];

        items.push({
            questionId: qid,
            difficulty,
            correct,
            conceptIds,
        });
        answersMap[qid] = selectedIndex;
        answerDetails.push({
            questionId: qid,
            selectedIndex,
            correctIndex,
            correct,
            explanation: typeof q.explanation === "string" ? q.explanation : "",
        });
    }

    const scored = mcqScore(items, masteryByConcept);
    const conceptResult = scored.byConcept[conceptId];
    const score = Number.isFinite(conceptResult?.score)
        ? conceptResult.score
        : scored.overall;

    return {
        items,
        score,
        avgDifficulty: conceptResult?.avgDifficulty ?? scored.avgDifficulty ?? DIFFICULTY.medium,
        n: conceptResult?.n ?? items.length,
        sanitizedMeta: {
            answers: answersMap,
            answerDetails,
            correctCount: items.filter((i) => i.correct).length,
            totalQuestions: questions.length,
            locked: true,
        },
    };
}

function scoreTestSubmission(testModule, answers, meta, conceptId) {
    const content = testModule?.content;
    if (!content || !Number.isInteger(Number(content.correctOptionIndex))) {
        throw createHttpError(400, "No test challenge cached for this node");
    }

    const raw = Array.isArray(answers) ? answers[0] : answers;
    if (!raw || typeof raw !== "object") {
        throw createHttpError(400, "Test answer payload is required");
    }

    const expectedIds = new Set(["test"]);
    if (content.id !== undefined && content.id !== null) {
        expectedIds.add(String(content.id).trim());
    }

    const providedId =
        raw.questionId !== undefined && raw.questionId !== null
            ? String(raw.questionId).trim()
            : "test";

    if (!expectedIds.has(providedId)) {
        throw createHttpError(400, `Unknown test questionId: ${providedId}`);
    }

    const selectedIndex =
        raw.selectedIndex !== undefined && raw.selectedIndex !== null
            ? Number(raw.selectedIndex)
            : NaN;
    const quizCorrect =
        Number.isInteger(selectedIndex) &&
        selectedIndex === Number(content.correctOptionIndex);

    const hasSubmittedCode = typeof raw.submittedCode === "string";
    const codeCheck = hasSubmittedCode
        ? checkSubmittedCode(raw.submittedCode, content.correctSolution)
        : null;

    const attemptsRaw = Number(raw.attempts ?? meta?.attempts ?? 1);
    const attempts =
        Number.isFinite(attemptsRaw) && attemptsRaw >= 1 ? Math.floor(attemptsRaw) : 1;

    const hintsRaw = Number(raw.hintsUsed ?? meta?.hintsUsed ?? 0);
    const hintsUsed =
        Number.isFinite(hintsRaw) && hintsRaw >= 0 ? Math.floor(hintsRaw) : 0;

    const solutionRevealed = Boolean(raw.solutionRevealed ?? meta?.solutionRevealed);

    let score = 0;
    let correct = quizCorrect;

    if (hasSubmittedCode) {
        const hasQuizAnswer = Number.isInteger(selectedIndex);
        const codePart = codeCheck.matchPct;
        const quizPart = quizCorrect ? 100 : 0;
        let combined = hasQuizAnswer
            ? 0.6 * codePart + 0.4 * quizPart
            : codePart;
        combined = Math.max(0, combined - hintsUsed * TEST_SCORING.hintPenalty);
        if (solutionRevealed) {
            combined = Math.min(combined, TEST_SCORING.solutionRevealedCap);
        }
        score = Math.round(combined);
        correct = hasQuizAnswer ? codeCheck.passed && quizCorrect : codeCheck.passed;
    } else if (quizCorrect) {
        score =
            attempts === 1
                ? TEST_SCORING.firstTryCorrect
                : TEST_SCORING.correctAfterWrong;
        score = Math.max(0, score - hintsUsed * TEST_SCORING.hintPenalty);
        if (solutionRevealed) {
            score = Math.min(score, TEST_SCORING.solutionRevealedCap);
        }
    }

    return {
        items: [
            {
                questionId: providedId,
                difficulty: "medium",
                correct,
                conceptIds: [conceptId],
            },
        ],
        score,
        avgDifficulty: DIFFICULTY.medium,
        n: hasSubmittedCode ? 2 : 1,
        sanitizedMeta: {
            hintsUsed,
            solutionRevealed,
            attempts,
            ...(Number.isInteger(selectedIndex) ? { selectedIndex, quizCorrect } : {}),
            ...(hasSubmittedCode
                ? {
                      submittedCode: raw.submittedCode,
                      codeCheck,
                      locked: true,
                  }
                : {}),
        },
    };
}

function scorePracticeSubmission(practiceModule, answers, conceptId) {
    const requirements = Array.isArray(practiceModule?.content?.requirements)
        ? practiceModule.content.requirements
        : [];
    const total = requirements.length;

    if (total === 0) {
        throw createHttpError(400, "No practice requirements cached for this node");
    }

    const rawRepoUrl =
        typeof answers?.repoUrl === "string" ? answers.repoUrl.trim() : "";
    if (rawRepoUrl && !GITHUB_REPO_RE.test(rawRepoUrl)) {
        throw createHttpError(
            400,
            "Please enter a valid GitHub repository URL (https://github.com/owner/repo)."
        );
    }

    let checkedSteps = [];
    if (Array.isArray(answers?.checkedSteps)) {
        checkedSteps = answers.checkedSteps;
    } else if (Array.isArray(answers?.checked)) {
        checkedSteps = answers.checked;
    } else if (Array.isArray(answers)) {
        checkedSteps = answers;
    } else if (typeof answers?.checkedCount === "number") {
        const count = answers.checkedCount;
        if (!Number.isInteger(count) || count < 0 || count > total) {
            throw createHttpError(400, `Invalid checkedCount: ${count} (expected 0..${total})`);
        }
        checkedSteps = Array.from({ length: count }, (_, idx) => idx);
    } else if (rawRepoUrl) {
        checkedSteps = [];
    } else {
        throw createHttpError(400, "Practice answers must include checkedSteps, checkedCount, or repoUrl");
    }

    const validUnique = new Set();
    for (const step of checkedSteps) {
        const idx = Number(step);
        if (!Number.isInteger(idx) || idx < 0 || idx >= total) {
            throw createHttpError(400, `Unknown practice step id: ${step}`);
        }
        validUnique.add(idx);
    }

    const score = (100 * validUnique.size) / total;

    return {
        items: [
            {
                questionId: "practice",
                difficulty: "medium",
                correct: validUnique.size === total,
                conceptIds: [conceptId],
            },
        ],
        score,
        avgDifficulty: DIFFICULTY.medium,
        n: total,
        sanitizedMeta: {
            checked: validUnique.size,
            checkedSteps: [...validUnique],
            total,
            ...(rawRepoUrl ? { repoUrl: rawRepoUrl, submitted: true, locked: true } : {}),
        },
    };
}

export async function submitAssessment(userId, payload = {}, options = {}) {
    const ownerId = toObjectId(userId);
    const {
        topic,
        nodeId,
        nodeTitle,
        source,
        attemptId,
        answers,
        meta = {},
    } = payload;

    if (!topic || !nodeId || !nodeTitle || !attemptId) {
        throw createHttpError(400, "topic, nodeId, nodeTitle, and attemptId are required");
    }
    if (!VALID_SOURCES.has(source)) {
        throw createHttpError(400, "source must be mcq, test, or practice");
    }

    const topicKey = String(topic).trim().toLowerCase();
    const cleanNodeId = String(nodeId).trim();
    const nodeTitleKey = String(nodeTitle).trim().toLowerCase();
    const cleanAttemptId = String(attemptId).trim();
    const conceptId = makeConceptId(topicKey, cleanNodeId);

    const deps = options.deps || {};
    const AttemptModel = deps.AssessmentAttempt || AssessmentAttempt;
    const CacheModel = deps.ModuleCache || ModuleCache;
    const MasteryModel = deps.ConceptMastery || ConceptMastery;
    const applyEventFn = deps.applyEvent || defaultApplyEvent;
    const getDetailFn = deps.getConceptDetail || defaultGetConceptDetail;

    // 1. Idempotency check by (userId, attemptId)
    const existingAttempt = await AttemptModel.findOne({
        userId: ownerId,
        attemptId: cleanAttemptId,
    }).lean();

    if (existingAttempt) {
        const mastery = await getDetailFn(ownerId, existingAttempt.conceptId, options);
        return {
            duplicate: true,
            attempt: existingAttempt,
            mastery,
        };
    }

    // 2. Load cached modules from ModuleCache
    const cached = await CacheModel.findOne({ topicKey, nodeTitleKey }).lean();
    if (!cached || !Array.isArray(cached.modules)) {
        throw createHttpError(404, "Module content not found in cache for this node");
    }

    // 3. Score strictly on the server
    let scored;
    if (source === "mcq") {
        const mcqModule = cached.modules.find((m) => m?.type === "mcq");
        if (!mcqModule) {
            throw createHttpError(400, "No MCQ module found for this node");
        }
        const priorDocs = await MasteryModel.find({
            userId: ownerId,
            topicKey,
        }).lean();
        const masteryByConcept = {};
        for (const doc of priorDocs) {
            if (Number.isFinite(doc.m)) {
                masteryByConcept[doc.conceptId] = doc.m;
            }
        }
        scored = scoreMcqSubmission(mcqModule, answers, conceptId, masteryByConcept);
    } else if (source === "test") {
        const testModule = cached.modules.find((m) => m?.type === "test");
        if (!testModule) {
            throw createHttpError(400, "No test module found for this node");
        }
        scored = scoreTestSubmission(testModule, answers, meta, conceptId);
    } else {
        const practiceModule = cached.modules.find(
            (m) => m?.type === "project" || m?.type === "practice"
        );
        if (!practiceModule) {
            throw createHttpError(400, "No practice module found for this node");
        }
        scored = scorePracticeSubmission(practiceModule, answers, conceptId);
    }

    // 4. Retake tracking: multiply alpha and omega by RETAKE_DECAY^(attemptNumber - 1)
    const priorCount = await AttemptModel.countDocuments({
        userId: ownerId,
        conceptId,
        source,
    });
    const attemptNumber = priorCount + 1;
    const retakeFactor = Math.pow(RETAKE_DECAY, attemptNumber - 1);

    const attemptedAt = options.now ? new Date(options.now) : new Date();
    const attemptMeta = {
        ...(meta && typeof meta === "object" ? meta : {}),
        ...(scored.sanitizedMeta || {}),
        attemptNumber,
    };

    // 5. Save AssessmentAttempt (guard concurrent duplicate attemptId race)
    let savedAttempt;
    try {
        savedAttempt = await AttemptModel.create({
            userId: ownerId,
            conceptId,
            topicKey,
            nodeId: cleanNodeId,
            attemptId: cleanAttemptId,
            source,
            items: scored.items,
            score: scored.score,
            meta: attemptMeta,
            attemptNumber,
            attemptedAt,
        });
    } catch (error) {
        if (error?.code === 11000) {
            const raceAttempt = await AttemptModel.findOne({
                userId: ownerId,
                attemptId: cleanAttemptId,
            }).lean();
            const mastery = await getDetailFn(ownerId, conceptId, options);
            return {
                duplicate: true,
                attempt: raceAttempt,
                mastery,
            };
        }
        throw error;
    }

    // 6. Apply mastery event
    const baseEvidence =
        source === "mcq"
            ? Math.min(1, scored.n / MCQ_REFERENCE_SIZE)
            : source === "test"
              ? OMEGA.test
              : OMEGA.practice;

    const scaledWeight = baseEvidence * retakeFactor;

    const mastery = await applyEventFn(
        ownerId,
        conceptId,
        {
            type: source,
            s: scored.score,
            n: scored.n,
            avgD: scored.avgDifficulty,
            r: scaledWeight,
            omega: scaledWeight,
            t: attemptedAt,
            note: `${source} attempt #${attemptNumber} (score ${Math.round(scored.score)})`,
        },
        options
    );

    return {
        duplicate: false,
        attempt: savedAttempt.toObject ? savedAttempt.toObject() : savedAttempt,
        mastery,
    };
}

export async function getLatestAttempts(userId, { topic, nodeId } = {}, options = {}) {
    const ownerId = toObjectId(userId);
    const topicKey = String(topic ?? "").trim().toLowerCase();
    const cleanNodeId = String(nodeId ?? "").trim();

    if (!ownerId || !topicKey || !cleanNodeId) {
        throw createHttpError(400, "topic and nodeId are required");
    }

    const conceptId = makeConceptId(topicKey, cleanNodeId);
    const deps = options.deps || {};
    const AttemptModel = deps.AssessmentAttempt || AssessmentAttempt;

    const rows = await AttemptModel.find({
        userId: ownerId,
        conceptId,
    })
        .sort({ attemptedAt: -1, createdAt: -1 })
        .lean();

    const latest = { mcq: null, test: null, practice: null };
    for (const row of rows) {
        if (row?.source && latest[row.source] === null) {
            latest[row.source] = row;
        }
    }

    return latest;
}
