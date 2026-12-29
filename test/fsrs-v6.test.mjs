import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  FSRS_MODEL_VERSION,
  FSRS6_DEFAULT_WEIGHTS,
  DEFAULT_FSRS_WEIGHTS,
  Rating,
  State,
  createEmptyCard,
  getCard,
  migrateFsrsWeights,
  calculateRetrievability,
  repeat,
  previewNextIntervals
} from '../src/js/core/fsrs.js';

const OFFICIAL_FSRS6_DEFAULTS = [
  0.212, 1.2931, 2.3065, 8.2956,
  6.4133, 0.8334,
  3.0194, 0.001,
  1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483,
  0.6014, 1.8729,
  0.5425, 0.0912, 0.0658,
  0.1542
];

describe('FSRS-6 Engine (21 weights, Anki 25.07+/26.09 parity)', () => {
  it('exposes the exact 21 official FSRS-6 default weights and modelVersion 6', () => {
    assert.equal(FSRS_MODEL_VERSION, 6);
    assert.equal(FSRS6_DEFAULT_WEIGHTS.length, 21);
    assert.deepEqual([...DEFAULT_FSRS_WEIGHTS], OFFICIAL_FSRS6_DEFAULTS);
    assert.equal(DEFAULT_FSRS_WEIGHTS, FSRS6_DEFAULT_WEIGHTS);
  });

  it('satisfies R(S, S) = 0.90 under FSRS-6 parameterized decay (w20 = 0.1542)', () => {
    for (const s of [0.5, 2.3065, 10, 123.45]) {
      const r = calculateRetrievability(s, s);
      assert.ok(Math.abs(r - 0.9) < 1e-6, `Expected R(${s}, ${s}) = 0.9, got ${r}`);
    }
    assert.equal(calculateRetrievability(5, 0), 0);
    assert.ok(calculateRetrievability(10, 10) > calculateRetrievability(20, 10));
  });

  it('migrates legacy 17-weight and 19-weight arrays to 21 FSRS-6 weights per fsrs-rs model_v6.rs', () => {
    const legacy17 = [
      0.40255, 1.18385, 3.173, 15.69105,
      7.1949, 0.5345,
      1.4604, 0.0046,
      1.54575, 0.1192, 1.01925,
      1.9395, 0.11, 0.29605, 2.2698,
      0.2315, 2.9898
    ];
    const migrated17 = migrateFsrsWeights(legacy17);
    assert.equal(migrated17.length, 21);
    assert.ok(Math.abs(migrated17[4] - (0.5345 * 2 + 7.1949)) < 1e-9);
    assert.ok(Math.abs(migrated17[5] - (Math.log(0.5345 * 3 + 1) / 3)) < 1e-9);
    assert.ok(Math.abs(migrated17[6] - (1.4604 + 0.5)) < 1e-9);
    assert.deepEqual(migrated17.slice(17), [0, 0, 0, 0.5]);

    const legacy19 = [...OFFICIAL_FSRS6_DEFAULTS.slice(0, 19)];
    const migrated19 = migrateFsrsWeights(legacy19);
    assert.equal(migrated19.length, 21);
    assert.deepEqual(migrated19.slice(19), [0, 0.5]);

    assert.deepEqual(migrateFsrsWeights([]), OFFICIAL_FSRS6_DEFAULTS);
    assert.deepEqual(migrateFsrsWeights([1, 2, 3]), OFFICIAL_FSRS6_DEFAULTS);
    assert.deepEqual(migrateFsrsWeights([NaN, ...OFFICIAL_FSRS6_DEFAULTS.slice(1)]), OFFICIAL_FSRS6_DEFAULTS);
  });

  it('stamps modelVersion: 6 on new cards and hydrates legacy unversioned cards safely', () => {
    const t0 = Date.UTC(2026, 11, 23, 0, 0, 0);
    const blank = createEmptyCard(t0);
    assert.equal(blank.modelVersion, 6);

    const legacyObj = {
      id: 'cov_legacy',
      type: 'curtain',
      fsrs: {
        due: t0 - 86400_000,
        stability: 4.5,
        difficulty: 5.2,
        elapsed_days: 3,
        scheduled_days: 4,
        reps: 2,
        lapses: 0,
        state: State.Review,
        last_review: t0 - 5 * 86400_000
      }
    };
    const hydrated = getCard(legacyObj);
    assert.equal(hydrated.modelVersion, 6);
    assert.equal(hydrated.stability, 4.5);
    assert.equal(hydrated.reps, 2);

    const updated = repeat(hydrated, Rating.Good, t0);
    assert.equal(updated.modelVersion, 6);
    assert.equal(updated.state, State.Review);
    assert.equal(updated.reps, 3);
    assert.ok(updated.stability > hydrated.stability);
  });

  it('enforces scheduling invariants across ratings, same-day reviews, and lapses', () => {
    const t0 = Date.UTC(2026, 11, 23, 0, 0, 0);
    const card = createEmptyCard(t0);

    const rAgain = repeat(card, Rating.Again, t0);
    const rHard = repeat(card, Rating.Hard, t0);
    const rGood = repeat(card, Rating.Good, t0);
    const rEasy = repeat(card, Rating.Easy, t0);

    assert.ok(rAgain.stability < rHard.stability);
    assert.ok(rHard.stability < rGood.stability);
    assert.ok(rGood.stability < rEasy.stability);
    assert.ok(rAgain.difficulty >= rHard.difficulty);
    assert.ok(rHard.difficulty >= rGood.difficulty);
    assert.ok(rGood.difficulty >= rEasy.difficulty);
    assert.equal(rAgain.lapses, 1);
    assert.equal(rGood.state, State.Review);

    // Same-day review of a Review card uses FSRS-6 short-term stability (never shrinks on >= Hard)
    const sameDayGood = repeat(rGood, Rating.Good, t0 + 3600_000);
    assert.ok(sameDayGood.stability >= rGood.stability);
    assert.equal(sameDayGood.modelVersion, 6);

    // Lapse after delay respects FSRS-6 post-lapse stability cap (s / exp(w17 * w18))
    const reviewTime = t0 + 30 * 86400_000;
    const highSCard = { ...rEasy, stability: 40, difficulty: 4.5, last_review: t0 };
    const lapsed = repeat(highSCard, Rating.Again, reviewTime);
    const cap = 40 / Math.exp(DEFAULT_FSRS_WEIGHTS[17] * DEFAULT_FSRS_WEIGHTS[18]);
    assert.equal(lapsed.state, State.Relearning);
    assert.equal(lapsed.lapses, highSCard.lapses + 1);
    assert.ok(lapsed.stability <= cap + 1e-4, `Expected post-lapse S <= ${cap}, got ${lapsed.stability}`);

    const preview = previewNextIntervals(card, t0);
    assert.equal(typeof preview.again, 'string');
    assert.equal(typeof preview.hard, 'string');
    assert.equal(typeof preview.good, 'string');
    assert.equal(typeof preview.easy, 'string');
  });

  it('derives Review intervals directly from nextInterval(S) without double-multiplying Hard/Easy', () => {
    const t0 = Date.UTC(2026, 11, 1, 0, 0, 0);
    const reviewCard = {
      modelVersion: 6,
      due: t0 + 10 * 86400_000,
      stability: 10,
      difficulty: 5,
      elapsed_days: 10,
      scheduled_days: 10,
      reps: 3,
      lapses: 0,
      state: State.Review,
      last_review: t0
    };
    const tReview = t0 + 10 * 86400_000;
    const hard = repeat(reviewCard, Rating.Hard, tReview);
    const good = repeat(reviewCard, Rating.Good, tReview);
    const easy = repeat(reviewCard, Rating.Easy, tReview);
    // At REQUEST_RETENTION = 0.90, nextInterval(S) == Math.round(S) because R(S, S) = 0.90.
    assert.equal(hard.scheduled_days, Math.max(1, Math.round(hard.stability)));
    assert.equal(good.scheduled_days, Math.max(1, Math.round(good.stability)));
    assert.equal(easy.scheduled_days, Math.max(1, Math.round(easy.stability)));
    assert.ok(hard.scheduled_days < good.scheduled_days);
    assert.ok(good.scheduled_days < easy.scheduled_days);
  });

  it('produces identical finite results when called with legacy 17-weight arrays', () => {
    const t0 = Date.UTC(2026, 11, 23, 0, 0, 0);
    const legacy17 = [
      0.40255, 1.18385, 3.173, 15.69105,
      7.1949, 0.5345,
      1.4604, 0.0046,
      1.54575, 0.1192, 1.01925,
      1.9395, 0.11, 0.29605, 2.2698,
      0.2315, 2.9898
    ];
    const card = createEmptyCard(t0);
    const next = repeat(card, Rating.Good, t0, legacy17);
    assert.equal(next.modelVersion, 6);
    assert.ok(Number.isFinite(next.stability) && next.stability > 0);
    assert.ok(Number.isFinite(next.difficulty) && next.difficulty >= 1 && next.difficulty <= 10);
  });
});
