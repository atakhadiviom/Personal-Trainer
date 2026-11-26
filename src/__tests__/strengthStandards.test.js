import { describe, it, expect } from 'vitest';
import {
  classifyStrengthLift,
  getStrengthStandards,
  genderKeyFor,
  LEVELS,
  STRENGTH_LIFTS
} from '../utils/strengthStandards';
import { logSet } from '../utils/progressiveOverload';

const DATE = '2026-11-20';

const add = (log, exercise, sets) => sets.reduce(
  (next, [weightKg, reps]) => logSet(next, { exercise, weightKg, reps, date: DATE }),
  log
);

describe('classifyStrengthLift', () => {
  it.each([
    ['Barbell Back Squat', 'squat'],
    ['Low Bar Squat', 'squat'],
    ['Barbell Bench Press', 'bench'],
    ['Flat Bench Press', 'bench'],
    ['Conventional Deadlift', 'deadlift'],
    ['Sumo Deadlift', 'deadlift'],
    ['Overhead Press', 'ohp'],
    ['Standing Military Press', 'ohp'],
    ['OHP', 'ohp']
  ])('ranks %s as %s', (name, id) => {
    expect(classifyStrengthLift(name)).toBe(id);
  });

  it('leaves variations with different ratios and kit unranked', () => {
    expect(classifyStrengthLift('Front Squat')).toBeNull();
    expect(classifyStrengthLift('Goblet Squat')).toBeNull();
    expect(classifyStrengthLift('Hack Squat')).toBeNull();
    expect(classifyStrengthLift('Dumbbell Bench Press')).toBeNull();
    expect(classifyStrengthLift('Close Grip Bench Press')).toBeNull();
    expect(classifyStrengthLift('Incline Bench Press')).toBeNull();
    expect(classifyStrengthLift('Smith Machine Bench Press')).toBeNull();
    expect(classifyStrengthLift('Romanian Deadlift')).toBeNull();
    expect(classifyStrengthLift('Trap Bar Deadlift')).toBeNull();
    expect(classifyStrengthLift('Push Press')).toBeNull();
    expect(classifyStrengthLift('Seated Dumbbell Press')).toBeNull();
    expect(classifyStrengthLift('Turkish Get-Up')).toBeNull();
    expect(classifyStrengthLift('')).toBeNull();
  });

  it('exposes the four ladder rungs in order', () => {
    expect(STRENGTH_LIFTS.map(lift => lift.id)).toEqual(['squat', 'bench', 'deadlift', 'ohp']);
    expect(LEVELS.map(level => level.id)).toEqual(['base', 'novice', 'intermediate', 'advanced', 'elite']);
  });
});

describe('genderKeyFor', () => {
  it('maps the wizard options onto the ratio columns', () => {
    expect(genderKeyFor('male')).toBe('male');
    expect(genderKeyFor('female')).toBe('female');
    expect(genderKeyFor('other')).toBe('general');
    expect(genderKeyFor('')).toBe('general');
    expect(genderKeyFor(undefined)).toBe('general');
  });
});

describe('getStrengthStandards', () => {
  it('returns a calm setup state before any set is logged', () => {
    const result = getStrengthStandards({}, { bodyWeightKg: 80, gender: 'male' });
    expect(result.tracked).toBe(0);
    expect(result.total).toBe(4);
    expect(result.bodyWeightKg).toBe(80);
    expect(result.bestLift).toBeNull();
    expect(result.lifts.every(lift => lift.e1rm === null && lift.ratio === null)).toBe(true);
    expect(result.focus.type).toBe('start');
    expect(result.focus.text).toContain('Log a straight-bar squat');
  });

  it('ranks the best set and names the kilograms to the next rung', () => {
    let log = add({}, 'Barbell Bench Press', [[80, 5], [85, 3], [0, 10]]);
    log = add(log, 'Barbell Back Squat', [[120, 5]]);
    const result = getStrengthStandards(log, { bodyWeightKg: 80, gender: 'male' });

    const bench = result.lifts.find(lift => lift.id === 'bench');
    expect(bench.e1rm).toBe(93.5); // 85 × 3 is the best set, 93.5 kg
    expect(bench.ratio).toBe(1.17);
    expect(bench.level.id).toBe('intermediate');
    expect(bench.nextLevel.id).toBe('advanced');
    expect(bench.kgToNext).toBe(6.5);
    expect(bench.progress).toBeCloseTo(0.8, 2);
    expect(bench.bestSet).toMatchObject({ weightKg: 85, reps: 3 });

    const squat = result.lifts.find(lift => lift.id === 'squat');
    expect(squat.e1rm).toBe(140);
    expect(squat.ratio).toBe(1.75);
    expect(squat.level.id).toBe('advanced');
    expect(squat.kgToNext).toBe(40);

    expect(result.tracked).toBe(2);
    expect(result.bestLift.id).toBe('squat');
  });

  it('uses the female column when the athlete selected female', () => {
    const log = add({}, 'Barbell Bench Press', [[80, 1]]);
    const male = getStrengthStandards(log, { bodyWeightKg: 80, gender: 'male' });
    const female = getStrengthStandards(log, { bodyWeightKg: 80, gender: 'female' });
    const general = getStrengthStandards(log, { bodyWeightKg: 80, gender: 'other' });

    expect(male.lifts[1].level.id).toBe('intermediate');
    expect(female.lifts[1].level.id).toBe('advanced');
    expect(general.lifts[1].level.id).toBe('intermediate');
  });

  it('still reports the e1RM but cannot rank without bodyweight', () => {
    const log = add({}, 'Conventional Deadlift', [[150, 3]]);
    const result = getStrengthStandards(log, { bodyWeightKg: '', gender: 'male' });

    expect(result.bodyWeightKg).toBeNull();
    expect(result.tracked).toBe(1);
    const deadlift = result.lifts.find(lift => lift.id === 'deadlift');
    expect(deadlift.e1rm).toBe(165);
    expect(deadlift.ratio).toBeNull();
    expect(deadlift.level.id).toBe('base');
    expect(deadlift.kgToNext).toBeNull();
    expect(result.focus.type).toBe('setup');
    expect(result.focus.text).toContain('Add your body weight');
  });

  it('sends the athlete to the closest milestone first', () => {
    let log = add({}, 'Barbell Bench Press', [[80, 5]]);
    log = add(log, 'Overhead Press', [[50, 5]]);
    const result = getStrengthStandards(log, { bodyWeightKg: 80, gender: 'male' });
    const ohp = result.lifts.find(lift => lift.id === 'ohp');

    expect(ohp.kgToNext).toBe(2);
    expect(result.focus.type).toBe('milestone');
    expect(result.focus.liftId).toBe('ohp');
    expect(result.focus.text).toContain('2 kg more unlocks Advanced');
  });

  it('congratulates an all-elite athlete instead of inventing a next rung', () => {
    let log = add({}, 'Barbell Bench Press', [[150, 1]]);
    log = add(log, 'Barbell Back Squat', [[200, 1]]);
    log = add(log, 'Conventional Deadlift', [[220, 1]]);
    log = add(log, 'Overhead Press', [[90, 1]]);
    const result = getStrengthStandards(log, { bodyWeightKg: 80, gender: 'male' });

    expect(result.tracked).toBe(4);
    expect(result.lifts.every(lift => lift.level.id === 'elite')).toBe(true);
    expect(result.focus.type).toBe('elite');
    expect(result.focus.text).toContain('Every lift you track is Elite');
  });
});
