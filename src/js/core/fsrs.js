/**
 * GaussBoard - Free Spaced Repetition Scheduler (FSRS-6) Engine
 * Pure JavaScript, zero-dependency implementation of the DSR (Difficulty, Stability, Retrievability) model.
 * Anki 25.07+/26.09 parity with 21 trainable parameters and parameterized forgetting-curve decay (w20).
 * Verified against open-spaced-repetition/fsrs-rs:
 * - https://github.com/open-spaced-repetition/fsrs-rs/blob/main/src/inference_v6.rs
 * - https://github.com/open-spaced-repetition/fsrs-rs/blob/main/src/model_v6.rs
 * - https://open-spaced-repetition.github.io/ts-fsrs/guide/model/fsrs-6
 */

export const FSRS_MODEL_VERSION = 6;
const FSRS5_DEFAULT_DECAY = 0.5;
const FSRS6_DEFAULT_DECAY = 0.1542;
const S_MIN = 0.01;
const S_MAX = 36500;

export const Rating = Object.freeze({
  Again: 1,
  Hard: 2,
  Good: 3,
  Easy: 4
});

export const State = Object.freeze({
  New: 0,
  Learning: 1,
  Review: 2,
  Relearning: 3
});

export const FSRS6_DEFAULT_WEIGHTS = Object.freeze([
  0.212, 1.2931, 2.3065, 8.2956,   // w0-w3: Initial stability for ratings 1-4 (Again, Hard, Good, Easy)
  6.4133, 0.8334,                  // w4-w5: Initial difficulty
  3.0194, 0.001,                   // w6-w7: Difficulty delta & mean reversion
  1.8722, 0.1666, 0.796,           // w8-w10: Stability update on recall
  1.4835, 0.0614, 0.2629, 1.6483,  // w11-w14: Stability update on forget
  0.6014, 1.8729,                  // w15-w16: Hard penalty & Easy bonus
  0.5425, 0.0912, 0.0658,          // w17-w19: Same-day short-term stability & post-lapse cap
  FSRS6_DEFAULT_DECAY              // w20: Forgetting curve decay
]);

export const DEFAULT_FSRS_WEIGHTS = FSRS6_DEFAULT_WEIGHTS;

export const REQUEST_RETENTION = 0.90;

/** Clamp helper */
function clamp(val, min, max) {
  return Math.min(Math.max(val, min), max);
}

/**
 * Migrate legacy 17- or 19-weight arrays to 21 FSRS-6 parameters (matches fsrs-rs model_v6.rs).
 * Returns FSRS6_DEFAULT_WEIGHTS for empty or unrecognized arrays.
 */
export function migrateFsrsWeights(weights) {
  if (!Array.isArray(weights) || weights.length === 0) {
    return [...FSRS6_DEFAULT_WEIGHTS];
  }
  if (weights.some((val) => !Number.isFinite(val))) {
    return [...FSRS6_DEFAULT_WEIGHTS];
  }
  if (weights.length === 21) {
    return [...weights];
  }
  if (weights.length === 19) {
    return [...weights, 0.0, FSRS5_DEFAULT_DECAY];
  }
  if (weights.length === 17) {
    const out = [...weights];
    out[4] = out[5] * 2.0 + out[4];
    out[5] = Math.log(out[5] * 3.0 + 1.0) / 3.0;
    out[6] = out[6] + 0.5;
    out.push(0.0, 0.0, 0.0, FSRS5_DEFAULT_DECAY);
    return out;
  }
  return [...FSRS6_DEFAULT_WEIGHTS];
}

/** Compute FSRS-6 negative decay exponent and scaling factor so R(S, S) = 0.9 */
function computeDecayFactor(w = DEFAULT_FSRS_WEIGHTS) {
  const params = w.length === 21 ? w : migrateFsrsWeights(w);
  const decay = -params[20];
  const factor = Math.pow(0.9, 1 / decay) - 1;
  return { decay, factor };
}

/** Create a new blank card structure for a Study Tape or Answer Cover object */
export function createEmptyCard(now = Date.now()) {
  return {
    modelVersion: FSRS_MODEL_VERSION,
    due: now,
    stability: 0,
    difficulty: 0,
    elapsed_days: 0,
    scheduled_days: 0,
    reps: 0,
    lapses: 0,
    state: State.New,
    last_review: null
  };
}

/** Retrieve or hydrate an FSRS card from a whiteboard object (supports legacy unversioned/v4.5 cards) */
export function getCard(object) {
  if (object?.fsrs && typeof object.fsrs === 'object') {
    const raw = object.fsrs;
    return {
      modelVersion: Number.isInteger(raw.modelVersion) ? raw.modelVersion : FSRS_MODEL_VERSION,
      due: Number.isFinite(raw.due) ? raw.due : Date.now(),
      stability: Number.isFinite(raw.stability) ? raw.stability : 0,
      difficulty: Number.isFinite(raw.difficulty) ? raw.difficulty : 0,
      elapsed_days: Number.isFinite(raw.elapsed_days) ? raw.elapsed_days : 0,
      scheduled_days: Number.isFinite(raw.scheduled_days) ? raw.scheduled_days : 0,
      reps: Number.isFinite(raw.reps) ? raw.reps : 0,
      lapses: Number.isFinite(raw.lapses) ? raw.lapses : 0,
      state: raw.state ?? State.New,
      last_review: raw.last_review ?? null
    };
  }
  return createEmptyCard();
}

/** Calculate initial stability S0(G) */
function initStability(rating, w = DEFAULT_FSRS_WEIGHTS) {
  return clamp(w[clamp(rating, 1, 4) - 1] ?? w[2], S_MIN, S_MAX);
}

/** Raw unclamped initial difficulty D0(G) (used inside mean reversion per fsrs-rs model_v6.rs) */
function rawInitDifficulty(rating, w = DEFAULT_FSRS_WEIGHTS) {
  return w[4] - Math.exp(w[5] * (Math.max(1, rating) - 1)) + 1.0;
}

/** Calculate clamped initial difficulty D0(G) */
function initDifficulty(rating, w = DEFAULT_FSRS_WEIGHTS) {
  return clamp(rawInitDifficulty(rating, w), 1.0, 10.0);
}

/** Calculate FSRS-6 next difficulty D'(D, G) with linear damping & mean reversion to D0(Easy) */
function nextDifficulty(d, rating, w = DEFAULT_FSRS_WEIGHTS) {
  const deltaD = -w[6] * (rating - 3);
  const newD = d + ((10.0 - d) / 9.0) * deltaD;
  const d0Easy = rawInitDifficulty(Rating.Easy, w);
  const nextD = w[7] * d0Easy + (1 - w[7]) * newD;
  return clamp(nextD, 1.0, 10.0);
}

/** Retrievability R(t, S) = (1 + factor * (t / S))^(-w20) */
export function calculateRetrievability(elapsedDays, stability, w = DEFAULT_FSRS_WEIGHTS) {
  if (!Number.isFinite(stability) || stability <= 0) return 0;
  const t = Math.max(0, Number.isFinite(elapsedDays) ? elapsedDays : 0);
  const safeS = Math.max(S_MIN, stability);
  const { decay, factor } = computeDecayFactor(w);
  return Math.pow(1 + factor * (t / safeS), decay);
}

/** Next stability on recall S'r */
function nextRecallStability(d, s, r, rating, w = DEFAULT_FSRS_WEIGHTS) {
  const hardPenalty = rating === Rating.Hard ? w[15] : 1.0;
  const easyBonus = rating === Rating.Easy ? w[16] : 1.0;
  return clamp(
    s * (1 + Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) * (Math.exp(w[10] * (1 - r)) - 1) * hardPenalty * easyBonus),
    S_MIN,
    S_MAX
  );
}

/** Next stability on forget S'f (with FSRS-6 w17/w18 post-lapse cap) */
function nextForgetStability(d, s, r, w = DEFAULT_FSRS_WEIGHTS) {
  const newSMin = s / Math.exp(w[17] * w[18]);
  const newS = w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp(w[14] * (1 - r));
  return clamp(Math.min(newS, newSMin), S_MIN, S_MAX);
}

/** Same-day short-term stability update S'(S, G) (FSRS-6 w17-w19) */
function shortTermStability(s, rating, w = DEFAULT_FSRS_WEIGHTS) {
  const safeS = Math.max(S_MIN, s);
  const sinc = Math.exp(w[17] * (rating - 3 + w[18])) * Math.pow(safeS, -w[19]);
  const mult = rating >= Rating.Hard ? Math.max(1.0, sinc) : sinc;
  return clamp(safeS * mult, S_MIN, S_MAX);
}

/** Interval in days from stability and requested retention */
function nextInterval(s, retention = REQUEST_RETENTION, w = DEFAULT_FSRS_WEIGHTS) {
  const safeS = Math.max(S_MIN, s);
  const safeR = clamp(retention, 0.0001, 0.9999);
  const { decay, factor } = computeDecayFactor(w);
  const i = (safeS / factor) * (Math.pow(safeR, 1 / decay) - 1);
  return Math.max(1, Math.min(S_MAX, Math.round(i)));
}

/**
 * Repeat an FSRS-6 card with a given rating (Again, Hard, Good, Easy).
 * Accepts legacy 17-weight or 19-weight arrays and unversioned cards cleanly.
 * Returns the updated card record stamped with modelVersion: 6.
 */
export function repeat(card, rating, now = Date.now(), w = DEFAULT_FSRS_WEIGHTS) {
  const params = w.length === 21 ? w : migrateFsrsWeights(w);
  const currentCard = {
    due: Number.isFinite(card?.due) ? card.due : now,
    stability: Number.isFinite(card?.stability) ? card.stability : 0,
    difficulty: Number.isFinite(card?.difficulty) ? card.difficulty : 0,
    elapsed_days: Number.isFinite(card?.elapsed_days) ? card.elapsed_days : 0,
    scheduled_days: Number.isFinite(card?.scheduled_days) ? card.scheduled_days : 0,
    reps: Number.isFinite(card?.reps) ? card.reps : 0,
    lapses: Number.isFinite(card?.lapses) ? card.lapses : 0,
    state: card?.state ?? State.New,
    last_review: card?.last_review ?? null
  };
  const elapsedDays = currentCard.last_review
    ? Math.max(0, (now - currentCard.last_review) / (86400 * 1000))
    : 0;
  const roundedElapsed = Math.round(elapsedDays);

  let newStability = currentCard.stability;
  let newDifficulty = currentCard.difficulty;
  let newState = currentCard.state;
  let scheduledDays = 0;
  let newLapses = currentCard.lapses;

  if (currentCard.state === State.New) {
    // Initial learning step
    newStability = initStability(rating, params);
    newDifficulty = initDifficulty(rating, params);
    if (rating === Rating.Again) {
      newState = State.Learning;
      scheduledDays = 10 / 1440; // 10 minutes
      newLapses += 1;
    } else if (rating === Rating.Hard) {
      newState = State.Learning;
      scheduledDays = 1; // 1 day
    } else if (rating === Rating.Good) {
      newState = State.Review;
      scheduledDays = Math.max(1, Math.round(newStability));
    } else if (rating === Rating.Easy) {
      newState = State.Review;
      scheduledDays = Math.max(2, Math.round(newStability * 1.5));
    }
  } else if (currentCard.state === State.Learning || currentCard.state === State.Relearning) {
    const baseD = currentCard.difficulty > 0 ? clamp(currentCard.difficulty, 1.0, 10.0) : initDifficulty(rating, params);
    newDifficulty = nextDifficulty(baseD, rating, params);
    if (rating === Rating.Again) {
      newStability = currentCard.stability > 0
        ? shortTermStability(currentCard.stability, rating, params)
        : initStability(rating, params);
      scheduledDays = 10 / 1440; // 10 minutes
      newLapses += 1;
    } else if (rating === Rating.Hard) {
      newStability = currentCard.stability > 0
        ? shortTermStability(currentCard.stability, rating, params)
        : initStability(rating, params);
      scheduledDays = 1;
    } else {
      newState = State.Review;
      newStability = currentCard.stability > 0
        ? shortTermStability(currentCard.stability, rating, params)
        : initStability(rating, params);
      scheduledDays = nextInterval(newStability, REQUEST_RETENTION, params);
    }
  } else {
    // Review state
    const baseS = Math.max(S_MIN, currentCard.stability);
    const baseD = currentCard.difficulty > 0 ? clamp(currentCard.difficulty, 1.0, 10.0) : initDifficulty(Rating.Good, params);
    const r = calculateRetrievability(roundedElapsed, baseS, params);
    newDifficulty = nextDifficulty(baseD, rating, params);

    if (rating === Rating.Again) {
      newState = State.Relearning;
      newStability = roundedElapsed === 0
        ? shortTermStability(baseS, rating, params)
        : nextForgetStability(baseD, baseS, r, params);
      scheduledDays = 10 / 1440; // 10 minutes
      newLapses += 1;
    } else {
      newState = State.Review;
      newStability = roundedElapsed === 0
        ? shortTermStability(baseS, rating, params)
        : nextRecallStability(baseD, baseS, r, rating, params);
      scheduledDays = nextInterval(newStability, REQUEST_RETENTION, params);
      if (rating === Rating.Hard) {
        scheduledDays = Math.max(1, Math.round(scheduledDays * 0.7));
      } else if (rating === Rating.Easy) {
        scheduledDays = Math.max(scheduledDays + 1, Math.round(scheduledDays * 1.3));
      }
    }
  }

  // Numerical Stability & Scheduled Days Sanity Clamps (Hardening)
  if (!Number.isFinite(newStability) || newStability < S_MIN) {
    newStability = Math.max(S_MIN, Number.isNaN(newStability) ? 0.1 : newStability);
  }
  if (!Number.isFinite(scheduledDays) || scheduledDays < (10 / 1440)) {
    scheduledDays = Math.max(10 / 1440, Number.isNaN(scheduledDays) ? 1 : scheduledDays);
  }
  newDifficulty = clamp(newDifficulty, 1.0, 10.0);

  const nextDue = Math.round(now + scheduledDays * 86400 * 1000);

  return {
    modelVersion: FSRS_MODEL_VERSION,
    due: nextDue,
    stability: Number(newStability.toFixed(4)),
    difficulty: Number(newDifficulty.toFixed(4)),
    elapsed_days: Number(elapsedDays.toFixed(2)),
    scheduled_days: Number(scheduledDays.toFixed(4)),
    reps: currentCard.reps + 1,
    lapses: newLapses,
    state: newState,
    last_review: now
  };
}

/**
 * Format interval into human-readable string
 */
export function formatInterval(days) {
  if (days < 1 / 24) {
    const mins = Math.max(1, Math.round(days * 1440));
    return `<${mins}m`;
  }
  if (days < 1) {
    const hrs = Math.round(days * 24);
    return `${hrs}h`;
  }
  if (days < 30) {
    const d = Math.round(days);
    return `${d}d`;
  }
  if (days < 365) {
    const mo = (days / 30.4375).toFixed(1).replace(/\.0$/, '');
    return `${mo}mo`;
  }
  const yr = (days / 365.25).toFixed(1).replace(/\.0$/, '');
  return `${yr}y`;
}

/**
 * Preview the intervals for all 4 ratings for a given card
 */
export function previewNextIntervals(card, now = Date.now()) {
  const c = card || createEmptyCard(now);
  const rAgain = repeat(c, Rating.Again, now);
  const rHard = repeat(c, Rating.Hard, now);
  const rGood = repeat(c, Rating.Good, now);
  const rEasy = repeat(c, Rating.Easy, now);

  return {
    again: formatInterval(rAgain.scheduled_days),
    hard: formatInterval(rHard.scheduled_days),
    good: formatInterval(rGood.scheduled_days),
    easy: formatInterval(rEasy.scheduled_days)
  };
}

/**
 * Collect all Study Tape & Answer Cover cards from a board store
 */
export function collectStudyCards(store, now = Date.now()) {
  if (!store || !Array.isArray(store.objects)) return [];
  const cards = [];
  for (const o of store.objects) {
    if (o.type === 'curtain') {
      const card = getCard(o);
      const isDue = card.state === State.New || card.due <= now;
      cards.push({
        object: o,
        card,
        isDue,
        isTape: o.subtype === 'tape'
      });
    }
  }
  return cards;
}
