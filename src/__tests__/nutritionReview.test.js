import { describe, it, expect } from 'vitest';
import {
  buildNutritionReview,
  overlayToday,
  summarizeEntries
} from '../utils/nutritionReview';

const TODAY = new Date('2026-12-17T12:00:00');
const TARGETS = { calories: 2000, protein: 150, carbs: 220, fat: 67 };

const makeDay = (date, cals, protein = 160, meals = 3) => ({
  date,
  meals,
  cals,
  protein,
  carbs: 200,
  fat: 60
});

// Window for TODAY: 2026-12-11 (Fri) .. 2026-12-17 (Thu)
const DATES = [
  '2026-12-11',
  '2026-12-12',
  '2026-12-13',
  '2026-12-14',
  '2026-12-15',
  '2026-12-16',
  '2026-12-17'
];

describe('buildNutritionReview', () => {
  it('returns a seven-day window of empty days and a start focus when nothing is logged', () => {
    const review = buildNutritionReview({ days: [], targets: TARGETS, today: TODAY });

    expect(review.windowDates).toEqual(DATES);
    expect(review.days).toHaveLength(7);
    expect(review.days.every(day => day.logged === false)).toBe(true);
    expect(review.days.map(day => day.label)).toEqual(['Fr', 'Sa', 'Su', 'Mo', 'Tu', 'We', 'Th']);
    expect(review.daysLogged).toBe(0);
    expect(review.daysMissed).toBe(7);
    expect(review.avgCalories).toBeNull();
    expect(review.avgProtein).toBeNull();
    expect(review.focus.id).toBe('start');
  });

  it('averages only logged days and leaves gaps empty instead of zero', () => {
    const days = [
      makeDay(DATES[0], 2000),
      makeDay(DATES[1], 2100),
      makeDay(DATES[3], 1900),
      makeDay(DATES[4], 2200),
      makeDay(DATES[6], 1800)
    ];
    const review = buildNutritionReview({ days, targets: TARGETS, today: TODAY });

    expect(review.daysLogged).toBe(5);
    expect(review.daysMissed).toBe(2);
    expect(review.avgCalories).toBe(2000);
    expect(review.avgProtein).toBe(160);
    expect(review.days[2].logged).toBe(false);
    expect(review.days[2].cals).toBe(0);
    expect(review.days[2].calorieStatus).toBe('none');
    expect(review.days[2].proteinHit).toBeNull();
  });

  it('ignores entries outside the seven-day window and duplicates of the same date', () => {
    const days = [
      makeDay('2026-12-10', 9999), // day before the window
      makeDay(DATES[6], 2000),
      makeDay(DATES[6], 5000) // duplicate; first one wins
    ];
    const review = buildNutritionReview({ days, targets: TARGETS, today: TODAY });

    expect(review.daysLogged).toBe(1);
    expect(review.avgCalories).toBe(2000);
    expect(review.days[6].cals).toBe(2000);
  });

  it('marks calories on target within 10% and protein hit at 90%', () => {
    const days = [
      makeDay(DATES[0], 1800, 135), // both exactly on the lower boundary
      makeDay(DATES[1], 2200, 150), // exactly on the upper calorie boundary
      makeDay(DATES[2], 1799, 134), // just under both
      makeDay(DATES[3], 2201, 200)  // just over calories
    ];
    const review = buildNutritionReview({ days, targets: TARGETS, today: TODAY });

    expect(review.days[0].calorieStatus).toBe('on');
    expect(review.days[0].proteinHit).toBe(true);
    expect(review.days[1].calorieStatus).toBe('on');
    expect(review.days[2].calorieStatus).toBe('under');
    expect(review.days[2].proteinHit).toBe(false);
    expect(review.days[3].calorieStatus).toBe('over');

    expect(review.daysOnTarget).toBe(2);
    expect(review.daysOver).toBe(1);
    expect(review.daysUnder).toBe(1);
    expect(review.proteinHitDays).toBe(3);
    expect(review.minCalories).toBe(1799);
    expect(review.maxCalories).toBe(2201);
  });

  it('reports status unknown when no targets are supplied instead of inventing a verdict', () => {
    const review = buildNutritionReview({
      days: [makeDay(DATES[0], 2000), makeDay(DATES[1], 2100), makeDay(DATES[2], 2200), makeDay(DATES[3], 1900)],
      targets: {},
      today: TODAY
    });

    expect(review.days[0].calorieStatus).toBe('unknown');
    expect(review.daysOnTarget).toBeNull();
    expect(review.proteinHitDays).toBeNull();
    expect(review.days[0].proteinHit).toBeNull();
  });

  it('asks for more logs before calling a pattern when fewer than four days are logged', () => {
    const days = [
      makeDay(DATES[0], 3000, 60),
      makeDay(DATES[1], 3000, 60),
      makeDay(DATES[2], 3000, 60)
    ];
    const review = buildNutritionReview({ days, targets: TARGETS, today: TODAY });

    expect(review.focus.id).toBe('log-more');
    expect(review.focus.text).toMatch(/3 of 7 days logged/);
    expect(review.focus.title).toMatch(/Log 4 more days/);
  });

  it('names protein first when protein misses its target on most logged days', () => {
    const days = [
      makeDay(DATES[0], 2000, 150),
      makeDay(DATES[1], 2000, 150),
      makeDay(DATES[2], 2000, 90),
      makeDay(DATES[3], 2000, 98)
    ];
    const review = buildNutritionReview({ days, targets: TARGETS, today: TODAY });

    expect(review.daysLogged).toBe(4);
    expect(review.proteinHitDays).toBe(2);
    expect(review.focus.id).toBe('protein');
    expect(review.focus.tone).toBe('watch');
    expect(review.focus.text).toMatch(/2 of 4 logged days/);
    expect(review.focus.text).toMatch(/122 g against 150 g/);
  });

  it('calls out calories running high when protein is fine', () => {
    const days = [
      makeDay(DATES[0], 2300),
      makeDay(DATES[1], 2400),
      makeDay(DATES[2], 2200),
      makeDay(DATES[3], 2500)
    ];
    const review = buildNutritionReview({ days, targets: TARGETS, today: TODAY });

    expect(review.avgCalories).toBe(2350);
    expect(review.focus.id).toBe('trim');
    expect(review.focus.text).toMatch(/350 kcal a day over target/);
  });

  it('calls out calories running low when protein is fine', () => {
    const days = [
      makeDay(DATES[0], 1600),
      makeDay(DATES[1], 1700),
      makeDay(DATES[2], 1650),
      makeDay(DATES[3], 1750)
    ];
    const review = buildNutritionReview({ days, targets: TARGETS, today: TODAY });

    expect(review.avgCalories).toBe(1675);
    expect(review.focus.id).toBe('fuel');
    expect(review.focus.text).toMatch(/325 kcal a day under target/);
  });

  it('flags swinging days when the average sits in range but too few days land on target', () => {
    const days = [
      makeDay(DATES[0], 1500),
      makeDay(DATES[1], 2500),
      makeDay(DATES[2], 2000),
      makeDay(DATES[3], 2000)
    ];
    const review = buildNutritionReview({ days, targets: TARGETS, today: TODAY });

    expect(review.avgCalories).toBe(2000);
    expect(review.daysOnTarget).toBe(2);
    expect(review.focus.id).toBe('swings');
    expect(review.focus.text).toMatch(/2 of 4 logged days/);
    expect(review.focus.text).toMatch(/1500 to 2500 kcal/);
  });

  it('praises a dialled-in week when calories and protein both hold', () => {
    const days = [
      makeDay(DATES[0], 2000, 150),
      makeDay(DATES[1], 1900, 140),
      makeDay(DATES[2], 2100, 160),
      makeDay(DATES[3], 2050, 155)
    ];
    const review = buildNutritionReview({ days, targets: TARGETS, today: TODAY });

    expect(review.focus.id).toBe('dialled');
    expect(review.focus.tone).toBe('good');
    expect(review.focus.text).toMatch(/2013 kcal and 151 g protein/);
  });
});

describe('overlayToday', () => {
  const todayKey = DATES[6];

  it('replaces a loaded record for today with the live entries', () => {
    const loaded = [makeDay(DATES[5], 2000), makeDay(todayKey, 1200, 60, 1)];
    const entries = [
      { meal: 'oats', cals: 400, pro: 20, carbs: 60, fat: 10 },
      { meal: 'chicken', cals: 600, pro: 55, carbs: 40, fat: 15 }
    ];
    const next = overlayToday(loaded, todayKey, entries);

    expect(next).toHaveLength(2);
    const today = next.find(day => day.date === todayKey);
    expect(today.cals).toBe(1000);
    expect(today.protein).toBe(75);
    expect(today.meals).toBe(2);
  });

  it('removes today when every entry has been deleted', () => {
    const loaded = [makeDay(DATES[5], 2000), makeDay(todayKey, 1200, 60, 1)];
    const next = overlayToday(loaded, todayKey, []);

    expect(next.map(day => day.date)).toEqual([DATES[5]]);
  });

  it('adds today when it was not in the loaded week', () => {
    const next = overlayToday([], todayKey, [{ meal: 'eggs', cals: 350, pro: 24, carbs: 2, fat: 25 }]);

    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ date: todayKey, cals: 350, protein: 24, meals: 1 });
  });

  it('summarizeEntries ignores missing or non-numeric values', () => {
    const summary = summarizeEntries([{ meal: 'a', cals: '400', pro: 20 }, { meal: 'b', cals: null }]);
    expect(summary).toMatchObject({ cals: 400, protein: 20, carbs: 0, fat: 0, meals: 2 });
    expect(summarizeEntries([])).toBeNull();
  });
});
