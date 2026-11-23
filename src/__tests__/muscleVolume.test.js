import { describe, it, expect } from 'vitest';
import {
  classifyMuscle,
  muscleLabelFor,
  getWeeklyMuscleVolume,
  MUSCLE_GROUPS
} from '../utils/muscleVolume';
import { logSet } from '../utils/progressiveOverload';
import { toDateKey } from '../utils/streaks';

// Week under test: Monday 16 – Sunday 22 November 2026.
const TODAY = new Date(2026, 10, 18, 10, 0, 0);
const dayKey = (day) => toDateKey(new Date(2026, 10, day, 12, 0, 0));

// The set log dedupes identical date|weight|reps sets, so each set gets its own
// rep count — the same thing that happens when an athlete actually works up a rep range.
const addSets = (log, exercise, count, { day = 18, weightKg = 60 } = {}) => {
  let next = log;
  for (let i = 0; i < count; i += 1) {
    next = logSet(next, { exercise, weightKg, reps: 5 + i, date: dayKey(day) });
  }
  return next;
};

const buildLog = (plan) => plan.reduce(
  (log, { exercise, count, day, weightKg }) => addSets(log, exercise, count, { day, weightKg }),
  {}
);

describe('classifyMuscle', () => {
  it.each([
    ['Barbell Bench Press', 'chest'],
    ['Incline Dumbbell Press', 'chest'],
    ['Cable Crossover', 'chest'],
    ['Pec Deck Fly', 'chest'],
    ['Pull-Up', 'back'],
    ['Lat Pulldown', 'back'],
    ['Seated Cable Row', 'back'],
    ['Barbell Shrug', 'back'],
    ['Overhead Press', 'shoulders'],
    ['Seated Dumbbell Press', 'shoulders'],
    ['Lateral Raise', 'shoulders'],
    ['Face Pull', 'shoulders'],
    ['Barbell Back Squat', 'quads'],
    ['Leg Press', 'quads'],
    ['Bulgarian Split Squat', 'quads'],
    ['Leg Extension', 'quads'],
    ['Romanian Deadlift', 'hamstrings'],
    ['Seated Leg Curl', 'hamstrings'],
    ['Glute Ham Raise', 'hamstrings'],
    ['Barbell Hip Thrust', 'glutes'],
    ['Glute Bridge', 'glutes'],
    ['Hip Abduction', 'glutes'],
    ['Barbell Curl', 'biceps'],
    ['Hammer Curl', 'biceps'],
    ['Triceps Pushdown', 'triceps'],
    ['Close Grip Bench Press', 'triceps'],
    ['Standing Calf Raise', 'calves'],
    ['Plank', 'core'],
    ['Hanging Leg Raise', 'core']
  ])('maps %s to %s', (name, muscle) => {
    expect(classifyMuscle(name)).toBe(muscle);
  });

  it('leaves unrecognised and non-lifting work unassigned', () => {
    expect(classifyMuscle('Turkish Get-Up')).toBeNull();
    expect(classifyMuscle('Rowing Machine')).toBeNull();
    expect(classifyMuscle('Farmer Carry')).toBeNull();
    expect(classifyMuscle('')).toBeNull();
    expect(classifyMuscle(null)).toBeNull();
  });

  it('exposes the display label for a lift', () => {
    expect(muscleLabelFor('Romanian Deadlift')).toBe('Hamstrings');
    expect(muscleLabelFor('Sled Push')).toBeNull();
  });
});

describe('getWeeklyMuscleVolume', () => {
  it('returns a calm empty state before any set is logged', () => {
    const result = getWeeklyMuscleVolume({}, { today: TODAY });
    expect(result.totalSets).toBe(0);
    expect(result.weekStart).toBe('2026-11-16');
    expect(result.weekEnd).toBe('2026-11-22');
    expect(result.groups).toHaveLength(MUSCLE_GROUPS.length);
    expect(result.groups.every(group => group.status === 'empty' && group.sets === 0)).toBe(true);
    expect(result.focus.type).toBe('start');
    expect(result.coverage).toEqual({ trainedGroups: 0, onTarget: 0, lowGroups: 0, highGroups: 0 });
  });

  it('counts this week only, Monday through Sunday', () => {
    const log = buildLog([
      { exercise: 'Barbell Bench Press', count: 3, day: 16 },
      { exercise: 'Barbell Bench Press', count: 2, day: 22 },
      { exercise: 'Barbell Bench Press', count: 5, day: 23 },
      { exercise: 'Barbell Bench Press', count: 5, day: 15 }
    ]);
    const result = getWeeklyMuscleVolume(log, { today: TODAY });
    expect(result.totalSets).toBe(5);
    expect(result.groups.find(group => group.id === 'chest').sets).toBe(5);
  });

  it('files each set once under its primary muscle', () => {
    const log = buildLog([
      { exercise: 'Barbell Bench Press', count: 4 },
      { exercise: 'Barbell Bench Press', count: 3, weightKg: 80 },
      { exercise: 'Triceps Pushdown', count: 3 },
      { exercise: 'Barbell Row', count: 2 }
    ]);
    const result = getWeeklyMuscleVolume(log, { today: TODAY });
    expect(result.totalSets).toBe(12);
    expect(result.mappedSets).toBe(12);
    expect(result.groups.find(group => group.id === 'chest').sets).toBe(7);
    expect(result.groups.find(group => group.id === 'triceps').sets).toBe(3);
    expect(result.groups.find(group => group.id === 'back').sets).toBe(2);
  });

  it('marks a trained muscle below the floor and points at the biggest gap', () => {
    const log = buildLog([
      { exercise: 'Barbell Bench Press', count: 18 },
      { exercise: 'Seated Cable Row', count: 6 }
    ]);
    const result = getWeeklyMuscleVolume(log, { today: TODAY });
    const chest = result.groups.find(group => group.id === 'chest');
    const back = result.groups.find(group => group.id === 'back');

    expect(chest.status).toBe('on');
    expect(back.status).toBe('low');
    expect(back.toMin).toBe(4);
    expect(result.coverage).toEqual({ trainedGroups: 2, onTarget: 1, lowGroups: 1, highGroups: 0 });
    expect(result.focus).toMatchObject({ type: 'low', groupId: 'back' });
    expect(result.focus.text).toContain('Back is 6 sets');
    expect(result.focus.text).toContain('add 4 sets');
  });

  it('flags a muscle over the ceiling', () => {
    const log = buildLog([{ exercise: 'Barbell Back Squat', count: 22 }]);
    const result = getWeeklyMuscleVolume(log, { today: TODAY });
    const quads = result.groups.find(group => group.id === 'quads');

    expect(quads.status).toBe('high');
    expect(quads.overMax).toBe(2);
    expect(result.coverage.highGroups).toBe(1);
    expect(result.focus).toMatchObject({ type: 'high', groupId: 'quads' });
    expect(result.focus.text).toContain('above the 20-set ceiling');
    expect(result.focus.text).toContain('Hold it there this week');
  });

  it('fixes the under-trained muscle before trimming the over-trained one', () => {
    const log = buildLog([
      { exercise: 'Barbell Back Squat', count: 22 },
      { exercise: 'Seated Leg Curl', count: 6 }
    ]);
    const result = getWeeklyMuscleVolume(log, { today: TODAY });
    expect(result.groups.find(group => group.id === 'quads').status).toBe('high');
    expect(result.focus.type).toBe('low');
    expect(result.focus.text).toContain('Hamstrings is 6 sets');
    expect(result.focus.text).toContain('add 2 sets');
  });

  it('celebrates a week where every trained muscle is in range', () => {
    const log = buildLog([
      { exercise: 'Barbell Bench Press', count: 12 },
      { exercise: 'Seated Cable Row', count: 12 }
    ]);
    const result = getWeeklyMuscleVolume(log, { today: TODAY });
    expect(result.focus.type).toBe('balanced');
    expect(result.coverage.onTarget).toBe(2);
    expect(result.coverage.lowGroups).toBe(0);
  });

  it('does not guess at unrecognised lifts, but reports them', () => {
    const log = buildLog([
      { exercise: 'Turkish Get-Up', count: 3 },
      { exercise: 'Barbell Bench Press', count: 10 }
    ]);
    const result = getWeeklyMuscleVolume(log, { today: TODAY });
    expect(result.totalSets).toBe(13);
    expect(result.mappedSets).toBe(10);
    expect(result.unmappedSets).toBe(3);
    expect(result.unmappedLifts).toEqual([{ exercise: 'Turkish Get-Up', sets: 3 }]);
    expect(result.groups.reduce((sum, group) => sum + group.sets, 0)).toBe(10);
  });

  it('uses the athlete clock for the week label', () => {
    const result = getWeeklyMuscleVolume({}, { today: TODAY });
    expect(result.weekLabel).toBe('Nov 16 – Nov 22');
  });
});
