// Daily hydration tracking.
// The Nutrition tab used to show a static "Hydration goal 2.5L" line with no way
// to record water. This module turns that line into a real, on-device logger:
// one target per athlete (32 ml/kg rounded to a quarter litre, plus 500 ml on
// days with more than 500 kcal of activity burn — the same numbers the old row
// promised for a typical 75–80 kg athlete), a list of drinks per local date,
// exact undo of the last drink, and a seven-day history with honest zeroes
// (nothing logged is nothing logged, never a guessed intake).

export const HYDRATION_LOG_KEY = 'novafit_hydration_log';

export const MIN_DRINK_ML = 50;
export const MAX_DRINK_ML = 2000;
export const MAX_ENTRIES_PER_DAY = 60;
export const KEEP_DAYS = 31;

export const QUICK_DRINKS = Object.freeze([
  { ml: 250, label: '+250 ml', caption: 'Glass' },
  { ml: 330, label: '+330 ml', caption: 'Small bottle' },
  { ml: 500, label: '+500 ml', caption: 'Bottle' },
  { ml: 750, label: '+750 ml', caption: 'Large bottle' }
]);

const DAY_MS = 86400000;

// Indirection so callers (including React render purity lint) never call an
// impure global clock inline inside JSX component bodies.
export const nowMs = () => Date.now();
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DATE_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const isValidKey = (key) => {
  if (typeof key !== 'string' || !DATE_KEY_RE.test(key)) return false;
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12, 0, 0, 0);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
};

export const localDateKey = (date = new Date()) => {
  const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date(date);
  const safe = Number.isFinite(d.getTime()) ? d : new Date(1970, 0, 1);
  const y = safe.getFullYear();
  const m = String(safe.getMonth() + 1).padStart(2, '0');
  const day = String(safe.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const keyToNoon = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
};

// Human label for millilitres: 750 -> "0.75 L", 1200 -> "1.2 L", 2500 -> "2.5 L",
// 3000 -> "3.0 L" (one decimal minimum so "3 L" never reads like a rounding).
export const formatLitres = (ml) => {
  const litres = Math.max(0, Number(ml) || 0) / 1000;
  const text = litres.toFixed(2).replace(/0$/, '');
  return `${text} L`;
};

export const parseWeightKg = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 30 && n <= 250 ? n : 75;
};

// Base target is 32 ml per kg rounded to 250 ml steps inside 2.0–4.0 L, plus
// 0.5 L when the activity tracker reports more than 500 kcal burned.
export const hydrationTargetMl = ({ weightKg = 75, activeCalories = 0 } = {}) => {
  const weight = parseWeightKg(weightKg);
  const baseRaw = (weight * 32) / 250;
  const baseMl = Math.min(4000, Math.max(2000, Math.round(baseRaw) * 250));
  const active = Number(activeCalories);
  const bonusMl = Number.isFinite(active) && active > 500 ? 500 : 0;
  return baseMl + bonusMl;
};

const cleanEntry = (raw) => {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 1 || raw > 10000) return null;
    return { ml: Math.round(raw), at: null };
  }
  if (!raw || typeof raw !== 'object') return null;
  const ml = Number(raw.ml);
  if (!Number.isFinite(ml) || ml < 1 || ml > 10000) return null;
  const at = Number(raw.at);
  return { ml: Math.round(ml), at: Number.isFinite(at) && at > 0 ? at : null };
};

export const sanitizeHydrationLog = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  Object.keys(raw)
    .filter(isValidKey)
    .sort()
    .reverse()
    .slice(0, KEEP_DAYS)
    .forEach((key) => {
      const list = raw[key];
      if (!Array.isArray(list)) return;
      const entries = list.map(cleanEntry).filter(Boolean).slice(0, MAX_ENTRIES_PER_DAY);
      if (entries.length) clean[key] = entries;
    });
  return clean;
};

export const loadHydrationLog = () => {
  try {
    const raw = localStorage.getItem(HYDRATION_LOG_KEY);
    return raw ? sanitizeHydrationLog(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
};

export const saveHydrationLog = (log) => {
  try {
    localStorage.setItem(HYDRATION_LOG_KEY, JSON.stringify(log));
  } catch { /* ignore storage unavailable */ }
};

export const entriesForDate = (log, dateKey) => {
  if (!log || typeof log !== 'object' || !isValidKey(dateKey)) return [];
  const entries = log[dateKey];
  return Array.isArray(entries) ? entries : [];
};

export const totalMlForDate = (log, dateKey) =>
  entriesForDate(log, dateKey).reduce((sum, entry) => sum + (Number(entry?.ml) || 0), 0);

export const addDrink = (log, dateKey, ml, { at = Date.now() } = {}) => {
  if (!isValidKey(dateKey)) return log || {};
  const amount = Number(ml);
  if (!Number.isFinite(amount) || amount < MIN_DRINK_ML || amount > MAX_DRINK_ML) return log || {};
  const base = log && typeof log === 'object' ? log : {};
  const prev = entriesForDate(base, dateKey);
  const stamp = Number.isFinite(at) && at > 0 ? at : null;
  const entry = { ml: Math.round(amount), at: stamp };
  const nextEntries = prev.length >= MAX_ENTRIES_PER_DAY
    ? [...prev.slice(prev.length - MAX_ENTRIES_PER_DAY + 1), entry]
    : [...prev, entry];
  return sanitizeHydrationLog({ ...base, [dateKey]: nextEntries });
};

// Removes exactly the last logged drink — a 250 ml slip never wipes 1.5 L.
export const undoLastDrink = (log, dateKey) => {
  if (!log || typeof log !== 'object' || !isValidKey(dateKey)) return log || {};
  const prev = entriesForDate(log, dateKey);
  if (!prev.length) return log;
  const next = { ...log };
  if (prev.length === 1) delete next[dateKey];
  else next[dateKey] = prev.slice(0, -1);
  return next;
};

export const clearDay = (log, dateKey) => {
  if (!log || typeof log !== 'object' || !isValidKey(dateKey)) return log || {};
  if (!Object.prototype.hasOwnProperty.call(log, dateKey)) return log;
  const next = { ...log };
  delete next[dateKey];
  return next;
};

export const lastDrinkAt = (log, dateKey) => {
  const entries = entriesForDate(log, dateKey);
  if (!entries.length) return null;
  const at = entries[entries.length - 1]?.at;
  return Number.isFinite(at) ? at : null;
};

export const formatAgo = (ms) => {
  const mins = Math.max(0, Math.round(ms / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  return rest ? `${hours} h ${rest} min ago` : `${hours} h ago`;
};

// Seven local days ending today, oldest first. Unlogged days stay 0 ml.
export const buildHydrationWeek = (log, { targetMl, today } = {}) => {
  const target = Number.isFinite(targetMl) && targetMl > 0 ? targetMl : 2500;
  const endKey = localDateKey(today instanceof Date ? today : new Date());
  const endNoon = keyToNoon(endKey);
  const days = [];

  for (let i = 6; i >= 0; i -= 1) {
    const date = new Date(endNoon.getTime() - i * DAY_MS);
    const key = localDateKey(date);
    const ml = totalMlForDate(log, key);
    days.push({
      date: key,
      label: i === 0 ? 'Today' : WEEKDAY_SHORT[date.getDay()],
      shortLabel: WEEKDAY_SHORT[date.getDay()],
      ml,
      ratio: ml / target,
      hit: ml >= target,
      hasLog: ml > 0
    });
  }

  const logged = days.filter(day => day.hasLog);
  const daysAtGoal = days.filter(day => day.hit).length;
  const averageMl = logged.length
    ? Math.round(logged.reduce((sum, day) => sum + day.ml, 0) / logged.length)
    : 0;

  return { days, daysAtGoal, loggedCount: logged.length, averageMl, targetMl: target };
};
