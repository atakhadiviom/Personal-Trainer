// Milestone log.
// The app already ranks lifts, times sessions and maps volume — but nothing names the
// moments worth remembering: the first session of a new lift, the day an estimated
// max moved, the heaviest set so far, the biggest session moved. This module replays
// the set log date by date, walks each exercise forward through its own history and
// emits an event whenever a real record falls.
//
// Everything is derived from the existing set log: no new storage, no network calls.
// Two rules keep it honest — a bodyweight set (0 kg) never produces a load or volume
// record, and a record only counts when it actually beats the previous best, never
// when it merely matches it.
import {
  sanitizeSetLog,
  estimateOneRepMax,
  formatKg
} from './progressiveOverload';
import { toDateKey, daysBetween } from './streaks';

export const DEFAULT_WINDOW_WEEKS = 12;
export const RECENT_DAYS = 7;
export const MAX_MILESTONES = 40;

export const MILESTONE_TYPES = Object.freeze({
  debut: { id: 'debut', label: 'First session', icon: 'zap' },
  e1rm: { id: 'e1rm', label: 'Strength record', icon: 'trending' },
  weight: { id: 'weight', label: 'Heaviest set', icon: 'dumbbell' },
  volume: { id: 'volume', label: 'Session volume', icon: 'chart' }
});

const TYPE_ORDER = { e1rm: 0, weight: 1, volume: 2, debut: 3 };
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const round1 = (n) => Math.round(n * 10) / 10;

const keyToNoon = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
};

const formatShortDate = (key) => {
  const d = keyToNoon(key);
  return `${MONTH_LABELS[d.getMonth()]} ${d.getDate()}`;
};

const formatTonnage = (kg) => `${Math.round(kg).toLocaleString('en-US')} kg`;

// One date's worth of one exercise: its best set, its best estimate and its tonnage.
const summarizeSession = (sets) => {
  let topWeight = 0;
  let topReps = 0;
  let e1rm = null;
  let e1rmSet = null;
  let tonnage = 0;
  let reps = 0;

  sets.forEach(set => {
    tonnage += set.weightKg * set.reps;
    reps += set.reps;
    if (set.weightKg > topWeight || (set.weightKg === topWeight && set.reps > topReps)) {
      topWeight = set.weightKg;
      topReps = set.reps;
    }
    const estimate = estimateOneRepMax(set.weightKg, set.reps);
    if (estimate !== null && (e1rm === null || estimate > e1rm)) {
      e1rm = estimate;
      e1rmSet = set;
    }
  });

  return {
    topWeight: round1(topWeight),
    topReps,
    e1rm,
    e1rmSet,
    tonnage: Math.round(tonnage),
    reps,
    sets: sets.length
  };
};

// Future-dated sets are dropped: a milestone is something that already happened.
const groupByDate = (sets, todayKey) => {
  const byDate = new Map();
  sets.forEach(set => {
    if (todayKey && set.date > todayKey) return;
    if (!byDate.has(set.date)) byDate.set(set.date, []);
    byDate.get(set.date).push(set);
  });
  return [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
};

const describeE1rm = (session, previous) => {
  const set = session.e1rmSet;
  const delta = previous === null ? null : round1(session.e1rm - previous);
  const base = `${formatKg(session.e1rm)} estimated 1RM from ${formatKg(set.weightKg)} × ${set.reps}`;
  if (delta === null) return `${base} — your first strength marker on this lift.`;
  return `${base} — +${delta} kg over your previous best of ${formatKg(previous)}.`;
};

const describeWeight = (session, previous) => {
  const delta = previous > 0 ? round1(session.topWeight - previous) : null;
  const base = `Heaviest set yet: ${formatKg(session.topWeight)} × ${session.topReps}`;
  return delta && delta > 0
    ? `${base} — ${delta} kg over your previous best.`
    : `${base}.`;
};

const describeVolume = (session, previous) => `${formatTonnage(session.tonnage)} moved in one session — ${formatKg(round1(session.tonnage - previous))} more than your previous best.`;

/**
 * Every record event in the set log, oldest first. Exported so the card can window it
 * and tests can assert on the raw events.
 */
export const collectMilestones = (setLog, { today = new Date() } = {}) => {
  const log = sanitizeSetLog(setLog);
  const todayKey = toDateKey(today);
  const events = [];
  const bests = {};

  Object.entries(log).forEach(([key, entry]) => {
    const sessions = groupByDate(entry.sets, todayKey);
    let bestE1rm = null;
    let bestWeight = 0;
    let bestTonnage = 0;

    sessions.forEach(([date, sets], index) => {
      const session = summarizeSession(sets);
      const base = {
        key,
        exercise: entry.exercise,
        date,
        dateLabel: formatShortDate(date),
        daysAgo: daysBetween(date, todayKey)
      };

      if (index === 0) {
        events.push({
          ...base,
          id: `debut-${key}-${date}`,
          type: 'debut',
          detail: `First logged session — ${session.sets} ${session.sets === 1 ? 'set' : 'sets'}, ${formatTonnage(session.tonnage)} moved.`,
          value: null,
          previous: null,
          delta: null
        });
      } else {
        if (session.e1rm !== null && (bestE1rm === null || session.e1rm > bestE1rm)) {
          events.push({
            ...base,
            id: `e1rm-${key}-${date}`,
            type: 'e1rm',
            detail: describeE1rm(session, bestE1rm),
            value: session.e1rm,
            previous: bestE1rm,
            delta: bestE1rm === null ? null : round1(session.e1rm - bestE1rm)
          });
        }
        if (session.topWeight > 0 && session.topWeight > bestWeight) {
          events.push({
            ...base,
            id: `weight-${key}-${date}`,
            type: 'weight',
            detail: describeWeight(session, bestWeight),
            value: session.topWeight,
            previous: bestWeight || null,
            delta: bestWeight > 0 ? round1(session.topWeight - bestWeight) : null
          });
        }
        if (session.tonnage > 0 && session.tonnage > bestTonnage) {
          events.push({
            ...base,
            id: `volume-${key}-${date}`,
            type: 'volume',
            detail: describeVolume(session, bestTonnage),
            value: session.tonnage,
            previous: bestTonnage || null,
            delta: bestTonnage > 0 ? session.tonnage - bestTonnage : null
          });
        }
      }

      if (session.e1rm !== null) bestE1rm = bestE1rm === null ? session.e1rm : Math.max(bestE1rm, session.e1rm);
      bestWeight = Math.max(bestWeight, session.topWeight);
      bestTonnage = Math.max(bestTonnage, session.tonnage);
    });

    bests[key] = {
      exercise: entry.exercise,
      e1rm: bestE1rm,
      weight: bestWeight,
      tonnage: bestTonnage,
      sessions: sessions.length,
      lastDate: sessions.length ? sessions[sessions.length - 1][0] : null,
      lastE1rm: sessions.length
        ? summarizeSession(sessions[sessions.length - 1][1]).e1rm
        : null
    };
  });

  return { events, bests, todayKey };
};

const isStillBest = (event, bests) => {
  const best = bests[event.key];
  if (!best || event.value === null) return false;
  if (event.type === 'e1rm') return best.e1rm !== null && event.value >= best.e1rm;
  if (event.type === 'weight') return event.value >= best.weight;
  if (event.type === 'volume') return event.value >= best.tonnage;
  return false;
};

// The nearest record an athlete can take back: smallest positive gap between the last
// session's estimate and the all-time best on that lift.
const buildFocus = (bests) => {
  const candidates = Object.values(bests)
    .filter(item => item.e1rm !== null && item.lastE1rm !== null && item.e1rm > item.lastE1rm)
    .map(item => ({ ...item, gap: round1(item.e1rm - item.lastE1rm) }))
    .sort((a, b) => a.gap - b.gap);

  if (candidates.length) {
    const nearest = candidates[0];
    return {
      type: 'closest',
      exercise: nearest.exercise,
      text: `${nearest.exercise} is ${formatKg(nearest.gap)} of estimated 1RM from tying your best of ${formatKg(nearest.e1rm)}.`
    };
  }

  const tracked = Object.values(bests).filter(item => item.e1rm !== null);
  if (tracked.length) {
    return {
      type: 'ahead',
      exercise: tracked[0].exercise,
      text: 'Every ranked lift is already at its best. Add a rep or a small jump this week and the next milestone lands here.'
    };
  }

  return {
    type: 'start',
    exercise: null,
    text: 'Log your first working sets — your first session, then your first record, land here.'
  };
};

/**
 * The milestone log the dashboard shows: windowed, newest first, counted and flagged.
 */
export const getMilestones = (setLog, {
  today = new Date(),
  windowWeeks = DEFAULT_WINDOW_WEEKS
} = {}) => {
  const weeks = Number.isFinite(Number(windowWeeks)) && Number(windowWeeks) > 0
    ? Math.floor(Number(windowWeeks))
    : DEFAULT_WINDOW_WEEKS;
  const { events, bests } = collectMilestones(setLog, { today });
  const windowDays = weeks * 7;

  const inWindow = events
    .filter(event => event.daysAgo >= 0 && event.daysAgo <= windowDays)
    .map(event => ({
      ...event,
      typeLabel: MILESTONE_TYPES[event.type].label,
      icon: MILESTONE_TYPES[event.type].icon,
      stillBest: isStillBest(event, bests)
    }))
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return TYPE_ORDER[a.type] - TYPE_ORDER[b.type];
    });

  const counts = { total: inWindow.length, e1rm: 0, weight: 0, volume: 0, debut: 0 };
  inWindow.forEach(event => { counts[event.type] += 1; });
  const hidden = Math.max(0, inWindow.length - MAX_MILESTONES);

  const recentCount = inWindow.filter(event => event.daysAgo <= RECENT_DAYS).length;
  const tracked = Object.values(bests);
  const firstDate = events.length ? events.reduce((oldest, event) => (event.date < oldest ? event.date : oldest), events[0].date) : null;

  return {
    windowWeeks: weeks,
    sinceLabel: firstDate ? `since ${formatShortDate(firstDate)}` : 'no sets yet',
    milestones: inWindow.slice(0, MAX_MILESTONES),
    counts,
    hidden,
    recentCount,
    trackedExercises: tracked.length,
    totalSessions: tracked.reduce((sum, item) => sum + item.sessions, 0),
    focus: buildFocus(bests)
  };
};
