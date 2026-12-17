// Weekly nutrition review.
//
// The Nutrition tab only ever shows today. Once midnight passes, yesterday's
// calorie log is still in Firestore but the athlete can never see it again.
// This module turns the last seven daily logs into one honest picture:
//   - averages use only the days that were actually logged, never zero-filled gaps;
//   - a day counts as "on target" within +-10% of the calorie target, and
//     protein counts as "hit" at 90% of the protein target (same rules as the
//     weekly adherence scorecard, so the two screens agree);
//   - the focus line names one fix, or says the week was dialled in.
import { CALORIE_TOLERANCE, PROTEIN_FLOOR, getWindowDates } from './weeklyScorecard';
import { summarizeCalorieDay } from './nutritionWeek';

export const MIN_LOGGED_DAYS_FOR_PATTERN = 4;
export const PROTEIN_HIT_RATE = 0.6;
export const ON_TARGET_RATE = 0.6;

const WEEKDAY_SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const positiveNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const parseDateKey = (key) => {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
};

export const summarizeEntries = (entries) => summarizeCalorieDay({ entries });

// Overlay today's live entries on the loaded week so a meal just logged (or deleted)
// shows up in the review immediately, without another round of Firestore reads.
export const overlayToday = (days = [], todayKey, entries = []) => {
  const rest = (Array.isArray(days) ? days : []).filter(day => day && day.date !== todayKey);
  const summary = summarizeEntries(entries);
  return summary ? [...rest, { date: todayKey, ...summary }] : rest;
};

export const buildNutritionReview = ({ days = [], targets = {}, today = new Date() } = {}) => {
  const windowDates = getWindowDates(today);
  const inWindow = new Set(windowDates);
  const byDate = new Map();
  (Array.isArray(days) ? days : []).forEach(day => {
    if (day && typeof day.date === 'string' && inWindow.has(day.date) && !byDate.has(day.date)) {
      byDate.set(day.date, day);
    }
  });

  const targetCalories = positiveNumber(targets?.calories);
  const targetProtein = positiveNumber(targets?.protein);

  const dayRows = windowDates.map(date => {
    const raw = byDate.get(date);
    const parsed = parseDateKey(date);
    const meals = raw ? Math.max(0, Math.round(Number(raw.meals) || 0)) : 0;
    const cals = raw ? Math.max(0, Math.round(Number(raw.cals) || 0)) : 0;
    const protein = raw ? Math.max(0, Math.round(Number(raw.protein) || 0)) : 0;
    const carbs = raw ? Math.max(0, Math.round(Number(raw.carbs) || 0)) : 0;
    const fat = raw ? Math.max(0, Math.round(Number(raw.fat) || 0)) : 0;
    const logged = Boolean(raw) && (meals > 0 || cals > 0);

    let calorieStatus = 'none';
    if (logged && targetCalories) {
      if (cals < targetCalories * (1 - CALORIE_TOLERANCE)) calorieStatus = 'under';
      else if (cals > targetCalories * (1 + CALORIE_TOLERANCE)) calorieStatus = 'over';
      else calorieStatus = 'on';
    } else if (logged) {
      calorieStatus = 'unknown';
    }

    return {
      date,
      label: WEEKDAY_SHORT[parsed.getDay()],
      dayNum: parsed.getDate(),
      logged,
      meals,
      cals,
      protein,
      carbs,
      fat,
      caloriePct: logged && targetCalories ? Math.round((cals / targetCalories) * 100) : null,
      proteinPct: logged && targetProtein ? Math.round((protein / targetProtein) * 100) : null,
      calorieStatus,
      proteinHit: logged && targetProtein ? protein >= targetProtein * PROTEIN_FLOOR : null
    };
  });

  const loggedDays = dayRows.filter(day => day.logged);
  const daysLogged = loggedDays.length;
  const average = (key) => (daysLogged
    ? Math.round(loggedDays.reduce((sum, day) => sum + day[key], 0) / daysLogged)
    : null);

  const avgCalories = average('cals');
  const avgProtein = average('protein');
  const avgCarbs = average('carbs');
  const avgFat = average('fat');
  const calories = loggedDays.map(day => day.cals);

  const daysOnTarget = targetCalories
    ? loggedDays.filter(day => day.calorieStatus === 'on').length
    : null;
  const proteinHitDays = targetProtein
    ? loggedDays.filter(day => day.proteinHit === true).length
    : null;

  const minCalories = calories.length ? Math.min(...calories) : null;
  const maxCalories = calories.length ? Math.max(...calories) : null;

  const review = {
    windowDates,
    days: dayRows,
    daysLogged,
    daysMissed: windowDates.length - daysLogged,
    daysOnTarget,
    daysOver: loggedDays.filter(day => day.calorieStatus === 'over').length,
    daysUnder: loggedDays.filter(day => day.calorieStatus === 'under').length,
    proteinHitDays,
    avgCalories,
    avgProtein,
    avgCarbs,
    avgFat,
    minCalories,
    maxCalories,
    targetCalories,
    targetProtein,
    calorieDelta: avgCalories !== null && targetCalories ? avgCalories - targetCalories : null,
    proteinDelta: avgProtein !== null && targetProtein ? avgProtein - targetProtein : null
  };

  return { ...review, focus: buildFocus(review) };
};

const buildFocus = (review) => {
  const {
    daysLogged,
    daysMissed,
    daysOnTarget,
    proteinHitDays,
    avgCalories,
    avgProtein,
    minCalories,
    maxCalories,
    targetCalories,
    targetProtein
  } = review;

  if (daysLogged === 0) {
    return {
      id: 'start',
      tone: 'neutral',
      title: 'No meals logged yet',
      text: 'Log what you eat for a few days and this review will show your weekly pattern. One line in the chat is enough.'
    };
  }

  if (daysLogged < MIN_LOGGED_DAYS_FOR_PATTERN) {
    return {
      id: 'log-more',
      tone: 'neutral',
      title: `Log ${daysMissed} more day${daysMissed === 1 ? '' : 's'} next week`,
      text: `Only ${daysLogged} of 7 days logged, so this average can flatter you. Log roughly as you go for a full week before changing anything.`
    };
  }

  if (targetProtein && proteinHitDays !== null && proteinHitDays / daysLogged < PROTEIN_HIT_RATE) {
    const missed = daysLogged - proteinHitDays;
    return {
      id: 'protein',
      tone: 'watch',
      title: 'Protein fell short',
      text: `Protein landed under target on ${missed} of ${daysLogged} logged days, averaging ${avgProtein} g against ${targetProtein} g. Anchor each meal with a 30–40 g protein source; a shake alone covers about 30 g.`
    };
  }

  if (targetCalories && avgCalories !== null) {
    if (avgCalories > targetCalories * (1 + CALORIE_TOLERANCE)) {
      const over = avgCalories - targetCalories;
      return {
        id: 'trim',
        tone: 'watch',
        title: 'Calories ran high',
        text: `Calories averaged ${over} kcal a day over target (${avgCalories} vs ${targetCalories}). Find the drink or snack you repeat and trim 200–300 kcal there rather than skipping meals.`
      };
    }
    if (avgCalories < targetCalories * (1 - CALORIE_TOLERANCE)) {
      const under = targetCalories - avgCalories;
      return {
        id: 'fuel',
        tone: 'watch',
        title: 'Calories ran low',
        text: `Calories averaged ${under} kcal a day under target (${avgCalories} vs ${targetCalories}). Under-fuelling costs recovery and training quality; add a carb and protein snack on training days.`
      };
    }
    if (daysOnTarget !== null && daysOnTarget / daysLogged < ON_TARGET_RATE) {
      return {
        id: 'swings',
        tone: 'watch',
        title: 'Calories swung day to day',
        text: `Only ${daysOnTarget} of ${daysLogged} logged days landed within 10% of target, swinging from ${minCalories} to ${maxCalories} kcal. Repeat the same portions instead of alternating restrict and feast.`
      };
    }
  }

  const parts = [];
  if (targetCalories && avgCalories !== null) parts.push(`${avgCalories} kcal`);
  if (targetProtein && avgProtein !== null) parts.push(`${avgProtein} g protein`);
  const detail = parts.length ? ` (${parts.join(' and ')} on average)` : '';
  return {
    id: 'dialled',
    tone: 'good',
    title: parts.length === 2 ? 'Calories and protein both held' : 'Week dialled in',
    text: `All ${daysLogged} logged days stayed near target${detail}. Change nothing; repeat the same portions.`
  };
};
