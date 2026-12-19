// All values below are: starting value, tune on simulator

export const ALPHA_MCQ = 0.3; // starting value, tune on simulator
export const ALPHA_POW = 0.5; // starting value, tune on simulator
export const ALPHA_BEH = 0.1; // starting value, tune on simulator

export const BEH_CAP = 60; // starting value, tune on simulator

// Cognivue has 2 questions per node, V2 says 5 - tunable
export const MCQ_REFERENCE_SIZE = 3; // starting value, tune on simulator

export const CONFIDENCE_SCALE = 3; // starting value, tune on simulator

export const LAMBDA = 0.005; // starting value, tune on simulator (mastery decay per day)
export const LAMBDA_E = 0.01; // starting value, tune on simulator (evidence decay per day)
export const DECAY_FLOOR = 0.5; // starting value, tune on simulator (fraction of peakM)

export const THRESHOLDS = {
    unexplored: 20, // starting value, tune on simulator
    emerging: 50, // starting value, tune on simulator
    developing: 80, // starting value, tune on simulator
};

export const MASTERED_C = 0.6; // starting value, tune on simulator
export const SLIP_DROP = 40; // starting value, tune on simulator
export const FRONTIER_LEVEL = 50; // starting value, tune on simulator

export const DIFFICULTY = {
    easy: 0.8, // starting value, tune on simulator
    medium: 1.0, // starting value, tune on simulator
    hard: 1.2, // starting value, tune on simulator
};

// Order: [activeTime, revisit, skipEngagement(1 - skipRate), consistency(sessionDays), artifact(save/copy)]
export const BEH_WEIGHTS = {
    high: [0.35, 0.25, 0.20, 0.10, 0.10], // M >= 50 — starting value, tune on simulator
    low: [0.45, 0.10, 0.25, 0.10, 0.10], // M < 50 — starting value, tune on simulator
};

export const R_CAP = 3; // starting value, tune on simulator (revisit cap)
export const SESSION_DAYS_CAP = 3; // starting value, tune on simulator
export const EXPECTED_ACTIVE_MS_PER_NODE = 600000; // starting value, tune on simulator (10 minutes)
export const WINDOW_DAYS = 90; // starting value, tune on simulator
export const MIN_BEH_EVENTS = 5; // starting value, tune on simulator
export const MIN_SESSION_DAYS = 2; // starting value, tune on simulator
export const RETAKE_DECAY = 0.5; // starting value, tune on simulator

// Design choices, not from the papers
export const OMEGA = {
    test: 0.6, // starting value, tune on simulator (design choice, not from the papers)
    practice: 0.8, // starting value, tune on simulator (design choice, not from the papers)
};

export const TEST_SCORING = {
    firstTryCorrect: 100, // starting value, tune on simulator
    correctAfterWrong: 50, // starting value, tune on simulator
    hintPenalty: 10, // starting value, tune on simulator (per hint used before answering)
    solutionRevealedCap: 30, // starting value, tune on simulator (cap if solution revealed before answering)
};

export const POW_SPREAD_LIMIT = 20; // starting value, tune on simulator
export const POW_EVIDENCE_WEIGHT = 0.5; // starting value, tune on simulator
