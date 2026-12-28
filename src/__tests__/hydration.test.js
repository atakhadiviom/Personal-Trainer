import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  HYDRATION_LOG_KEY,
  KEEP_DAYS,
  MAX_ENTRIES_PER_DAY,
  QUICK_DRINKS,
  addDrink,
  buildHydrationWeek,
  clearDay,
  entriesForDate,
  formatAgo,
  formatLitres,
  hydrationTargetMl,
  lastDrinkAt,
  loadHydrationLog,
  localDateKey,
  parseWeightKg,
  sanitizeHydrationLog,
  saveHydrationLog,
  totalMlForDate,
  undoLastDrink
} from '../utils/hydration';

const DAY = '2026-12-28'; // local Monday 28 Dec 2026

const dateFor = (key, hour = 12) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, hour, 0, 0, 0);
};

describe('hydration formatting and targets', () => {
  it('formats millilitres with tidy decimal places', () => {
    expect(formatLitres(0)).toBe('0.0 L');
    expect(formatLitres(500)).toBe('0.5 L');
    expect(formatLitres(750)).toBe('0.75 L');
    expect(formatLitres(1200)).toBe('1.2 L');
    expect(formatLitres(1750)).toBe('1.75 L');
    expect(formatLitres(2500)).toBe('2.5 L');
    expect(formatLitres(3000)).toBe('3.0 L');
    expect(formatLitres(-200)).toBe('0.0 L');
  });

  it('computes a weight-based target in quarter-litre steps with an activity bonus', () => {
    expect(hydrationTargetMl({ weightKg: 75 })).toBe(2500);
    expect(hydrationTargetMl({ weightKg: 80 })).toBe(2500);
    expect(hydrationTargetMl({ weightKg: 90 })).toBe(3000);
    expect(hydrationTargetMl({ weightKg: 60 })).toBe(2000);
    expect(hydrationTargetMl({ weightKg: 40 })).toBe(2000); // floor at 2.0 L
    expect(hydrationTargetMl({ weightKg: 130 })).toBe(4000); // ceiling at 4.0 L
    expect(hydrationTargetMl({ weightKg: 'abc' })).toBe(2500); // fallback 75 kg
    expect(hydrationTargetMl({ weightKg: 75, activeCalories: 500 })).toBe(2500);
    expect(hydrationTargetMl({ weightKg: 75, activeCalories: 501 })).toBe(3000);
    expect(hydrationTargetMl({ weightKg: 75, activeCalories: null })).toBe(2500);
    expect(hydrationTargetMl()).toBe(2500);
  });

  it('parses safe bodyweight values and rejects out-of-range ones', () => {
    expect(parseWeightKg('90')).toBe(90);
    expect(parseWeightKg(29)).toBe(75);
    expect(parseWeightKg(251)).toBe(75);
    expect(parseWeightKg('not a number')).toBe(75);
  });

  it('uses local calendar dates, not UTC midnight', () => {
    expect(localDateKey(new Date(2026, 11, 28, 0, 15))).toBe('2026-12-28');
    expect(localDateKey('bad')).toBe('1970-01-01');
  });

  it('formats elapsed time since the last drink', () => {
    expect(formatAgo(20000)).toBe('just now');
    expect(formatAgo(5 * 60000)).toBe('5 min ago');
    expect(formatAgo(60 * 60000)).toBe('1 h ago');
    expect(formatAgo(90 * 60000)).toBe('1 h 30 min ago');
    expect(formatAgo(120 * 60000)).toBe('2 h ago');
  });
});

describe('hydration log mutations', () => {
  it('adds drinks, rejects unsafe amounts and enforces the per-day cap', () => {
    let log = {};
    log = addDrink(log, DAY, 250, { at: 1000 });
    log = addDrink(log, DAY, 500, { at: 2000 });
    expect(totalMlForDate(log, DAY)).toBe(750);
    expect(entriesForDate(log, DAY)).toEqual([{ ml: 250, at: 1000 }, { ml: 500, at: 2000 }]);

    expect(addDrink(log, DAY, 10)).toBe(log);
    expect(addDrink(log, DAY, 5000)).toBe(log);
    expect(addDrink(log, DAY, NaN)).toBe(log);
    expect(addDrink(log, 'invalid', 250)).toBe(log);
    expect(addDrink(null, DAY, 250, { at: 0 })).toEqual({ [DAY]: [{ ml: 250, at: null }] });

    for (let i = 0; i < MAX_ENTRIES_PER_DAY + 15; i += 1) {
      log = addDrink(log, DAY, 100, { at: 3000 + i });
    }
    expect(entriesForDate(log, DAY)).toHaveLength(MAX_ENTRIES_PER_DAY);
  });

  it('undoes only the most recent drink and deletes empty days', () => {
    let log = { [DAY]: [{ ml: 500, at: 1 }, { ml: 250, at: 2 }] };
    const undone = undoLastDrink(log, DAY);
    expect(totalMlForDate(undone, DAY)).toBe(500);
    expect(log[DAY]).toHaveLength(2); // immutable

    const clearedOne = undoLastDrink(undone, DAY);
    expect(Object.prototype.hasOwnProperty.call(clearedOne, DAY)).toBe(false);
    expect(undoLastDrink(clearedOne, DAY)).toBe(clearedOne);
    expect(undoLastDrink(null, DAY)).toEqual({});
  });

  it('clears one day without touching others', () => {
    const other = '2026-12-27';
    const log = {
      [DAY]: [{ ml: 500, at: 1 }],
      [other]: [{ ml: 300, at: 2 }]
    };
    const next = clearDay(log, DAY);
    expect(totalMlForDate(next, DAY)).toBe(0);
    expect(totalMlForDate(next, other)).toBe(300);
    expect(clearDay(next, DAY)).toBe(next);
  });

  it('returns safe fallbacks for malformed logs and dates', () => {
    expect(entriesForDate(null, DAY)).toEqual([]);
    expect(entriesForDate({ [DAY]: 'oops' }, DAY)).toEqual([]);
    expect(entriesForDate({}, 'nope')).toEqual([]);
    expect(totalMlForDate({}, DAY)).toBe(0);
    expect(lastDrinkAt({}, DAY)).toBeNull();
    expect(lastDrinkAt({ [DAY]: [{ ml: 250, at: null }] }, DAY)).toBeNull();
  });

  it('sanitizes persisted shapes and keeps the newest 31 dates', () => {
    const raw = {
      invalid: [250],
      '2026-13-99': [250],
      '2026-12-26': 'bad',
      '2026-12-25': [{ ml: 250, at: 12 }, { ml: -5, at: 13 }, { ml: '300' }, 400, null],
      '2026-02-30': [250]
    };
    const clean = sanitizeHydrationLog(raw);
    expect(Object.keys(clean)).toEqual(['2026-12-25']);
    expect(clean['2026-12-25']).toEqual([
      { ml: 250, at: 12 },
      { ml: 300, at: null },
      { ml: 400, at: null }
    ]);

    expect(sanitizeHydrationLog(null)).toEqual({});
    expect(sanitizeHydrationLog([1, 2])).toEqual({});
  });

  it('prunes to the newest KEEP_DAYS dates', () => {
    const raw = {};
    for (let i = 0; i < 40; i += 1) {
      const d = new Date(2026, 10, 1 + i, 12, 0, 0);
      raw[localDateKey(d)] = [250];
    }
    const clean = sanitizeHydrationLog(raw);
    expect(Object.keys(clean)).toHaveLength(KEEP_DAYS);
    const keys = Object.keys(clean).sort();
    expect(keys[keys.length - 1]).toBe(localDateKey(new Date(2026, 11, 10)));
  });
});

describe('hydration persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('round-trips through localStorage and survives corrupt data', () => {
    const log = { [DAY]: [{ ml: 500, at: 1234 }] };
    saveHydrationLog(log);
    expect(loadHydrationLog()).toEqual(log);

    localStorage.setItem(HYDRATION_LOG_KEY, '{broken json');
    expect(loadHydrationLog()).toEqual({});

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => saveHydrationLog(log)).not.toThrow();
    setItem.mockRestore();
  });
});

describe('buildHydrationWeek', () => {
  it('returns seven local days ending today with honest zeroes and logged-day averages', () => {
    const today = dateFor(DAY);
    const daysBack = (n) => {
      const d = dateFor(DAY, 12);
      d.setDate(d.getDate() - n);
      return localDateKey(d);
    };
    const log = {
      [daysBack(1)]: [{ ml: 1500, at: 1 }, { ml: 1000, at: 2 }], // 2500 -> hit
      [daysBack(3)]: [{ ml: 1000, at: 3 }], // 1000 -> miss
      [DAY]: [{ ml: 500, at: 4 }] // today partial
    };
    const week = buildHydrationWeek(log, { targetMl: 2500, today });

    expect(week.days).toHaveLength(7);
    expect(week.days[6].date).toBe(DAY);
    expect(week.days[6].label).toBe('Today');
    expect(week.days[0].label).toBe('Tue'); // 6 days before Mon 28 Dec is Tue 22 Dec
    expect(week.days[5].label).toBe('Sun');

    expect(week.daysAtGoal).toBe(1);
    expect(week.loggedCount).toBe(3);
    expect(week.averageMl).toBe(1333); // (2500 + 1000 + 500) / 3 = 1333.33 -> 1333
    expect(week.days[0]).toMatchObject({ ml: 0, hasLog: false, hit: false, ratio: 0 });
    expect(week.days[5]).toMatchObject({ ml: 2500, hasLog: true, hit: true, ratio: 1 });
  });

  it('handles an empty log without inventing averages and defaults invalid targets', () => {
    const week = buildHydrationWeek({}, { targetMl: -5, today: dateFor(DAY) });
    expect(week.daysAtGoal).toBe(0);
    expect(week.loggedCount).toBe(0);
    expect(week.averageMl).toBe(0);
    expect(week.targetMl).toBe(2500);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('QUICK_DRINKS', () => {
  it('offers four realistic presets', () => {
    expect(QUICK_DRINKS.map(d => d.ml)).toEqual([250, 330, 500, 750]);
  });
});
