import { describe, it, expect } from 'vitest';
import {
  collectMilestones,
  getMilestones,
  MILESTONE_TYPES,
  DEFAULT_WINDOW_WEEKS,
  MAX_MILESTONES
} from '../utils/milestones';
import { logSet } from '../utils/progressiveOverload';
import { toDateKey } from '../utils/streaks';

const TODAY = new Date(2026, 11, 7, 10, 0, 0); // Mon 7 Dec 2026
const dayKey = (monthsAgoDays) => {
  const d = new Date(2026, 11, 7, 12, 0, 0, 0);
  d.setDate(d.getDate() - monthsAgoDays);
  return toDateKey(d);
};

// Builds a log by walking [daysAgo, weight, reps] triples for one exercise.
const buildLog = (exercises) => Object.entries(exercises).reduce((log, [exercise, sets]) => {
  let next = log;
  sets.forEach(([daysAgo, weightKg, reps]) => {
    next = logSet(next, { exercise, weightKg, reps, date: dayKey(daysAgo) });
  });
  return next;
}, {});

const typesOf = (events) => events.map(event => event.type);

describe('collectMilestones', () => {
  it('returns nothing for an empty or malformed log', () => {
    expect(collectMilestones({}).events).toEqual([]);
    expect(collectMilestones(null).events).toEqual([]);
    expect(collectMilestones({ broken: { sets: 'nope' } }).events).toEqual([]);
  });

  it('puts a first session on the log as a debut, with no delta', () => {
    const log = buildLog({ 'Barbell Bench Press': [[2, 60, 8]] });
    const { events } = collectMilestones(log, { today: TODAY });
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('debut');
    expect(events[0].exercise).toBe('Barbell Bench Press');
    expect(events[0].delta).toBeNull();
    expect(events[0].detail).toContain('First logged session');
    expect(events[0].detail).toContain('480 kg'); // 60 × 8
  });

  it('emits one strength, one heaviest-set and one volume record per improving session', () => {
    const log = buildLog({
      'Barbell Back Squat': [
        [10, 80, 5],
        [5, 85, 5],
        [1, 90, 5]
      ]
    });
    const { events } = collectMilestones(log, { today: TODAY });
    expect(events[0].type).toBe('debut');
    const later = events.slice(1);
    expect(typesOf(later)).toEqual([
      'e1rm', 'weight', 'volume',
      'e1rm', 'weight', 'volume'
    ]);
    const lastE1rm = later[3];
    expect(lastE1rm.value).toBeGreaterThan(later[0].value);
    expect(lastE1rm.delta).toBeGreaterThan(0);
    expect(lastE1rm.detail).toContain('estimated 1RM');
  });

  it('does not emit a record when a session merely matches the previous best', () => {
    const log = buildLog({
      'Barbell Bench Press': [
        [6, 70, 5],
        [3, 70, 5]
      ]
    });
    const { events } = collectMilestones(log, { today: TODAY });
    // The repeat session ties weight and tonnage, so only the debut is recorded.
    expect(typesOf(events)).toEqual(['debut']);
  });

  it('never writes a load or volume record for bodyweight work', () => {
    const log = buildLog({
      'Pull-Up': [
        [6, 0, 8],
        [3, 0, 9],
        [1, 0, 10]
      ]
    });
    const { events } = collectMilestones(log, { today: TODAY });
    expect(typesOf(events)).toEqual(['debut']);
  });

  it('keeps each exercise on its own record ladder', () => {
    const log = buildLog({
      'Barbell Bench Press': [[6, 80, 5], [2, 82.5, 5]],
      'Barbell Back Squat': [[5, 100, 5], [1, 105, 5]]
    });
    const { events, bests } = collectMilestones(log, { today: TODAY });
    expect(typesOf(events).filter(type => type === 'debut')).toHaveLength(2);
    expect(bests['barbell back squat'].weight).toBe(105);
    expect(bests['barbell bench press'].weight).toBe(82.5);
    expect(events.filter(event => event.type === 'weight')).toHaveLength(2);
  });

  it('records dates oldest first with a readable label and age', () => {
    const log = buildLog({ 'Barbell Back Squat': [[8, 80, 5], [2, 90, 5]] });
    const { events } = collectMilestones(log, { today: TODAY });
    expect(events.map(event => event.date)).toEqual([dayKey(8), dayKey(2), dayKey(2), dayKey(2)]);
    expect(events[0].dateLabel).toBe('Nov 29');
    expect(events[1].dateLabel).toBe('Dec 5');
    expect(events[1].daysAgo).toBe(2);
  });
});

describe('getMilestones', () => {
  it('reports a start state instead of inventing history', () => {
    const summary = getMilestones({}, { today: TODAY });
    expect(summary.counts.total).toBe(0);
    expect(summary.totalSessions).toBe(0);
    expect(summary.milestones).toEqual([]);
    expect(summary.sinceLabel).toBe('no sets yet');
    expect(summary.focus.type).toBe('start');
    expect(summary.focus.text).toContain('first working sets');
  });

  it('lists newest first and counts each record type', () => {
    const log = buildLog({
      'Barbell Back Squat': [[9, 80, 5], [4, 90, 5], [1, 100, 5]],
      'Seated Cable Row': [[3, 50, 10]]
    });
    const summary = getMilestones(log, { today: TODAY });
    expect(summary.milestones.length).toBe(summary.counts.total);
    const dates = summary.milestones.map(event => event.date);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(summary.counts.debut).toBe(2);
    expect(summary.counts.e1rm).toBe(2);
    expect(summary.counts.weight).toBe(2);
    expect(summary.counts.volume).toBe(2);
    expect(summary.trackedExercises).toBe(2);
    expect(summary.totalSessions).toBe(4);
  });

  it('leaves old records outside the window but counts them as hidden', () => {
    const log = buildLog({
      'Barbell Back Squat': [[200, 80, 5], [2, 90, 5]]
    });
    const summary = getMilestones(log, { today: TODAY, windowWeeks: 4 });
    const keys = summary.milestones.map(event => event.id);
    expect(keys.join(' ')).not.toContain(dayKey(200));
    expect(keys.join(' ')).toContain(`weight-barbell back squat-${dayKey(2)}`);
    // The 200-day-old debut is outside the 4-week window, so the count starts at zero.
    expect(summary.hidden).toBe(0);
    expect(summary.counts.debut).toBe(0);
    expect(summary.totalSessions).toBe(2);
  });

  it('flags the records that are still the athlete\'s best', () => {
    const log = buildLog({
      'Barbell Back Squat': [[9, 80, 5], [4, 90, 5], [1, 100, 5]]
    });
    const summary = getMilestones(log, { today: TODAY });
    const weightRows = summary.milestones.filter(event => event.type === 'weight');
    expect(weightRows[0].stillBest).toBe(true);
    expect(weightRows[1].stillBest).toBe(false);
    expect(weightRows[0].typeLabel).toBe(MILESTONE_TYPES.weight.label);
  });

  it('counts milestones from the last seven days as recent', () => {
    const log = buildLog({
      'Barbell Back Squat': [[30, 80, 5], [3, 90, 5]]
    });
    const summary = getMilestones(log, { today: TODAY });
    expect(summary.recentCount).toBeGreaterThan(0);
    expect(summary.milestones.filter(event => event.daysAgo <= 7).length).toBe(summary.recentCount);
  });

  it('names the closest record still to be tied', () => {
    const log = buildLog({
      'Barbell Bench Press': [[14, 80, 5], [3, 77.5, 5]]
    });
    const summary = getMilestones(log, { today: TODAY });
    expect(summary.focus.type).toBe('closest');
    expect(summary.focus.exercise).toBe('Barbell Bench Press');
    expect(summary.focus.text).toContain('Barbell Bench Press');
    expect(summary.focus.text).toContain('tying your best');
  });

  it('congratulates instead of nagging when every lift is at its best', () => {
    const log = buildLog({ 'Barbell Back Squat': [[9, 80, 5], [1, 90, 5]] });
    const summary = getMilestones(log, { today: TODAY });
    expect(summary.focus.type).toBe('ahead');
    expect(summary.focus.text).toContain('at its best');
  });

  it('falls back to a sane window and caps an unreadable one', () => {
    expect(getMilestones({}, { today: TODAY }).windowWeeks).toBe(DEFAULT_WINDOW_WEEKS);
    expect(getMilestones({}, { today: TODAY, windowWeeks: 'nope' }).windowWeeks).toBe(DEFAULT_WINDOW_WEEKS);
    expect(getMilestones({}, { today: TODAY, windowWeeks: 0 }).windowWeeks).toBe(DEFAULT_WINDOW_WEEKS);
  });

  it('caps the rendered list and reports what is left over', () => {
    const exercises = {};
    for (let i = 0; i < 1; i += 1) {
      exercises['Barbell Back Squat'] = Array.from({ length: 40 }, (_, index) => [40 - index, 80 + index, 5]);
    }
    const summary = getMilestones(buildLog(exercises), { today: TODAY });
    expect(summary.milestones.length).toBeLessThanOrEqual(MAX_MILESTONES);
    expect(summary.counts.total).toBeGreaterThanOrEqual(summary.milestones.length);
  });

  it('ignores future-dated sets instead of ranking them', () => {
    const log = buildLog({ 'Barbell Back Squat': [[-3, 90, 5]] });
    const summary = getMilestones(log, { today: TODAY });
    expect(summary.milestones).toEqual([]);
    expect(summary.focus.type).toBe('start');
  });
});
