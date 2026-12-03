import { describe, it, expect } from 'vitest';
import {
  parseSessionMinutes,
  parseDurationMinutes,
  parseRepTarget,
  estimateExerciseSeconds,
  getSessionBudget,
  getWeekBudget,
  SECONDS_PER_REP,
  TRANSITION_SECONDS,
  COMPRESS_REST_SECONDS
} from '../utils/sessionBudget';

const lift = (over = {}) => ({
  name: 'Barbell Bench Press',
  sets: 3,
  reps: '10',
  rest: '90s',
  weight: 'Start: 40kg',
  ...over
});

const day = (over = {}) => ({
  id: 'day1',
  label: 'Upper Body Push',
  warmup: [{ name: 'Bike', duration: '5 min' }],
  cooldown: [{ name: 'Stretch', duration: '5 min' }],
  exercises: [lift()],
  ...over
});

describe('parseSessionMinutes', () => {
  it('reads the wizard presets and free text', () => {
    expect(parseSessionMinutes('45')).toBe(45);
    expect(parseSessionMinutes(60)).toBe(60);
    expect(parseSessionMinutes('90 min')).toBe(90);
    expect(parseSessionMinutes('1h')).toBe(60);
    expect(parseSessionMinutes('1.5 hours')).toBe(90);
  });

  it('falls back to a usable default instead of zero', () => {
    expect(parseSessionMinutes(undefined)).toBe(60);
    expect(parseSessionMinutes('')).toBe(60);
    expect(parseSessionMinutes('as long as it takes')).toBe(60);
    expect(parseSessionMinutes(1)).toBe(10);
    expect(parseSessionMinutes(999)).toBe(180);
  });
});

describe('parseDurationMinutes', () => {
  it('reads minutes and seconds', () => {
    expect(parseDurationMinutes('5 min')).toBe(5);
    expect(parseDurationMinutes('10 minutes')).toBe(10);
    expect(parseDurationMinutes('90 sec')).toBe(1.5);
    expect(parseDurationMinutes(8)).toBe(8);
  });

  it('returns null when there is no readable time', () => {
    expect(parseDurationMinutes('until warm')).toBeNull();
    expect(parseDurationMinutes('')).toBeNull();
    expect(parseDurationMinutes(null)).toBeNull();
  });
});

describe('parseRepTarget', () => {
  it('reads singles, ranges, AMRAP and per-side work', () => {
    expect(parseRepTarget('10')).toBe(10);
    expect(parseRepTarget(8)).toBe(8);
    expect(parseRepTarget('8-12')).toBe(10);
    expect(parseRepTarget('AMRAP')).toBe(12);
    expect(parseRepTarget('8 each side')).toBe(16);
  });

  it('falls back to ten reps for empty or unreadable targets', () => {
    expect(parseRepTarget('')).toBe(10);
    expect(parseRepTarget('to taste')).toBe(10);
    expect(parseRepTarget(undefined)).toBe(10);
  });
});

describe('estimateExerciseSeconds', () => {
  it('charges work, the rest between sets and one station change', () => {
    const estimate = estimateExerciseSeconds(lift());
    expect(estimate.sets).toBe(3);
    expect(estimate.reps).toBe(10);
    expect(estimate.restSeconds).toBe(90);
    expect(estimate.workSeconds).toBe(3 * 10 * SECONDS_PER_REP);
    expect(estimate.restSecondsTotal).toBe(2 * 90);
    expect(estimate.totalSeconds).toBe(120 + 180 + TRANSITION_SECONDS);
  });

  it('never charges a rest after the final set', () => {
    const single = estimateExerciseSeconds(lift({ sets: 1 }));
    expect(single.restSecondsTotal).toBe(0);
  });

  it('handles an unreadable rest by using the app default', () => {
    const estimate = estimateExerciseSeconds(lift({ rest: '' }));
    expect(estimate.restSeconds).toBe(60);
  });
});

describe('getSessionBudget', () => {
  it('marks a short session as fitting the limit with slack', () => {
    const budget = getSessionBudget(day(), { sessionLength: '60' });
    expect(budget.budgetMinutes).toBe(60);
    // 3x10 work (2 min) + two 90 s rests (3 min) + one station change, plus 10 min of warm-up and cool-down.
    expect(budget.estimatedMinutes).toBe(16);
    expect(budget.status).toBe('fits');
    expect(budget.slackMinutes).toBe(44);
    expect(budget.focus.type).toBe('fits');
    expect(budget.focus.text).toContain('44 min to spare');
  });

  it('splits the estimate into work, rest, warm-up, cool-down and station changes', () => {
    const budget = getSessionBudget(
      day({ exercises: [lift(), lift({ name: 'Overhead Press' })] }),
      { sessionLength: '60' }
    );
    expect(budget.warmupMinutes).toBe(5);
    expect(budget.cooldownMinutes).toBe(5);
    expect(budget.workMinutes).toBe(4);
    expect(budget.restMinutes).toBe(6);
    expect(budget.transitionMinutes).toBe(2);
    expect(budget.estimatedMinutes).toBe(budget.workMinutes + budget.restMinutes + budget.transitionMinutes + 10);
  });

  it('flags a session slightly past the limit as tight', () => {
    // Eight 3x10 lifts at 90 s rest is 46 min of clock time on its own.
    const exercises = Array.from({ length: 8 }, (_, i) => lift({ name: `Lift ${i + 1}` }));
    const budget = getSessionBudget(day({ exercises, warmup: [], cooldown: [] }), { sessionLength: '45' });
    expect(budget.estimatedMinutes).toBe(46);
    expect(budget.status).toBe('tight');
    expect(budget.overByMinutes).toBe(1);
    expect(budget.focus.type).toBe('tight');

    const heavy = getSessionBudget(
      day({ exercises: [lift({ sets: 5, reps: '8', rest: '180s' })], warmup: [], cooldown: [] }),
      { sessionLength: '30' }
    );
    expect(heavy.estimatedMinutes).toBe(15);
    expect(heavy.status).toBe('fits');
  });

  it('offers rest compression before cutting any volume', () => {
    const exercises = Array.from({ length: 6 }, (_, i) => lift({ name: `Lift ${i + 1}`, sets: 4, rest: '120s' }));
    const budget = getSessionBudget(day({ exercises, warmup: [], cooldown: [] }), { sessionLength: '45' });
    expect(budget.status).toBe('over');
    expect(budget.compression.fits).toBe(true);
    expect(budget.compression.savedMinutes).toBeGreaterThan(10);
    expect(budget.focus.type).toBe('compress');
    expect(budget.focus.text).toContain(`Cap rest at ${COMPRESS_REST_SECONDS}s`);
    expect(budget.trims.length).toBe(0);
  });

  it('trims accessories only after compression is not enough, never the first two lifts', () => {
    const exercises = [
      lift({ name: 'Back Squat', sets: 5, reps: '5', rest: '60s' }),
      lift({ name: 'Bench Press', sets: 5, reps: '5', rest: '60s' }),
      lift({ name: 'Lateral Raise', sets: 2, reps: '15', rest: '60s' }),
      lift({ name: 'Cable Fly', sets: 2, reps: '15', rest: '60s' })
    ];
    const budget = getSessionBudget(day({ exercises, warmup: [], cooldown: [] }), { sessionLength: '14' });
    expect(budget.status).toBe('over');
    expect(budget.compression.fits).toBe(false);
    expect(budget.focus.type).toBe('trim');
    expect(budget.trims.map(trim => trim.name)).not.toContain('Back Squat');
    expect(budget.trims.map(trim => trim.name)).not.toContain('Bench Press');
    expect(budget.trimmedFits).toBe(true);
  });

  it('tells the athlete to split the day when even the main lifts overflow', () => {
    const exercises = Array.from({ length: 2 }, (_, i) => lift({ name: `Lift ${i + 1}`, sets: 6, reps: '10', rest: '60s' }));
    const budget = getSessionBudget(day({ exercises, warmup: [], cooldown: [] }), { sessionLength: '10' });
    expect(budget.trims.length).toBe(0);
    expect(budget.focus.type).toBe('split');
    expect(budget.focus.text).toContain('split it across two sessions');
  });

  it('reports unreadable warm-up blocks instead of counting them as zero', () => {
    const budget = getSessionBudget(
      day({ warmup: [{ name: 'Bike', duration: 'easy' }, { name: 'Bands', duration: '5 min' }] }),
      { sessionLength: '60' }
    );
    expect(budget.warmupMinutes).toBe(5);
    expect(budget.unknownDurations).toBe(1);
  });

  it('says nothing is timed on an empty day', () => {
    const budget = getSessionBudget({ id: 'day9', label: 'Rest', exercises: [] }, { sessionLength: '60' });
    expect(budget.estimatedMinutes).toBe(0);
    expect(budget.focus.type).toBe('empty');
  });
});

describe('getWeekBudget', () => {
  const week = [
    day({ id: 'day1', label: 'Push', exercises: [lift()] }),
    day({ id: 'day2', label: 'Legs', exercises: [lift({ name: 'Back Squat', sets: 5, rest: '180s' })] })
  ];

  it('counts how many sessions fit and names the worst day', () => {
    // 16 min push day fits 20; the 26 min leg day does not.
    const result = getWeekBudget(week, { sessionLength: '20' });
    expect(result.days).toHaveLength(2);
    expect(result.fits).toBe(1);
    expect(result.over).toBe(1);
    expect(result.worstDay.label).toBe('Legs');
    expect(result.focus.type).toBe('over');
    expect(result.focus.text).toContain('Legs');
  });

  it('skips rest days with no exercises', () => {
    const result = getWeekBudget([...week, { id: 'day3', label: 'Rest', exercises: [] }], { sessionLength: '60' });
    expect(result.days).toHaveLength(2);
  });

  it('averages the planned minutes', () => {
    const result = getWeekBudget(week, { sessionLength: '60' });
    // 16 min push day, 26 min leg day (5x8 squat at 180 s rest).
    expect(result.totalMinutes).toBe(42);
    expect(result.averageMinutes).toBe(21);
  });

  it('handles a week with nothing to time', () => {
    const result = getWeekBudget([], { sessionLength: '60' });
    expect(result.days).toHaveLength(0);
    expect(result.focus.type).toBe('empty');
  });
});
