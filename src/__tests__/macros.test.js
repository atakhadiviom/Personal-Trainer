import { describe, it, expect, beforeEach } from 'vitest';
import {
  MACRO_PRESETS,
  MACRO_STORAGE_KEY,
  buildTargetRows,
  clearMacroTargets,
  formatMacroSplit,
  getDailyTargets,
  getPreset,
  loadMacroTargets,
  macroCalories,
  macroShares,
  mealAnchors,
  parseMacroNumber,
  presetTargets,
  recommendCalories,
  recommendTargets,
  sanitizeMacroTargets,
  saveMacroTargets,
  validateMacroTargets
} from '../utils/macros';

const memoryStorage = () => {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); },
    dump: () => store
  };
};

const customTargets = {
  calories: 2300,
  protein: 180,
  carbs: 240,
  fat: 70
};

describe('macros — suggested targets', () => {
  it('mirrors the calorie rule already used across the app', () => {
    expect(recommendCalories({ weightKg: 80, goal: 'fatloss' })).toBe(1760);
    expect(recommendCalories({ weightKg: 80, goal: 'muscle' })).toBe(2400);
    expect(recommendCalories({ weightKg: 80, goal: 'endurance' })).toBe(2400);
    expect(recommendCalories({ weightKg: 80, goal: 'strength' })).toBe(2400);
  });

  it('falls back to 75 kg when the weight cannot be read', () => {
    expect(recommendCalories({ weightKg: 'heavy', goal: 'muscle' })).toBe(2250);
    expect(recommendTargets({ weightKg: null, goal: 'fatloss' }).calories).toBe(1650);
  });

  it('puts protein at 2 g per kilogram of bodyweight', () => {
    expect(recommendTargets({ weightKg: 90, goal: 'muscle' }).protein).toBe(180);
  });

  it('adds up to its own calorie number within rounding', () => {
    [[60, 'fatloss'], [75, 'fatloss'], [90, 'muscle'], [120, 'strength'], [55, 'endurance'], [300, 'fatloss']]
      .forEach(([weightKg, goal]) => {
        const targets = recommendTargets({ weightKg, goal });
        expect(Math.abs(macroCalories(targets) - targets.calories)).toBeLessThanOrEqual(8);
      });
  });

  it('keeps carbs non-negative when the budget is tiny', () => {
    const targets = recommendTargets({ weightKg: 300, goal: 'fatloss', calories: 800 });
    expect(targets.carbs).toBeGreaterThanOrEqual(0);
    expect(targets.fat).toBeGreaterThan(0);
    expect(targets.protein).toBeGreaterThan(0);
  });

  it('never returns an empty split', () => {
    const targets = recommendTargets({ weightKg: 75, goal: 'fatloss' });
    expect(targets.protein).toBeGreaterThan(0);
    expect(targets.fat).toBeGreaterThan(0);
    expect(targets.source).toBe('recommended');
    expect(targets.presetId).toBeNull();
  });
});

describe('macros — presets', () => {
  it('ships four splits that each total 100 %', () => {
    expect(MACRO_PRESETS).toHaveLength(4);
    MACRO_PRESETS.forEach(preset => {
      const total = preset.shares.protein + preset.shares.carbs + preset.shares.fat;
      expect(total).toBe(100);
      expect(getPreset(preset.id)).toBe(preset);
    });
  });

  it('lands on the calorie target', () => {
    MACRO_PRESETS.forEach(preset => {
      const targets = presetTargets(preset.id, 2400);
      expect(Math.abs(macroCalories(targets) - 2400)).toBeLessThanOrEqual(8);
      expect(targets.presetId).toBe(preset.id);
      expect(targets.presetLabel).toBe(preset.label);
    });
  });

  it('keeps the requested protein share close to the preset', () => {
    const targets = presetTargets('high-protein', 2000);
    const shares = macroShares(targets);
    expect(shares.protein).toBeGreaterThanOrEqual(33);
    expect(shares.protein).toBeLessThanOrEqual(37);
    expect(shares.protein + shares.carbs + shares.fat).toBe(100);
  });

  it('returns null for an unknown preset or an unreadable calorie number', () => {
    expect(presetTargets('keto-ish', 2000)).toBeNull();
    expect(presetTargets('balanced', 'lots')).toBeNull();
  });
});

describe('macros — numbers', () => {
  it('reads pasted numbers with units and separators', () => {
    expect(parseMacroNumber('2,000')).toBe(2000);
    expect(parseMacroNumber('165 g')).toBe(165);
    expect(parseMacroNumber(' 90 ')).toBe(90);
    expect(parseMacroNumber(120)).toBe(120);
    expect(parseMacroNumber('1 800 kcal')).toBe(1800);
  });

  it('refuses text that is not a number', () => {
    expect(parseMacroNumber('abc')).toBeNaN();
    expect(parseMacroNumber('')).toBeNaN();
    expect(parseMacroNumber('1.2.3')).toBeNaN();
    expect(parseMacroNumber(null)).toBeNaN();
    expect(parseMacroNumber(undefined)).toBeNaN();
  });

  it('computes calories at 4/4/9', () => {
    expect(macroCalories({ protein: 100, carbs: 200, fat: 50 })).toBe(1650);
    expect(macroCalories()).toBe(0);
  });

  it('formats a split the athlete can read', () => {
    expect(formatMacroSplit({ protein: 200, carbs: 200, fat: 44 })).toBe('40/40/20');
    expect(formatMacroSplit({ protein: 0, carbs: 0, fat: 0 })).toBe('0/0/0');
  });
});

describe('macros — validation', () => {
  it('accepts a coherent custom target', () => {
    const result = validateMacroTargets(customTargets, { weightKg: 90 });
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.values).toEqual(customTargets);
    expect(result.warnings).toEqual([]);
  });

  it('stops on missing, negative or out-of-range numbers', () => {
    const missing = validateMacroTargets({ calories: '', protein: 'x', carbs: 100, fat: 50 });
    expect(missing.valid).toBe(false);
    expect(missing.errors.map(error => error.field)).toEqual(['calories', 'protein']);

    const negative = validateMacroTargets({ calories: 2000, protein: -10, carbs: 200, fat: 60 });
    expect(negative.valid).toBe(false);
    expect(negative.errors[0].message).toMatch(/between 0–1,000 g/);

    const tiny = validateMacroTargets({ calories: 300, protein: 150, carbs: 150, fat: 50 });
    expect(tiny.valid).toBe(false);
    expect(tiny.errors[0].message).toMatch(/Calories must be between/);

    const huge = validateMacroTargets({ calories: 2000, protein: 1500, carbs: 200, fat: 60 });
    expect(huge.valid).toBe(false);
  });

  it('refuses a zero protein or fat target', () => {
    const result = validateMacroTargets({ calories: 2000, protein: 0, carbs: 300, fat: 0 });
    expect(result.valid).toBe(false);
    expect(result.errors.map(error => error.field)).toEqual(['protein', 'fat']);
  });

  it('warns but saves when macros drift from the calorie target', () => {
    const result = validateMacroTargets({ calories: 2000, protein: 150, carbs: 300, fat: 70 });
    expect(result.valid).toBe(true);
    expect(result.warnings.map(w => w.id)).toContain('drift');
    expect(result.warnings[0].message).toMatch(/above the 2,000 kcal target/);
  });

  it('warns below the calorie target too', () => {
    const result = validateMacroTargets({ calories: 3000, protein: 150, carbs: 250, fat: 70 });
    expect(result.valid).toBe(true);
    expect(result.warnings.find(w => w.id === 'drift').message).toMatch(/below the 3,000 kcal target/);
  });

  it('stays quiet when the drift is inside 10 %', () => {
    const result = validateMacroTargets({ calories: 2000, protein: 160, carbs: 210, fat: 66 });
    expect(result.warnings.map(w => w.id)).not.toContain('drift');
  });

  it('warns on protein outside 1.2–3.0 g/kg', () => {
    const low = validateMacroTargets({ calories: 2000, protein: 100, carbs: 250, fat: 60 }, { weightKg: 100 });
    expect(low.warnings.map(w => w.id)).toContain('protein-low');

    const high = validateMacroTargets({ calories: 2500, protein: 350, carbs: 200, fat: 60 }, { weightKg: 100 });
    expect(high.warnings.map(w => w.id)).toContain('protein-high');
  });

  it('warns on very low fat and very low carbs', () => {
    const result = validateMacroTargets({ calories: 2000, protein: 160, carbs: 40, fat: 40 }, { weightKg: 100 });
    expect(result.valid).toBe(true);
    const ids = result.warnings.map(w => w.id);
    expect(ids).toContain('fat-low');
    expect(ids).toContain('carbs-low');
  });

  it('skips the per-kilogram warnings when bodyweight is unknown', () => {
    const result = validateMacroTargets({ calories: 2000, protein: 100, carbs: 250, fat: 40 });
    const ids = result.warnings.map(w => w.id);
    expect(ids).not.toContain('protein-low');
    expect(ids).not.toContain('fat-low');
  });
});

describe('macros — storage', () => {
  let storage;
  beforeEach(() => { storage = memoryStorage(); });

  it('round trips a saved target', () => {
    const saved = saveMacroTargets({ ...customTargets, presetId: 'high-protein' }, storage);
    expect(saved.presetId).toBe('high-protein');
    expect(saved.updatedAt).toBeTruthy();

    const loaded = loadMacroTargets(storage);
    expect(loaded).toMatchObject(customTargets);
    expect(loaded.version).toBe(1);
    expect(loaded.presetId).toBe('high-protein');
  });

  it('writes nothing when the numbers are invalid', () => {
    expect(saveMacroTargets({ calories: 0, protein: 0, carbs: 0, fat: 0 }, storage)).toBeNull();
    expect(storage.getItem(MACRO_STORAGE_KEY)).toBeNull();
  });

  it('treats corrupted stored text as no custom target', () => {
    storage.setItem(MACRO_STORAGE_KEY, '{not json');
    expect(loadMacroTargets(storage)).toBeNull();
    expect(loadMacroTargets(null)).toBeNull();
  });

  it('drops an unknown preset but keeps the grams', () => {
    storage.setItem(MACRO_STORAGE_KEY, JSON.stringify({ ...customTargets, presetId: 'mystery' }));
    const loaded = loadMacroTargets(storage);
    expect(loaded.presetId).toBeNull();
    expect(loaded.protein).toBe(180);
  });

  it('clears the target', () => {
    saveMacroTargets(customTargets, storage);
    expect(clearMacroTargets(storage)).toBe(true);
    expect(loadMacroTargets(storage)).toBeNull();
  });

  it('sanitizes a raw object without touching valid grams', () => {
    expect(sanitizeMacroTargets(customTargets)).toMatchObject(customTargets);
    expect(sanitizeMacroTargets('nope')).toBeNull();
    expect(sanitizeMacroTargets(null)).toBeNull();
  });
});

describe('macros — daily resolution', () => {
  let storage;
  beforeEach(() => { storage = memoryStorage(); });

  it('gives a free athlete the suggestion even with stored custom grams', () => {
    saveMacroTargets(customTargets, storage);
    const targets = getDailyTargets({ weightKg: 90, goal: 'muscle', isPro: false, storage });
    expect(targets.source).toBe('recommended');
    expect(targets.calories).toBe(2700);
    expect(targets.protein).toBe(180);
  });

  it('uses stored custom grams for Pro', () => {
    saveMacroTargets({ ...customTargets, presetId: 'lower-carb' }, storage);
    const targets = getDailyTargets({ weightKg: 90, goal: 'muscle', isPro: true, storage });
    expect(targets).toMatchObject({
      ...customTargets,
      source: 'custom',
      presetId: 'lower-carb',
      presetLabel: 'Lower carb'
    });
  });

  it('falls back to the suggestion for Pro with nothing saved', () => {
    const targets = getDailyTargets({ weightKg: 60, goal: 'fatloss', isPro: true, storage });
    expect(targets.source).toBe('recommended');
    expect(targets.calories).toBe(1320);
  });
});

describe('macros — what is left today', () => {
  it('builds one row per ring with remaining amounts', () => {
    const rows = buildTargetRows(
      { cals: 1500, protein: 100, carbs: 150, fat: 50 },
      { calories: 2300, protein: 180, carbs: 240, fat: 70 }
    );

    expect(rows.map(row => row.key)).toEqual(['kcal', 'protein', 'carbs', 'fat']);
    expect(rows[0]).toMatchObject({ current: 1500, target: 2300, remaining: 800, over: false });
    expect(rows[1].remaining).toBe(80);
    expect(rows[1].pct).toBe(56);
  });

  it('flags a target already passed', () => {
    const rows = buildTargetRows(
      { cals: 2600, protein: 200, carbs: 240, fat: 90 },
      { calories: 2300, protein: 180, carbs: 240, fat: 70 }
    );
    expect(rows[0].over).toBe(true);
    expect(rows[0].remaining).toBe(-300);
    expect(rows[0].pct).toBe(100);
    expect(rows[3].over).toBe(true);
  });

  it('survives empty totals and a zero target', () => {
    const rows = buildTargetRows({}, { calories: 0, protein: 0, carbs: 0, fat: 0 });
    expect(rows.every(row => row.pct === 0)).toBe(true);
    expect(rows.every(row => row.current === 0)).toBe(true);
  });
});

describe('macros — meal anchors', () => {
  it('spreads a protein target across four meals in readable steps', () => {
    expect(mealAnchors(160)).toEqual({
      count: 4,
      perMeal: 40,
      note: 'About 40 g of protein at each of 4 meals.'
    });
  });

  it('clamps the meal count and refuses an empty target', () => {
    expect(mealAnchors(150, 12).count).toBe(6);
    expect(mealAnchors(150, 1).count).toBe(2);
    expect(mealAnchors(0)).toBeNull();
    expect(mealAnchors('many')).toBeNull();
  });
});
