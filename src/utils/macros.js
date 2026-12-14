// Custom macro targets.
//
// The calorie tab has always shown four rings against targets nobody could change:
// protein was bodyweight x 2 and carbs/fat were fixed percentages. Pro has promised
// "Custom Macro Targets" since it shipped, so this module owns the whole question:
// what should today's numbers be, is a set of numbers internally consistent, and
// what does the athlete still need to eat.
//
// Rules that keep it honest:
//   - a suggested target always adds up to its own calorie number;
//   - a saved custom target is never silently repaired — invalid numbers are refused;
//   - the card warns, it never blocks, when a split is unusual but coherent;
//   - custom grams are read only for a Pro subscriber, so a lapsed plan falls back
//     to the suggestion instead of quietly keeping a paid feature.

export const MACRO_STORAGE_KEY = 'novafit_macro_targets';
export const MACRO_EVENT = 'novafit:macro-targets-change';
export const TARGETS_VERSION = 1;

export const KCAL_PER_GRAM = Object.freeze({ protein: 4, carbs: 4, fat: 9 });
export const DEFAULT_PROTEIN_PER_KG = 2;
export const DEFAULT_FAT_SHARE = 0.25;

export const PROTEIN_MIN_PER_KG = 1.2;
export const PROTEIN_MAX_PER_KG = 3;
export const MIN_FAT_PER_KG = 0.5;
export const MIN_CARBS_G = 50;
export const DRIFT_TOLERANCE = 0.1;

export const CALORIE_LIMITS = Object.freeze({ min: 800, max: 6000 });
export const GRAM_LIMITS = Object.freeze({ min: 0, max: 1000 });

export const SOURCE_RECOMMENDED = 'recommended';
export const SOURCE_CUSTOM = 'custom';

export const MACRO_PRESETS = Object.freeze([
  {
    id: 'balanced',
    label: 'Balanced',
    shares: { protein: 30, carbs: 40, fat: 30 },
    blurb: 'Even split, easy to hold for months.'
  },
  {
    id: 'high-protein',
    label: 'High protein',
    shares: { protein: 35, carbs: 40, fat: 25 },
    blurb: 'Protein first while carbs still fuel hard sets.'
  },
  {
    id: 'lower-carb',
    label: 'Lower carb',
    shares: { protein: 40, carbs: 25, fat: 35 },
    blurb: 'Fewer carbs, more fat for fuel.'
  },
  {
    id: 'endurance',
    label: 'Endurance fuel',
    shares: { protein: 25, carbs: 55, fat: 20 },
    blurb: 'Carbs first for long or repeated sessions.'
  }
]);

const PRESET_BY_ID = new Map(MACRO_PRESETS.map(preset => [preset.id, preset]));

const round = (n) => Math.round(n);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

const safeStorage = () => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
};

const isPositiveNumber = (n) => Number.isFinite(n) && n > 0;

// Accepts 165, "165", "165 g", "2,000" or "2 000". Anything else is NaN.
export const parseMacroNumber = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value !== 'string') return Number.NaN;
  const cleaned = value.trim().replace(/[\s,]/g, '').replace(/(kcal|cal|g)$/i, '');
  if (!cleaned) return Number.NaN;
  if (!/^\d*\.?\d+$/.test(cleaned)) return Number.NaN;
  return Number(cleaned);
};

// Same calorie rule the rest of the app already used, kept in one place.
export const recommendCalories = ({ weightKg = 75, goal } = {}) => {
  const weight = isPositiveNumber(Number(weightKg)) ? Number(weightKg) : 75;
  const multiplier = goal === 'fatloss' ? 22 : 30;
  return round(weight * multiplier);
};

// The default target the app shows when nobody has set their own.
// Protein leads, fat takes a quarter of the budget, carbs take what is left, so the
// four numbers always add up to the calorie target.
export const recommendTargets = ({ weightKg = 75, goal, calories } = {}) => {
  const weight = isPositiveNumber(Number(weightKg)) ? Number(weightKg) : 75;
  const cals = clamp(
    round(isPositiveNumber(Number(calories)) ? Number(calories) : recommendCalories({ weightKg: weight, goal })),
    CALORIE_LIMITS.min,
    CALORIE_LIMITS.max
  );

  const proteinCeiling = Math.max(20, round((cals * 0.45) / KCAL_PER_GRAM.protein));
  const protein = Math.min(Math.max(1, round(weight * DEFAULT_PROTEIN_PER_KG)), proteinCeiling);

  let fat = Math.max(20, round((cals * DEFAULT_FAT_SHARE) / KCAL_PER_GRAM.fat));
  let carbs = round((cals - protein * KCAL_PER_GRAM.protein - fat * KCAL_PER_GRAM.fat) / KCAL_PER_GRAM.carbs);

  // A very small athlete on a very small budget: trim fat to its floor before carbs.
  if (carbs < 0) {
    const fatFloor = Math.max(20, round(weight * MIN_FAT_PER_KG));
    const roomForFat = round((cals - protein * KCAL_PER_GRAM.protein) / KCAL_PER_GRAM.fat);
    fat = Math.max(fatFloor, Math.min(fat, Math.max(fatFloor, roomForFat)));
    carbs = Math.max(0, round((cals - protein * KCAL_PER_GRAM.protein - fat * KCAL_PER_GRAM.fat) / KCAL_PER_GRAM.carbs));
  }

  return {
    calories: cals,
    protein,
    carbs,
    fat,
    source: SOURCE_RECOMMENDED,
    presetId: null,
    presetLabel: null
  };
};

export const getPreset = (presetId) => PRESET_BY_ID.get(presetId) || null;

// A preset is a share of the calorie target. Protein and fat round first; carbs take
// the remainder, so choosing a preset never moves the calorie number.
export const presetTargets = (presetId, calories) => {
  const preset = getPreset(presetId);
  const cals = clamp(round(Number(calories)), CALORIE_LIMITS.min, CALORIE_LIMITS.max);
  if (!preset || !isPositiveNumber(cals)) return null;

  const protein = Math.max(1, round((cals * preset.shares.protein) / 100 / KCAL_PER_GRAM.protein));
  const fat = Math.max(1, round((cals * preset.shares.fat) / 100 / KCAL_PER_GRAM.fat));
  const carbs = Math.max(0, round((cals - protein * KCAL_PER_GRAM.protein - fat * KCAL_PER_GRAM.fat) / KCAL_PER_GRAM.carbs));

  return { calories: cals, protein, carbs, fat, presetId: preset.id, presetLabel: preset.label };
};

export const macroCalories = ({ protein = 0, carbs = 0, fat = 0 } = {}) =>
  round(
    (Number(protein) || 0) * KCAL_PER_GRAM.protein +
    (Number(carbs) || 0) * KCAL_PER_GRAM.carbs +
    (Number(fat) || 0) * KCAL_PER_GRAM.fat
  );

// Whole percentages that always total 100, so the split line never reads 101%.
export const macroShares = ({ protein = 0, carbs = 0, fat = 0 } = {}) => {
  const kcal = {
    protein: Math.max(0, Number(protein) || 0) * KCAL_PER_GRAM.protein,
    carbs: Math.max(0, Number(carbs) || 0) * KCAL_PER_GRAM.carbs,
    fat: Math.max(0, Number(fat) || 0) * KCAL_PER_GRAM.fat
  };
  const total = kcal.protein + kcal.carbs + kcal.fat;
  if (total <= 0) return { protein: 0, carbs: 0, fat: 0 };

  const keys = ['protein', 'carbs', 'fat'];
  const raw = keys.map(key => ({ key, value: (kcal[key] / total) * 100 }));
  const out = {};
  raw.forEach(({ key, value }) => { out[key] = Math.floor(value); });
  let remainder = 100 - keys.reduce((sum, key) => sum + out[key], 0);
  const byFraction = [...raw].sort((a, b) => (b.value % 1) - (a.value % 1));
  let index = 0;
  while (remainder > 0) {
    out[byFraction[index % byFraction.length].key] += 1;
    remainder -= 1;
    index += 1;
  }
  return out;
};

export const formatMacroSplit = (targets = {}) => {
  const shares = macroShares(targets);
  return `${shares.protein}/${shares.carbs}/${shares.fat}`;
};

// Validates a draft. Errors stop a save; warnings never do.
// `weightKg` is optional: without it the per-kilogram checks are skipped instead of guessed.
export const validateMacroTargets = (input = {}, { weightKg } = {}) => {
  const errors = [];
  const warnings = [];
  const values = {};

  const check = (field, limits, label) => {
    const n = parseMacroNumber(input[field]);
    if (!Number.isFinite(n)) {
      errors.push({ field, message: `Enter a number for ${label}.` });
      return null;
    }
    if (n < limits.min || n > limits.max) {
      const range = `${limits.min.toLocaleString('en-US')}–${limits.max.toLocaleString('en-US')}`;
      errors.push({ field, message: `${label} must be between ${range}${field === 'calories' ? ' kcal' : ' g'}.` });
      return null;
    }
    return Math.round(n);
  };

  values.calories = check('calories', CALORIE_LIMITS, 'Calories');
  values.protein = check('protein', GRAM_LIMITS, 'Protein');
  values.carbs = check('carbs', GRAM_LIMITS, 'Carbs');
  values.fat = check('fat', GRAM_LIMITS, 'Fat');

  if (values.protein === 0) errors.push({ field: 'protein', message: 'Protein cannot be zero.' });
  if (values.fat === 0) errors.push({ field: 'fat', message: 'Fat cannot be zero.' });

  if (errors.length === 0) {
    const total = macroCalories(values);
    if (total <= 0) {
      errors.push({ field: 'protein', message: 'The macros add up to no calories at all.' });
    }

    const drift = total - values.calories;
    if (values.calories > 0 && Math.abs(drift) > values.calories * DRIFT_TOLERANCE) {
      warnings.push({
        id: 'drift',
        message: `Your macros add up to ${total.toLocaleString('en-US')} kcal, ${Math.abs(drift).toLocaleString('en-US')} ${drift > 0 ? 'above' : 'below'} the ${values.calories.toLocaleString('en-US')} kcal target.`
      });
    }

    const weight = Number(weightKg);
    if (isPositiveNumber(weight) && values.protein > 0) {
      const perKg = values.protein / weight;
      if (perKg < PROTEIN_MIN_PER_KG) {
        warnings.push({
          id: 'protein-low',
          message: `${perKg.toFixed(1)} g/kg protein is below the 1.2 g/kg floor that usually protects muscle.`
        });
      } else if (perKg > PROTEIN_MAX_PER_KG) {
        warnings.push({
          id: 'protein-high',
          message: `${perKg.toFixed(1)} g/kg is more protein than most lifters need; 1.2–3.0 g/kg covers it.`
        });
      }
      if (values.fat > 0 && values.fat / weight < MIN_FAT_PER_KG) {
        warnings.push({
          id: 'fat-low',
          message: `${(values.fat / weight).toFixed(1)} g/kg fat is a very low floor for hormones and recovery.`
        });
      }
    }

    if (values.carbs < MIN_CARBS_G) {
      warnings.push({
        id: 'carbs-low',
        message: `Under ${MIN_CARBS_G} g of carbs leaves little fuel for hard sets.`
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    values: errors.length === 0 ? values : null
  };
};

// Stored shape: { version, calories, protein, carbs, fat, presetId, updatedAt }.
// Anything that cannot be read back is treated as "no custom target".
export const sanitizeMacroTargets = (raw) => {
  let source = raw;
  if (typeof raw === 'string') {
    try {
      source = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!source || typeof source !== 'object') return null;

  const { values, valid } = validateMacroTargets(source);
  if (!valid) return null;

  const preset = getPreset(source.presetId);
  return {
    version: TARGETS_VERSION,
    calories: values.calories,
    protein: values.protein,
    carbs: values.carbs,
    fat: values.fat,
    presetId: preset ? preset.id : null,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : null
  };
};

export const loadMacroTargets = (storage = safeStorage()) => {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    return sanitizeMacroTargets(storage.getItem(MACRO_STORAGE_KEY));
  } catch {
    return null;
  }
};

const announce = (targets) => {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(MACRO_EVENT, { detail: targets }));
    }
  } catch {
    /* a missing event bus must not break saving */
  }
};

export const saveMacroTargets = (targets, storage = safeStorage()) => {
  const clean = sanitizeMacroTargets(targets);
  if (!clean) return null;
  const saved = { ...clean, updatedAt: new Date().toISOString() };
  if (!storage || typeof storage.setItem !== 'function') return saved;
  try {
    storage.setItem(MACRO_STORAGE_KEY, JSON.stringify(saved));
    announce(saved);
    return saved;
  } catch {
    return null;
  }
};

export const clearMacroTargets = (storage = safeStorage()) => {
  if (!storage || typeof storage.removeItem !== 'function') return false;
  try {
    storage.removeItem(MACRO_STORAGE_KEY);
    announce(null);
    return true;
  } catch {
    return false;
  }
};

export const onMacroTargetsChange = (callback) => {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {};
  const handler = (event) => callback?.(event?.detail ?? loadMacroTargets());
  window.addEventListener(MACRO_EVENT, handler);
  return () => window.removeEventListener(MACRO_EVENT, handler);
};

// The one entry point every screen should use, so the plan tab and the calorie tab
// never disagree about today's budget again.
export const getDailyTargets = ({ weightKg = 75, goal, isPro = false, storage } = {}) => {
  const suggested = recommendTargets({ weightKg, goal });
  if (!isPro) return suggested;

  const custom = loadMacroTargets(storage === undefined ? safeStorage() : storage);
  if (!custom) return suggested;

  const preset = getPreset(custom.presetId);
  return {
    calories: custom.calories,
    protein: custom.protein,
    carbs: custom.carbs,
    fat: custom.fat,
    source: SOURCE_CUSTOM,
    presetId: preset ? preset.id : null,
    presetLabel: preset ? preset.label : null
  };
};

// One row per ring, with what is left and whether the athlete is already over.
export const buildTargetRows = (totals = {}, targets = {}) => {
  const definitions = [
    { key: 'kcal', label: 'Calories', unit: 'kcal', current: totals.cals, target: targets.calories },
    { key: 'protein', label: 'Protein', unit: 'g', current: totals.protein, target: targets.protein },
    { key: 'carbs', label: 'Carbs', unit: 'g', current: totals.carbs, target: targets.carbs },
    { key: 'fat', label: 'Fat', unit: 'g', current: totals.fat, target: targets.fat }
  ];

  return definitions.map(row => {
    const current = Math.max(0, round(Number(row.current) || 0));
    const target = Math.max(0, round(Number(row.target) || 0));
    const remaining = target - current;
    return {
      ...row,
      current,
      target,
      remaining,
      over: remaining < 0,
      pct: target > 0 ? clamp(round((current / target) * 100), 0, 100) : 0
    };
  });
};

// A protein target is easier to act on as "about this much per meal".
export const mealAnchors = (proteinTarget, meals = 4) => {
  const target = round(Number(proteinTarget) || 0);
  if (target <= 0) return null;
  const count = clamp(round(Number(meals) || 4), 2, 6);
  const perMeal = Math.max(15, round(target / count / 5) * 5);
  return {
    count,
    perMeal,
    note: `About ${perMeal} g of protein at each of ${count} meals.`
  };
};
