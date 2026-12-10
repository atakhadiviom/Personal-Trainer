// Daily readiness.
//
// The app already reads last night's sleep, the athlete's resting heart rate and a
// 7-day : 4-week training load ratio. Separately none of them means much: one bad
// night does not make someone overtrained, and one easy week does not make them
// fresh. This engine grades the signals the app can actually see, refuses to invent
// a score when a signal is missing, and returns one action for today's session.
//
// Nothing here invents biological data. HRV is used only when the athlete's device
// actually shares it; otherwise resting heart rate stands in and the card says so.

import { toDateKey } from './streaks';

export const READINESS_STORAGE_KEY = 'novafit_readiness_log';
export const RESTING_HR_STORAGE_KEY = 'novafit_resting_hr_log';
export const READINESS_EVENT = 'novafit:readiness-change';

export const READINESS_HISTORY_DAYS = 7;
export const READINESS_LOG_LIMIT = 30;
export const RESTING_HR_LOG_LIMIT = 21;
export const RESTING_HR_BASELINE_SAMPLES = 3;

// Sleep carries the most weight because it is the signal the athlete can still fix
// before the session; load is the context, not the verdict.
export const SIGNAL_WEIGHTS = Object.freeze({ sleep: 50, hr: 30, load: 20 });

export const READINESS_BANDS = Object.freeze([
  { id: 'primed', label: 'Primed', min: 80, color: 'var(--accent-green)', blurb: 'Sleep, heart rate and load all line up.' },
  { id: 'ready', label: 'Ready', min: 65, color: 'var(--accent-cyan)', blurb: 'Nothing is arguing for a change today.' },
  { id: 'caution', label: 'Caution', min: 50, color: 'var(--accent-orange)', blurb: 'One signal is asking for a cheaper session.' },
  { id: 'recover', label: 'Recover', min: 0, color: 'var(--terracotta)', blurb: 'Two or more signals point the same way.' }
]);

const UNKNOWN_BAND = Object.freeze({
  id: 'unknown',
  label: 'No data',
  min: 0,
  color: 'var(--text-dim)',
  blurb: 'Connect a health source or log a session to start.'
});

const MIN_HR_BPM = 25;
const MAX_HR_BPM = 220;
const MAX_SLEEP_HOURS = 24;

const round1 = (n) => Math.round(n * 10) / 10;
const round = (n) => Math.round(n);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

const toNumber = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value !== 'string') return Number.NaN;
  const match = value.trim().replace(',', '.').match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : Number.NaN;
};

const safeStorage = () => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
};

const emit = (name, detail) => {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  } catch {
    /* CustomEvent unavailable (older jsdom, SSR) — the caller still has the value. */
  }
};

/**
 * Accepts 7.5, "7.5", "7h 30m", "7 h", "450 min". Returns hours or null.
 */
export const parseSleepHours = (value) => {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 && value <= MAX_SLEEP_HOURS ? round1(value) : null;
  }
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim().toLowerCase();
  const hours = text.match(/(\d+(?:[.,]\d+)?)\s*h/);
  const minutes = text.match(/(\d+)\s*m/);
  if (hours && minutes) {
    const total = Number(hours[1].replace(',', '.')) + Number(minutes[1]) / 60;
    return total > 0 && total <= MAX_SLEEP_HOURS ? round1(total) : null;
  }
  if (text.includes('min')) {
    const mins = toNumber(text);
    if (!Number.isFinite(mins) || mins <= 0) return null;
    const total = mins / 60;
    return total <= MAX_SLEEP_HOURS ? round1(total) : null;
  }
  const num = toNumber(text);
  if (!Number.isFinite(num) || num <= 0 || num > MAX_SLEEP_HOURS) return null;
  return round1(num);
};

/**
 * Accepts 54, "54", "54 bpm". Returns whole beats per minute or null.
 */
export const parseRestingHr = (value) => {
  const num = toNumber(value);
  if (!Number.isFinite(num)) return null;
  const bpm = round(num);
  if (bpm < MIN_HR_BPM || bpm > MAX_HR_BPM) return null;
  return bpm;
};

/**
 * Median of a numeric list. Returns null on an empty list.
 */
export const median = (values = []) => {
  const clean = values.filter(n => Number.isFinite(n)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 0 ? round1((clean[mid - 1] + clean[mid]) / 2) : clean[mid];
};

const sleepPoints = (hours) => {
  if (hours >= 8.5) return 50;
  if (hours >= 8) return 48;
  if (hours >= 7) return 44;
  if (hours >= 6.5) return 36;
  if (hours >= 6) return 30;
  if (hours >= 5.5) return 22;
  if (hours >= 5) return 16;
  return 8;
};

const sleepNote = (hours) => {
  if (hours >= 7) return 'Inside the 7–9 h window.';
  if (hours >= 6) return 'Short of 7 h — train the plan, not a record.';
  if (hours >= 5) return 'A short night; keep the last set in reserve.';
  return 'Very little sleep. The session can stay, the intensity can drop.';
};

const buildSleep = (hours) => {
  const parsed = parseSleepHours(hours);
  if (parsed === null) {
    return {
      id: 'sleep',
      label: 'Sleep',
      icon: 'moon',
      max: SIGNAL_WEIGHTS.sleep,
      points: 0,
      state: 'missing',
      value: null,
      valueLabel: 'No sleep data',
      note: 'Connect Google Fit, or log sleep in Health, to grade it.'
    };
  }
  const points = sleepPoints(parsed);
  return {
    id: 'sleep',
    label: 'Sleep',
    icon: 'moon',
    max: SIGNAL_WEIGHTS.sleep,
    points,
    state: points >= 36 ? 'good' : 'poor',
    value: parsed,
    valueLabel: `${parsed} h`,
    note: sleepNote(parsed)
  };
};

const hrPointsFromDelta = (delta) => {
  if (delta <= -3) return 30;
  if (delta <= 1) return 26;
  if (delta <= 3) return 20;
  if (delta <= 6) return 12;
  if (delta <= 9) return 6;
  return 2;
};

const hrvPointsFromRatio = (ratio) => {
  if (ratio >= 1.08) return 30;
  if (ratio >= 0.98) return 26;
  if (ratio >= 0.9) return 18;
  if (ratio >= 0.8) return 8;
  return 2;
};

const buildHr = ({ restingHr, restingHrBaseline, hrvMs, hrvBaseline }) => {
  const hrv = toNumber(hrvMs);
  const hrvBase = toNumber(hrvBaseline);
  if (Number.isFinite(hrv) && hrv > 0 && Number.isFinite(hrvBase) && hrvBase > 0) {
    const ratioValue = round1(hrv / hrvBase);
    const points = hrvPointsFromRatio(ratioValue);
    const percent = round((hrv / hrvBase) * 100);
    return {
      id: 'hr',
      label: 'HRV',
      icon: 'heart',
      max: SIGNAL_WEIGHTS.hr,
      points,
      state: points >= 26 ? 'good' : points >= 18 ? 'ok' : 'poor',
      source: 'hrv',
      value: round(hrv),
      valueLabel: `${round(hrv)} ms`,
      note: ratioValue >= 0.98
        ? `${percent}% of your baseline variability.`
        : `${percent}% of your baseline variability — the nervous system is still working.`
    };
  }

  const bpm = parseRestingHr(restingHr);
  const baseline = parseRestingHr(restingHrBaseline);

  if (bpm === null) {
    return {
      id: 'hr',
      label: 'Resting HR',
      icon: 'heart',
      max: SIGNAL_WEIGHTS.hr,
      points: 0,
      state: 'missing',
      source: 'rhr',
      value: null,
      valueLabel: 'No heart rate',
      note: 'Needs a resting heart rate from Google Fit or a wearable.'
    };
  }

  if (baseline === null) {
    return {
      id: 'hr',
      label: 'Resting HR',
      icon: 'heart',
      max: SIGNAL_WEIGHTS.hr,
      points: 0,
      state: 'missing',
      source: 'rhr',
      value: bpm,
      valueLabel: `${bpm} bpm`,
      note: 'Reading stored. A baseline needs a few days before it can judge anything.'
    };
  }

  const delta = bpm - baseline;
  const points = hrPointsFromDelta(delta);
  let note;
  if (delta <= -3) note = `${Math.abs(delta)} bpm under your ${baseline} bpm baseline — recovered.`;
  else if (delta <= 1) note = `Level with your ${baseline} bpm baseline.`;
  else if (delta <= 3) note = `${delta} bpm over baseline — watch it, do not panic.`;
  else note = `${delta} bpm over your ${baseline} bpm baseline — a real stress signal.`;

  return {
    id: 'hr',
    label: 'Resting HR',
    icon: 'heart',
    max: SIGNAL_WEIGHTS.hr,
    points,
    state: points >= 26 ? 'good' : points >= 20 ? 'ok' : 'poor',
    source: 'rhr',
    value: bpm,
    baseline,
    delta,
    valueLabel: `${bpm} bpm`,
    note
  };
};

const loadPointsFromRatio = (ratio) => {
  if (ratio < 0.6) return 10;
  if (ratio < 0.8) return 16;
  if (ratio <= 1.3) return 20;
  if (ratio <= 1.5) return 12;
  return 4;
};

const buildLoad = (summary = {}) => {
  const ratioValue = typeof summary === 'number' ? summary : summary.ratio;
  const ratio = Number.isFinite(ratioValue) ? round1(ratioValue) : null;
  const consecutiveDays = Number.isFinite(summary?.consecutiveDays) ? summary.consecutiveDays : 0;

  if (ratio === null) {
    return {
      id: 'load',
      label: 'Training load',
      icon: 'chart',
      max: SIGNAL_WEIGHTS.load,
      points: 0,
      state: 'missing',
      value: null,
      valueLabel: 'No load ratio',
      note: 'Log a few sessions and the 7-day : 4-week ratio appears.'
    };
  }

  let points = loadPointsFromRatio(ratio);
  let note;
  if (ratio < 0.6) note = `${ratio}× your 4-week load — very light recently.`;
  else if (ratio < 0.8) note = `${ratio}× — a lighter week than usual.`;
  else if (ratio <= 1.3) note = `${ratio}× — inside the 0.8–1.3 building zone.`;
  else if (ratio <= 1.5) note = `${ratio}× — above the building zone.`;
  else note = `${ratio}× your 4-week load — a spike, not a plan.`;

  // Six days straight is its own stressor even when the tonnage looks reasonable.
  if (consecutiveDays >= 6 && points > 12) {
    points = 12;
    note = `${consecutiveDays} training days in a row, on top of ${ratio}× load.`;
  }

  return {
    id: 'load',
    label: 'Training load',
    icon: 'chart',
    max: SIGNAL_WEIGHTS.load,
    points,
    state: points >= 20 ? 'good' : points >= 12 ? 'ok' : 'poor',
    value: ratio,
    valueLabel: `${ratio}×`,
    note
  };
};

export const getReadinessBand = (score) => {
  if (!Number.isFinite(score)) return UNKNOWN_BAND;
  return READINESS_BANDS.find(band => score >= band.min) || READINESS_BANDS[READINESS_BANDS.length - 1];
};

// A single signal is a nudge, never a verdict: it cannot claim "primed" and it
// cannot tell someone to skip training.
const guardBand = (band, presentCount) => {
  if (presentCount >= 2) return band;
  if (band.id === 'primed') return READINESS_BANDS.find(b => b.id === 'ready');
  if (band.id === 'recover') return READINESS_BANDS.find(b => b.id === 'caution');
  return band;
};

const ACTIONS = Object.freeze({
  connect: {
    type: 'connect',
    title: 'Not enough to judge yet',
    text: 'Connect Google Fit for sleep and resting heart rate, and log one session. Two signals make this score worth reading.'
  },
  push: {
    type: 'push',
    title: 'Take the top of the range',
    text: 'Everything is lined up: work at the top of each rep range and hold the last set to 1 rep in reserve, not 3.'
  },
  proceed: {
    type: 'proceed',
    title: 'Run the day as written',
    text: 'Nothing argues for a change. Keep the planned loads and stop the final set with 1–2 reps left.'
  },
  trim: {
    type: 'trim',
    title: 'Keep the main lifts, trim the tail',
    text: 'Keep the first two lifts untouched, drop the last set of the final accessory and cap rest at 75 s. Full main work, cheaper session.'
  },
  recover: {
    type: 'recover',
    title: 'Trade intensity for recovery',
    text: 'Do 30–40 min easy Zone 2 plus mobility instead of the planned session, or take the rest day. The next quality session is worth more than today’s grind.'
  }
});

const singleSignalAction = (band) => ({
  type: 'provisional',
  title: 'One signal only — a nudge, not a verdict',
  text: band.id === 'recover'
    ? 'Only one signal is available and it is poor. Keep the session, hold the last set in reserve and check again tomorrow before changing the week.'
    : 'Only one signal is available. Train as planned; this score sharpens once sleep, heart rate and load are all readable.'
});

/**
 * Grade today.
 *
 * @param {object} input
 * @param {string|number} input.sleepHours - last night
 * @param {string|number} input.restingHr - today's resting heart rate
 * @param {string|number} input.restingHrBaseline - the athlete's own recent baseline
 * @param {string|number} [input.hrvMs] - overnight HRV, when the device shares it
 * @param {string|number} [input.hrvBaseline]
 * @param {object|number} [input.trainingLoad] - getAcuteChronicLoad() summary, or a ratio
 * @param {Date} [input.today]
 */
export const getReadiness = ({
  sleepHours = null,
  restingHr = null,
  restingHrBaseline = null,
  hrvMs = null,
  hrvBaseline = null,
  trainingLoad = null,
  today = new Date()
} = {}) => {
  const components = [
    buildSleep(sleepHours),
    buildHr({ restingHr, restingHrBaseline, hrvMs, hrvBaseline }),
    buildLoad(trainingLoad ?? {})
  ];

  const present = components.filter(component => component.state !== 'missing');
  const earned = present.reduce((sum, component) => sum + component.points, 0);
  const available = present.reduce((sum, component) => sum + component.max, 0);
  const score = available > 0 ? clamp(round((earned / available) * 100), 0, 100) : null;

  const confidence = present.length >= 3 ? 'high' : present.length === 2 ? 'partial' : present.length === 1 ? 'low' : 'none';
  const rawBand = getReadinessBand(score);
  const band = guardBand(rawBand, present.length);

  let action;
  if (score === null) action = ACTIONS.connect;
  else if (present.length === 1) action = singleSignalAction(rawBand);
  else if (band.id === 'primed') action = ACTIONS.push;
  else if (band.id === 'ready') action = ACTIONS.proceed;
  else if (band.id === 'caution') action = ACTIONS.trim;
  else action = ACTIONS.recover;

  const drag = present.reduce((worst, component) => {
    const lost = component.max - component.points;
    if (!worst || lost > worst.lost) return { id: component.id, label: component.label, lost, component };
    return worst;
  }, null);

  return {
    date: toDateKey(today),
    score,
    band,
    confidence,
    provisional: confidence !== 'high',
    components,
    presentIds: present.map(component => component.id),
    missingIds: components.filter(component => component.state === 'missing').map(component => component.id),
    earned,
    available,
    drag: drag ? {
      id: drag.id,
      label: drag.label,
      lost: drag.lost,
      text: `Biggest drag: ${drag.label}, ${drag.lost} points short of its ${drag.component.max}.`
    } : null,
    action
  };
};

/**
 * The athlete's own resting heart rate baseline: the median of the last readings,
 * today excluded, so today's number is compared with the days before it.
 */
export const getRestingHrBaseline = (readings = [], { today = new Date() } = {}) => {
  const todayKey = toDateKey(today);
  const usable = (Array.isArray(readings) ? readings : [])
    .filter(entry => entry && entry.date !== todayKey)
    .map(entry => parseRestingHr(entry.bpm))
    .filter(bpm => bpm !== null)
    .slice(-READINESS_HISTORY_DAYS);
  return {
    baseline: median(usable),
    samples: usable.length,
    ready: usable.length >= RESTING_HR_BASELINE_SAMPLES
  };
};

export const loadRestingHr = (storage = safeStorage()) => {
  if (!storage) return [];
  try {
    const parsed = JSON.parse(storage.getItem(RESTING_HR_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(entry => entry && typeof entry.date === 'string' && parseRestingHr(entry.bpm) !== null)
      .map(entry => ({ date: entry.date, bpm: parseRestingHr(entry.bpm) }))
      .slice(-RESTING_HR_LOG_LIMIT);
  } catch {
    return [];
  }
};

/**
 * Store today's resting heart rate once per day. Returns the saved list.
 */
export const recordRestingHr = (bpm, { storage = safeStorage(), today = new Date() } = {}) => {
  const parsed = parseRestingHr(bpm);
  if (parsed === null) return loadRestingHr(storage);
  const date = toDateKey(today);
  const existing = loadRestingHr(storage).filter(entry => entry.date !== date);
  const next = [...existing, { date, bpm: parsed }].slice(-RESTING_HR_LOG_LIMIT);
  if (storage) {
    try {
      storage.setItem(RESTING_HR_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* quota or private mode — the reading still counts for this session */
    }
  }
  emit(READINESS_EVENT, { type: 'hr', readings: next });
  return next;
};

export const loadReadinessHistory = (storage = safeStorage()) => {
  if (!storage) return [];
  try {
    const parsed = JSON.parse(storage.getItem(READINESS_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(entry => entry && typeof entry.date === 'string' && Number.isFinite(entry.score))
      .map(entry => ({
        date: entry.date,
        score: clamp(round(entry.score), 0, 100),
        band: typeof entry.band === 'string' ? entry.band : getReadinessBand(entry.score).id,
        signals: Array.isArray(entry.signals) ? entry.signals : []
      }))
      .slice(-READINESS_LOG_LIMIT);
  } catch {
    return [];
  }
};

/**
 * Save today's score, replacing an earlier save from the same day (the athlete may
 * reconnect a source or log a session later and the number should update, not stack).
 */
export const saveReadiness = (result, { storage = safeStorage(), today = new Date() } = {}) => {
  if (!result || !Number.isFinite(result.score)) return loadReadinessHistory(storage);
  const date = toDateKey(today);
  const entry = {
    date,
    score: result.score,
    band: result.band?.id || getReadinessBand(result.score).id,
    signals: Array.isArray(result.presentIds) ? result.presentIds : []
  };
  const existing = loadReadinessHistory(storage).filter(item => item.date !== date);
  const next = [...existing, entry].slice(-READINESS_LOG_LIMIT);
  if (storage) {
    try {
      storage.setItem(READINESS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore quota */
    }
  }
  emit(READINESS_EVENT, { type: 'readiness', entry });
  return next;
};

/** Subscribe to readiness saves, including from another tab of the app. */
export const onReadinessChange = (callback) => {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {};
  const handler = (event) => {
    if (typeof callback === 'function') callback(event?.detail || null);
  };
  window.addEventListener(READINESS_EVENT, handler);
  return () => window.removeEventListener(READINESS_EVENT, handler);
};

/**
 * Save a score when the caller already holds its parts (keeps effect dependencies
 * to plain primitives). Returns the saved history.
 */
export const saveReadinessScore = (score, bandId, presentIds = [], options = {}) => saveReadiness(
  {
    score,
    band: { id: bandId },
    presentIds: Array.isArray(presentIds) ? presentIds : []
  },
  options
);

const shiftDate = (date, days) => {
  const copy = new Date(date instanceof Date ? date.getTime() : new Date(date).getTime());
  copy.setDate(copy.getDate() + days);
  return copy;
};

/**
 * Last seven days of saved scores, oldest first, with gaps kept as null so the
 * strip tells the truth about missed days.
 */
export const summarizeReadinessHistory = (history = [], { today = new Date() } = {}) => {
  const byDate = new Map();
  (Array.isArray(history) ? history : []).forEach(entry => {
    if (entry && typeof entry.date === 'string' && Number.isFinite(entry.score)) {
      byDate.set(entry.date, entry);
    }
  });

  const days = [];
  for (let offset = READINESS_HISTORY_DAYS - 1; offset >= 0; offset -= 1) {
    const date = toDateKey(shiftDate(today, -offset));
    const entry = byDate.get(date) || null;
    days.push({
      date,
      label: new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'narrow' }),
      score: entry ? entry.score : null,
      band: entry ? entry.band : null
    });
  }

  const scored = days.filter(day => Number.isFinite(day.score));
  const average = scored.length
    ? round(scored.reduce((sum, day) => sum + day.score, 0) / scored.length)
    : null;

  let trend = 'none';
  let delta = null;
  if (scored.length >= 2) {
    const half = Math.floor(scored.length / 2);
    const early = scored.slice(0, half);
    const late = scored.slice(scored.length - half);
    const earlyAvg = early.reduce((sum, day) => sum + day.score, 0) / early.length;
    const lateAvg = late.reduce((sum, day) => sum + day.score, 0) / late.length;
    delta = round(lateAvg - earlyAvg);
    if (delta >= 4) trend = 'up';
    else if (delta <= -4) trend = 'down';
    else trend = 'flat';
  }

  return {
    days,
    daysLogged: scored.length,
    average,
    trend,
    delta,
    today: days[days.length - 1] || null
  };
};
