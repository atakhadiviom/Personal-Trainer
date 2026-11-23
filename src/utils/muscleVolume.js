// Weekly muscle-group volume.
// The set log already knows every hard set the athlete logged. This module names
// the primary muscle behind each lift and counts the current Monday–Sunday week
// against a weekly-set guardrail, so the dashboard can say "chest 18, back 6"
// instead of only showing tonnage.
//
// A set is counted once, for the lift's primary muscle: a bench set is chest
// volume, not chest + triceps + front delts. That keeps the numbers readable and
// makes the guardrail a floor, not a ceiling — compound work trains more than the
// primary group, and the card says so.
import { sanitizeSetLog } from './progressiveOverload';
import { detectPattern } from './substitution';
import { toDateKey } from './streaks';
import { startOfWeek, formatShortDate } from './workoutHistory';

// General hypertrophy guardrail. Ten hard sets a week is a common floor for a
// muscle to grow; past roughly twenty, extra sets buy fatigue more than size for
// most lifters. Arms, calves and glutes sit a little lower, direct core work lower
// still. These are coaching ranges, not lab measurements.
export const MUSCLE_GROUPS = Object.freeze([
  { id: 'chest', label: 'Chest', min: 10, max: 20 },
  { id: 'back', label: 'Back', min: 10, max: 20 },
  { id: 'shoulders', label: 'Shoulders', min: 8, max: 20 },
  { id: 'biceps', label: 'Biceps', min: 8, max: 16 },
  { id: 'triceps', label: 'Triceps', min: 8, max: 16 },
  { id: 'quads', label: 'Quads', min: 10, max: 20 },
  { id: 'hamstrings', label: 'Hamstrings', min: 8, max: 16 },
  { id: 'glutes', label: 'Glutes', min: 8, max: 16 },
  { id: 'calves', label: 'Calves', min: 8, max: 16 },
  { id: 'core', label: 'Core', min: 6, max: 16 }
]);

export const MUSCLE_IDS = Object.freeze(MUSCLE_GROUPS.map(group => group.id));

export const MUSCLE_LABELS = Object.freeze(
  MUSCLE_GROUPS.reduce((labels, group) => ({ ...labels, [group.id]: group.label }), {})
);

const groupById = MUSCLE_GROUPS.reduce(
  (map, group) => ({ ...map, [group.id]: group }),
  {}
);

// Movement pattern → primary muscle. Reuses the substitution detector so a lift
// is classified the same way everywhere in the app, including free-text names.
const PATTERN_MUSCLE = Object.freeze({
  'horizontal-push': 'chest',
  'chest-fly': 'chest',
  'vertical-push': 'shoulders',
  'lateral-raise': 'shoulders',
  'rear-delt': 'shoulders',
  'horizontal-pull': 'back',
  'vertical-pull': 'back',
  shrug: 'back',
  squat: 'quads',
  lunge: 'quads',
  'quad-extension': 'quads',
  hinge: 'hamstrings',
  'hamstring-curl': 'hamstrings',
  'hip-abduction': 'glutes',
  'hip-adduction': 'glutes',
  biceps: 'biceps',
  triceps: 'triceps',
  calf: 'calves',
  core: 'core'
  // Grip/carry work is deliberately unmapped: it is not a hypertrophy set.
});

const normalize = (name) => String(name ?? '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

// Names whose primary muscle the pattern alone gets wrong.
const GLUTE_WORDS = /\b(glute|glutes|hip thrust|pull through)\b/;
const GLUTE_HAM_WORDS = /\b(glute ham|ghr)\b/;

/**
 * Primary muscle group for a free-text exercise name, or null when the lift is
 * not recognised. Unknown lifts are reported, never guessed into a group.
 */
export const classifyMuscle = (name) => {
  const text = normalize(name);
  if (!text) return null;
  if (GLUTE_HAM_WORDS.test(text)) return 'hamstrings';
  if (GLUTE_WORDS.test(text)) return 'glutes';
  const pattern = detectPattern(name);
  return pattern ? PATTERN_MUSCLE[pattern] || null : null;
};

export const muscleLabelFor = (name) => {
  const id = classifyMuscle(name);
  return id ? MUSCLE_LABELS[id] : null;
};

const addDays = (date, days) => {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d;
};

const statusFor = (sets, group) => {
  if (sets === 0) return 'empty';
  if (sets < group.min) return 'low';
  if (sets > group.max) return 'high';
  return 'on';
};

const setCount = (n) => `${n} ${n === 1 ? 'set' : 'sets'}`;

/**
 * Weekly hard sets per primary muscle.
 *
 * @param {object} setLog - the stored set log from progressiveOverload
 * @param {{ today?: Date }} options - injectable clock for tests
 * @returns {{
 *   weekStart: string, weekEnd: string, weekLabel: string,
 *   totalSets: number, mappedSets: number, unmappedSets: number,
 *   groups: Array<object>, focus: { type: string, groupId: string|null, text: string },
 *   coverage: { trainedGroups: number, onTarget: number, lowGroups: number, highGroups: number },
 *   unmappedLifts: Array<{ exercise: string, sets: number }>
 * }}
 */
export const getWeeklyMuscleVolume = (setLog, { today = new Date() } = {}) => {
  const clean = sanitizeSetLog(setLog);
  const weekStartDate = startOfWeek(today);
  const weekStart = toDateKey(weekStartDate);
  const weekEnd = toDateKey(addDays(weekStartDate, 6));

  const counts = MUSCLE_IDS.reduce((map, id) => ({ ...map, [id]: 0 }), {});
  const unmapped = new Map();
  let totalSets = 0;
  let mappedSets = 0;

  Object.values(clean).forEach(entry => {
    const muscle = classifyMuscle(entry.exercise);
    entry.sets.forEach(set => {
      if (set.date < weekStart || set.date > weekEnd) return;
      totalSets += 1;
      if (muscle) {
        counts[muscle] += 1;
        mappedSets += 1;
      } else {
        unmapped.set(entry.exercise, (unmapped.get(entry.exercise) || 0) + 1);
      }
    });
  });

  const groups = MUSCLE_GROUPS.map(group => {
    const sets = counts[group.id];
    return {
      ...group,
      sets,
      status: statusFor(sets, group),
      toMin: Math.max(0, group.min - sets),
      overMax: Math.max(0, sets - group.max)
    };
  });

  const trained = groups.filter(group => group.sets > 0);
  const low = trained
    .filter(group => group.status === 'low')
    .sort((a, b) => b.toMin - a.toMin || a.sets - b.sets);
  const high = trained
    .filter(group => group.status === 'high')
    .sort((a, b) => b.overMax - a.overMax);

  let focus;
  if (totalSets === 0) {
    focus = {
      type: 'start',
      groupId: null,
      text: 'Log your first working sets this week and the muscle map fills in.'
    };
  } else if (!trained.length) {
    focus = {
      type: 'start',
      groupId: null,
      text: 'No recognised lift yet — log a bench press, squat or row and the map fills in.'
    };
  } else if (low.length) {
    const group = low[0];
    focus = {
      type: 'low',
      groupId: group.id,
      text: `${group.label} is ${setCount(group.sets)} — add ${setCount(group.toMin)} at your next session to reach the ${group.min}-set floor.`
    };
  } else if (high.length) {
    const group = high[0];
    const lightest = trained
      .filter(other => other.id !== group.id)
      .sort((a, b) => a.sets - b.sets)[0];
    focus = {
      type: 'high',
      groupId: group.id,
      text: lightest
        ? `${group.label} is at ${setCount(group.sets)} — above the ${group.max}-set ceiling. Hold it there and give the next sets to ${lightest.label.toLowerCase()}.`
        : `${group.label} is at ${setCount(group.sets)} — above the ${group.max}-set ceiling. Hold it there this week.`
    };
  } else {
    focus = {
      type: 'balanced',
      groupId: null,
      text: 'Every muscle you trained this week sits inside the guardrail. Keep the same split next week.'
    };
  }

  return {
    weekStart,
    weekEnd,
    weekLabel: `${formatShortDate(weekStartDate)} – ${formatShortDate(addDays(weekStartDate, 6))}`,
    totalSets,
    mappedSets,
    unmappedSets: totalSets - mappedSets,
    groups,
    focus,
    coverage: {
      trainedGroups: trained.length,
      onTarget: trained.filter(group => group.status === 'on').length,
      lowGroups: low.length,
      highGroups: high.length
    },
    unmappedLifts: [...unmapped.entries()]
      .map(([exercise, sets]) => ({ exercise, sets }))
      .sort((a, b) => b.sets - a.sets || a.exercise.localeCompare(b.exercise))
  };
};

export const getGroup = (id) => groupById[id] || null;
