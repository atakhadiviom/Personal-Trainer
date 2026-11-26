// Strength standards ladder.
// The set log already holds every working set. This module estimates a one-rep
// max for the four big barbell lifts, divides it by bodyweight and places the
// athlete on a five-rung ladder (base → novice → intermediate → advanced →
// elite). The ratios are coaching guides adapted from common strength-standard
// tables, not lab measurements, and the card says so.
//
// Only straight barbell work counts: dumbbell, cable, machine, band, Smith and
// specialty-bar variations are left out because their ratios are not comparable.
import { sanitizeSetLog, estimateOneRepMax, formatKg } from './progressiveOverload';

export const LEVELS = Object.freeze([
  { id: 'base', label: 'Building base' },
  { id: 'novice', label: 'Novice' },
  { id: 'intermediate', label: 'Intermediate' },
  { id: 'advanced', label: 'Advanced' },
  { id: 'elite', label: 'Elite' }
]);

// Bodyweight multiples at which Novice, Intermediate, Advanced and Elite begin.
// "general" is the midpoint of the male and female columns and is used when the
// athlete has not told us their sex.
const MALE_BENCH = [0.50, 0.85, 1.25, 1.60];
const FEMALE_BENCH = [0.30, 0.50, 0.80, 1.05];
const MALE_SQUAT = [0.75, 1.25, 1.75, 2.25];
const FEMALE_SQUAT = [0.50, 0.85, 1.25, 1.60];
const MALE_DEADLIFT = [1.00, 1.50, 2.00, 2.50];
const FEMALE_DEADLIFT = [0.75, 1.10, 1.50, 1.90];
const MALE_OHP = [0.35, 0.55, 0.75, 1.00];
const FEMALE_OHP = [0.20, 0.35, 0.50, 0.65];

const midpoint = (a, b) => a.map((value, index) => Math.round(((value + b[index]) / 2) * 100) / 100);

const RATIOS = {
  bench: { male: MALE_BENCH, female: FEMALE_BENCH, general: midpoint(MALE_BENCH, FEMALE_BENCH) },
  squat: { male: MALE_SQUAT, female: FEMALE_SQUAT, general: midpoint(MALE_SQUAT, FEMALE_SQUAT) },
  deadlift: { male: MALE_DEADLIFT, female: FEMALE_DEADLIFT, general: midpoint(MALE_DEADLIFT, FEMALE_DEADLIFT) },
  ohp: { male: MALE_OHP, female: FEMALE_OHP, general: midpoint(MALE_OHP, FEMALE_OHP) }
};

const normalize = (name) => String(name ?? '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const EQUIPMENT = /\b(dumbbell|dumbbells|db|kettlebell|kb|cable|machine|band|bands|smith|landmine|belt squat)\b/;

const isBarbell = (text) => !EQUIPMENT.test(text);

export const STRENGTH_LIFTS = Object.freeze([
  {
    id: 'squat',
    label: 'Back Squat',
    short: 'Squat',
    ratios: RATIOS.squat,
    matches: (name) => {
      const text = normalize(name);
      return isBarbell(text)
        && /\bsquat\b/.test(text)
        && !/\b(front|overhead|zercher|split|bulgarian|sissy|jump|pistol|hack|goblet)\b/.test(text);
    }
  },
  {
    id: 'bench',
    label: 'Bench Press',
    short: 'Bench',
    ratios: RATIOS.bench,
    matches: (name) => {
      const text = normalize(name);
      return isBarbell(text)
        && /\bbench press\b/.test(text)
        && !/\b(incline|decline|close grip|floor|pin|board)\b/.test(text);
    }
  },
  {
    id: 'deadlift',
    label: 'Deadlift',
    short: 'Deadlift',
    ratios: RATIOS.deadlift,
    matches: (name) => {
      const text = normalize(name);
      return isBarbell(text)
        && /\bdeadlift\b/.test(text)
        && !/\b(romanian|stiff|stiff leg|rdl|single leg|one leg|trap bar|hex bar|deficit)\b/.test(text);
    }
  },
  {
    id: 'ohp',
    label: 'Overhead Press',
    short: 'OHP',
    ratios: RATIOS.ohp,
    matches: (name) => {
      const text = normalize(name);
      if (!isBarbell(text)) return false;
      if (/\b(push press|jerk|seated|behind the neck)\b/.test(text)) return false;
      return text === 'ohp' || /\b(overhead press|military press|strict press|standing press)\b/.test(text);
    }
  }
]);

const LIFT_BY_ID = STRENGTH_LIFTS.reduce((map, lift) => ({ ...map, [lift.id]: lift }), {});

export const classifyStrengthLift = (name) => {
  const lift = STRENGTH_LIFTS.find(config => config.matches(name));
  return lift ? lift.id : null;
};

export const genderKeyFor = (gender) => {
  const value = String(gender ?? '').toLowerCase();
  if (value === 'male' || value === 'm') return 'male';
  if (value === 'female' || value === 'f') return 'female';
  return 'general';
};

const round2 = (n) => Math.round(n * 100) / 100;
const roundHalfUp = (n) => Math.ceil(n * 2) / 2;

// Highest e1RM and the set that produced it, across every matching lift name.
const bestSetFor = (log, lift) => {
  let best = null;
  Object.values(log).forEach(entry => {
    if (!lift.matches(entry.exercise)) return;
    entry.sets.forEach(set => {
      const e1rm = estimateOneRepMax(set.weightKg, set.reps);
      if (e1rm === null) return;
      if (!best || e1rm > best.e1rm) {
        best = {
          e1rm,
          weightKg: set.weightKg,
          reps: set.reps,
          date: set.date
        };
      }
    });
  });
  return best;
};

const levelFor = (ratio, thresholds) => {
  let levelIndex = 0;
  thresholds.forEach((threshold, index) => {
    if (ratio >= threshold) levelIndex = index + 1;
  });
  return Math.min(levelIndex, LEVELS.length - 1);
};

/**
 * Place the athlete's big lifts on a bodyweight-relative ladder.
 *
 * @param {object} setLog - stored set log from progressiveOverload
 * @param {{ bodyWeightKg?: number|string, gender?: string }} options
 * @returns {object} ladder rows, coverage and one focus action
 */
export const getStrengthStandards = (setLog, { bodyWeightKg, gender = 'other' } = {}) => {
  const log = sanitizeSetLog(setLog);
  const parsedWeight = Number(bodyWeightKg);
  const weight = Number.isFinite(parsedWeight) && parsedWeight >= 30 && parsedWeight <= 300
    ? round2(parsedWeight)
    : null;
  const genderKey = genderKeyFor(gender);

  const lifts = STRENGTH_LIFTS.map(config => {
    const best = bestSetFor(log, config);
    const thresholds = config.ratios[genderKey];

    if (!best) {
      return {
        id: config.id,
        label: config.label,
        short: config.short,
        e1rm: null,
        ratio: null,
        levelIndex: 0,
        level: LEVELS[0],
        nextLevel: LEVELS[1],
        kgToNext: null,
        progress: 0,
        bestSet: null,
        status: 'empty'
      };
    }

    const ratio = weight ? best.e1rm / weight : null;
    const levelIndex = ratio === null ? 0 : levelFor(ratio, thresholds);
    const nextLevel = levelIndex < LEVELS.length - 1 ? LEVELS[levelIndex + 1] : null;
    const currentThreshold = levelIndex === 0 ? 0 : thresholds[levelIndex - 1];
    const nextThreshold = levelIndex < thresholds.length ? thresholds[levelIndex] : null;
    const progress = nextThreshold === null
      ? 1
      : Math.max(0, Math.min(1, (ratio - currentThreshold) / (nextThreshold - currentThreshold)));

    let kgToNext = null;
    if (nextThreshold !== null && weight) {
      kgToNext = Math.max(0, roundHalfUp(nextThreshold * weight - best.e1rm));
    }

    return {
      id: config.id,
      label: config.label,
      short: config.short,
      e1rm: best.e1rm,
      ratio: ratio === null ? null : round2(ratio),
      levelIndex,
      level: LEVELS[levelIndex],
      nextLevel,
      kgToNext,
      progress: round2(progress),
      bestSet: best,
      status: ratio === null ? 'tracked' : levelIndex >= LEVELS.length - 1 ? 'elite' : levelIndex === 0 ? 'base' : 'tracked'
    };
  });

  const tracked = lifts.filter(lift => lift.e1rm !== null);
  const bestTracked = tracked.reduce(
    (best, lift) => (!best || (lift.ratio ?? 0) > (best.ratio ?? 0) ? lift : best),
    null
  );

  let focus;
  if (!weight) {
    focus = {
      type: 'setup',
      text: 'Add your body weight in Profile so each lift can be measured against it.'
    };
  } else if (!tracked.length) {
    focus = {
      type: 'start',
      text: 'Log a straight-bar squat, bench press, deadlift or overhead press to see where you stand.'
    };
  } else if (tracked.every(lift => lift.levelIndex >= LEVELS.length - 1)) {
    focus = {
      type: 'elite',
      text: `Every lift you track is Elite for ${weight} kg bodyweight. Keep the loads and the technique — that is the hard part now.`
    };
  } else {
    const candidates = tracked.filter(lift => lift.kgToNext !== null);
    const closest = candidates.reduce(
      (best, lift) => (!best || lift.kgToNext < best.kgToNext ? lift : best),
      null
    );
    const lift = closest || bestTracked;
    const next = lift.nextLevel ? lift.nextLevel.label : 'the next level';
    focus = {
      type: 'milestone',
      liftId: lift.id,
      text: `${lift.label} is at ${formatKg(lift.e1rm)} estimated 1RM (${lift.ratio}× bodyweight). ${
        lift.kgToNext !== null ? `${formatKg(lift.kgToNext)} more unlocks ${next}.` : 'That is Elite territory.'
      }`
    };
  }

  return {
    bodyWeightKg: weight,
    genderKey,
    lifts,
    tracked: tracked.length,
    total: STRENGTH_LIFTS.length,
    bestLift: bestTracked,
    focus
  };
};

export const liftById = (id) => LIFT_BY_ID[id] || null;
