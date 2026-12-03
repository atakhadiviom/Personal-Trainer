// Session time budget.
// The wizard asks how long a session may run (30/45/60/90 minutes) and the AI plan
// is asked to fit inside it. It often does not: eight lifts at 3×10 with 90 s rest
// is an hour and a quarter of clock time. This module converts a saved training day
// into real minutes — work, planned rest, station changes, warm-up and cool-down —
// compares it with the athlete's own limit, and names the smallest honest fix.
//
// Nothing is guessed into the plan: an unreadable duration is reported as unknown
// rather than counted as zero, and the trim advice never touches the first two
// lifts, which are the session's reason to exist.
import { parseRestSeconds } from './timer';
import { parseTargetSets } from './workoutSession';

// A rep takes about four seconds at a controlled tempo (roughly 1 s up, 3 s down).
// Ranges use their midpoint, "each side" doubles the count, and AMRAP is treated
// as a hard twelve. These are coaching estimates, not stopwatch readings.
export const SECONDS_PER_REP = 4;
export const AMRAP_REPS = 12;
export const DEFAULT_REPS = 10;
export const MAX_REPS_PER_SET = 40;

// Walking to the next station, loading the bar, adjusting a bench.
export const TRANSITION_SECONDS = 45;

export const DEFAULT_SESSION_MINUTES = 60;
export const MIN_SESSION_MINUTES = 10;
export const MAX_SESSION_MINUTES = 180;

// Where "tight" stops being a rounding error and becomes a real overrun.
export const TIGHT_RATIO = 1.1;

// Rest shorter than this is not worth compressing.
export const COMPRESS_REST_SECONDS = 60;

// The first two lifts carry the session; they are never offered up as a cut.
export const PROTECTED_LIFTS = 2;

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

/**
 * The athlete's session limit in minutes. Accepts 45, "45", "45 min" or "1h".
 * Anything unreadable falls back to the default rather than to zero.
 */
export const parseSessionMinutes = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return clamp(Math.round(value), MIN_SESSION_MINUTES, MAX_SESSION_MINUTES);
  }
  if (typeof value !== 'string' || !value.trim()) return DEFAULT_SESSION_MINUTES;
  const text = value.trim().toLowerCase();
  const hours = text.match(/(\d+(?:[.,]\d+)?)\s*(?:h\b|hr|hour)/);
  if (hours) {
    const minutes = Number(hours[1].replace(',', '.')) * 60;
    return clamp(Math.round(minutes), MIN_SESSION_MINUTES, MAX_SESSION_MINUTES);
  }
  const minutes = text.match(/(\d+(?:[.,]\d+)?)/);
  if (!minutes) return DEFAULT_SESSION_MINUTES;
  return clamp(Math.round(Number(minutes[1].replace(',', '.'))), MIN_SESSION_MINUTES, MAX_SESSION_MINUTES);
};

/**
 * A warm-up / cool-down duration in minutes. "5 min", "10 minutes", "90 sec".
 * Returns null when the text carries no readable time.
 */
export const parseDurationMinutes = (value) => {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim().toLowerCase();
  const seconds = text.match(/(\d+(?:[.,]\d+)?)\s*(?:s\b|sec|second)/);
  if (seconds && !/(min|m\b)/.test(text)) {
    return Number(seconds[1].replace(',', '.')) / 60;
  }
  const minutes = text.match(/(\d+(?:[.,]\d+)?)/);
  if (!minutes) return null;
  return Number(minutes[1].replace(',', '.'));
};

/**
 * Reps a working set actually contains: "10", "8-12" → 10, "AMRAP" → 12,
 * "8 each side" → 16. Unreadable text falls back to ten reps.
 */
export const parseRepTarget = (value) => {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return clamp(Math.round(value), 1, MAX_REPS_PER_SET);
  }
  const text = String(value ?? '').trim().toLowerCase();
  const perSide = /\b(each|per)\b/.test(text);
  const isAmrap = /\bamrap\b|\bmax(?:imum)?(?: reps)?\b|\bto failure\b/.test(text);
  if (!text) return DEFAULT_REPS;
  if (isAmrap) return AMRAP_REPS;
  const range = text.match(/(\d+)\s*-\s*(\d+)/);
  if (range) {
    const mid = (Number(range[1]) + Number(range[2])) / 2;
    return clamp(Math.round(mid * (perSide ? 2 : 1)), 1, MAX_REPS_PER_SET);
  }
  const single = text.match(/(\d+)/);
  if (!single) return DEFAULT_REPS;
  return clamp(Number(single[1]) * (perSide ? 2 : 1), 1, MAX_REPS_PER_SET);
};

/**
 * Clock time for one exercise: work plus the rest taken *between* its sets.
 * There is no rest after the last set — the next lift's setup takes over.
 */
export const estimateExerciseSeconds = (exercise = {}) => {
  const sets = parseTargetSets(exercise.sets);
  const reps = parseRepTarget(exercise.reps);
  const restSeconds = parseRestSeconds(exercise.rest);
  const workSeconds = sets * reps * SECONDS_PER_REP;
  const restSecondsTotal = Math.max(0, sets - 1) * restSeconds;
  return {
    sets,
    reps,
    restSeconds,
    workSeconds,
    restSecondsTotal,
    totalSeconds: workSeconds + restSecondsTotal + TRANSITION_SECONDS
  };
};

const sumDurations = (blocks) => {
  if (!Array.isArray(blocks)) return { minutes: 0, unknown: 0 };
  let minutes = 0;
  let unknown = 0;
  blocks.forEach(block => {
    const parsed = parseDurationMinutes(block?.duration);
    if (parsed === null) unknown += 1;
    else minutes += parsed;
  });
  return { minutes, unknown };
};

const statusFor = (estimatedMinutes, budgetMinutes) => {
  if (estimatedMinutes <= budgetMinutes) return 'fits';
  if (estimatedMinutes <= budgetMinutes * TIGHT_RATIO) return 'tight';
  return 'over';
};

/**
 * One training day against the athlete's session limit.
 *
 * @param {object} day - a plan day: { id, label, warmup, exercises, cooldown }
 * @param {{ sessionLength?: string|number }} options - the wizard's answer
 * @returns {{
 *   dayId: string, label: string, budgetMinutes: number,
 *   estimatedMinutes: number, workMinutes: number, restMinutes: number,
 *   warmupMinutes: number, cooldownMinutes: number, transitionMinutes: number,
 *   unknownDurations: number, status: 'fits'|'tight'|'over',
 *   overByMinutes: number, slackMinutes: number,
 *   exercises: Array<object>,
 *   compression: { lifts: number, savedMinutes: number, compressedMinutes: number, fits: boolean },
 *   trims: Array<object>, trimmedMinutes: number, trimmedFits: boolean,
 *   focus: { type: string, text: string }
 * }}
 */
export const getSessionBudget = (day = {}, { sessionLength } = {}) => {
  const budgetMinutes = parseSessionMinutes(sessionLength);
  const exercises = Array.isArray(day?.exercises) ? day.exercises : [];
  const warmup = sumDurations(day?.warmup);
  const cooldown = sumDurations(day?.cooldown);

  const estimated = exercises.map((exercise, index) => {
    const estimate = estimateExerciseSeconds(exercise);
    return {
      index,
      name: String(exercise?.name || `Exercise ${index + 1}`),
      sets: estimate.sets,
      reps: estimate.reps,
      restSeconds: estimate.restSeconds,
      minutes: Math.round(estimate.totalSeconds / 60),
      seconds: estimate.totalSeconds,
      workSeconds: estimate.workSeconds,
      restSecondsTotal: estimate.restSecondsTotal,
      // Room to take a lift's rest down without making the set harder.
      compressibleRestSeconds: Math.max(0, estimate.restSeconds - COMPRESS_REST_SECONDS)
        * Math.max(0, estimate.sets - 1)
    };
  });

  const exerciseSeconds = estimated.reduce((sum, item) => sum + item.seconds, 0);
  const totalSeconds = exerciseSeconds + (warmup.minutes + cooldown.minutes) * 60;
  const estimatedMinutes = Math.round(totalSeconds / 60);

  const workSeconds = estimated.reduce((sum, item) => sum + item.workSeconds, 0);
  const restSecondsTotal = estimated.reduce((sum, item) => sum + item.restSecondsTotal, 0);
  const transitionSeconds = estimated.length * TRANSITION_SECONDS;

  // Rest compression is the cheapest fix: it costs no planned volume.
  const compressible = estimated.reduce((sum, item) => sum + item.compressibleRestSeconds, 0);
  const compression = {
    lifts: estimated.filter(item => item.restSeconds > COMPRESS_REST_SECONDS).length,
    savedMinutes: Math.round(compressible / 60),
    compressedMinutes: Math.round((totalSeconds - compressible) / 60),
    fits: false
  };
  compression.fits = compression.compressedMinutes <= budgetMinutes && compression.savedMinutes > 0;

  const status = statusFor(estimatedMinutes, budgetMinutes);

  // Then accessories, worst-value first: fewest sets, latest in the session. A trim
  // list is only offered when rest compression cannot close the gap, and only if
  // dropping those lifts actually lands inside the limit.
  const candidates = estimated
    .filter(item => item.index >= PROTECTED_LIFTS)
    .sort((a, b) => (a.sets - b.sets) || (b.index - a.index));

  const trims = [];
  let trimmedSeconds = totalSeconds;
  if (estimatedMinutes > budgetMinutes && !compression.fits) {
    candidates.forEach(item => {
      if (trimmedSeconds / 60 <= budgetMinutes) return;
      trims.push({ name: item.name, index: item.index, sets: item.sets, minutes: item.minutes });
      trimmedSeconds -= item.seconds;
    });
  }
  const trimmedMinutes = Math.round(trimmedSeconds / 60);
  const trimmedFits = trims.length > 0 && trimmedMinutes <= budgetMinutes;
  // A trim plan that still overruns is not a plan: report the split instead.
  const keptTrims = trimmedFits ? trims : [];
  const overByMinutes = Math.max(0, estimatedMinutes - budgetMinutes);
  const slackMinutes = Math.max(0, budgetMinutes - estimatedMinutes);

  let focus;
  if (estimatedMinutes === 0) {
    focus = { type: 'empty', text: 'No exercises on this day yet — nothing to time.' };
  } else if (status === 'fits') {
    focus = {
      type: 'fits',
      text: `Fits your ${budgetMinutes}-minute limit with ${slackMinutes} min to spare.`
    };
  } else if (status === 'tight') {
    focus = {
      type: 'tight',
      text: `Runs about ${overByMinutes} min past your ${budgetMinutes}-minute limit — leave on time by cutting the last lift's final set.`
    };
  } else if (compression.fits) {
    focus = {
      type: 'compress',
      text: `Cap rest at ${COMPRESS_REST_SECONDS}s on ${compression.lifts} ${compression.lifts === 1 ? 'lift' : 'lifts'} to save ~${compression.savedMinutes} min and land at ~${compression.compressedMinutes} min.`
    };
  } else if (trimmedFits) {
    const names = trims.map(trim => trim.name).join(', ');
    focus = {
      type: 'trim',
      text: `Over by ${overByMinutes} min: drop ${names} to land near ${trimmedMinutes} min.`
    };
  } else {
    const mainMinutes = estimated
      .slice(0, PROTECTED_LIFTS)
      .reduce((sum, item) => sum + item.seconds, 0) / 60;
    focus = {
      type: 'split',
      text: `Even the first ${Math.min(PROTECTED_LIFTS, estimated.length)} lifts need ~${Math.round(mainMinutes)} min; this day wants more than ${budgetMinutes} — split it across two sessions.`
    };
  }

  return {
    dayId: String(day?.id || 'day1'),
    label: String(day?.label || 'Training day'),
    budgetMinutes,
    estimatedMinutes,
    workMinutes: Math.round(workSeconds / 60),
    restMinutes: Math.round(restSecondsTotal / 60),
    warmupMinutes: Math.round(warmup.minutes),
    cooldownMinutes: Math.round(cooldown.minutes),
    transitionMinutes: Math.round(transitionSeconds / 60),
    unknownDurations: warmup.unknown + cooldown.unknown,
    status,
    overByMinutes,
    slackMinutes,
    exercises: estimated,
    compression,
    trims: keptTrims,
    trimmedMinutes,
    trimmedFits,
    focus
  };
};

/**
 * The whole week at a glance: how many days fit, which day is worst, and what the
 * athlete's real average session costs.
 */
export const getWeekBudget = (schedule, { sessionLength } = {}) => {
  const days = (Array.isArray(schedule) ? schedule : [])
    .filter(day => day && Array.isArray(day.exercises) && day.exercises.length > 0)
    .map(day => getSessionBudget(day, { sessionLength }));
  const budgetMinutes = parseSessionMinutes(sessionLength);
  const fits = days.filter(day => day.status === 'fits').length;
  const tight = days.filter(day => day.status === 'tight').length;
  const over = days.filter(day => day.status === 'over').length;
  const totalMinutes = days.reduce((sum, day) => sum + day.estimatedMinutes, 0);
  const worst = days.reduce(
    (found, day) => (!found || day.overByMinutes > found.overByMinutes ? day : found),
    null
  );

  let focus;
  if (days.length === 0) {
    focus = { type: 'empty', text: 'No training days to time in this week.' };
  } else if (over === 0 && tight === 0) {
    focus = {
      type: 'fits',
      text: `All ${days.length} sessions fit inside ${budgetMinutes} minutes — average ${Math.round(totalMinutes / days.length)} min.`
    };
  } else if (over === 0) {
    focus = {
      type: 'tight',
      text: `${tight} of ${days.length} sessions run to the edge of your ${budgetMinutes}-minute limit — start them on time.`
    };
  } else {
    focus = {
      type: 'over',
      text: `${over} of ${days.length} sessions overrun; worst is ${worst.label} at ~${worst.estimatedMinutes} min. ${worst.focus.text}`
    };
  }

  return {
    budgetMinutes,
    days,
    totalMinutes,
    averageMinutes: days.length ? Math.round(totalMinutes / days.length) : 0,
    fits,
    tight,
    over,
    worstDay: worst,
    focus
  };
};
