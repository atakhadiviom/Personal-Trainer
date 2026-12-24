import { describe, it, expect } from 'vitest';
import {
  AREA_RULES,
  INJURY_AREAS,
  applyInjurySwap,
  areaIcon,
  areaLabel,
  evaluateExercise,
  findSaferSwap,
  normalizeAreas,
  scanWeek
} from '../utils/injuryGuard';
import { SUBSTITUTES } from '../utils/substitution';

const normalize = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const catalogNames = new Set(SUBSTITUTES.map(item => normalize(item.name)));
const ALL_AREAS = INJURY_AREAS.map(area => area.id);

describe('injuryGuard normalization', () => {
  it('keeps known areas in a stable order, ignores none and unknown values, dedupes', () => {
    expect(normalizeAreas(['knees', 'none', 'back', 'BACK', 'ankle', null, 'shoulders'])).toEqual([
      'back', 'knees', 'shoulders'
    ]);
    expect(normalizeAreas(['none'])).toEqual([]);
    expect(normalizeAreas(null)).toEqual([]);
    expect(normalizeAreas('knees')).toEqual([]);
  });

  it('exposes labels and icons for every area', () => {
    expect(INJURY_AREAS.map(area => area.id)).toEqual(['back', 'knees', 'shoulders', 'wrists', 'neck']);
    expect(areaLabel('back')).toBe('Lower back');
    expect(areaLabel('unknown')).toBe('');
    expect(areaIcon('shoulders')).toBe('dumbbell');
    expect(areaIcon('unknown')).toBe('alert');
  });
});

describe('evaluateExercise', () => {
  it('returns no matches for blank names, unknown movements or empty areas', () => {
    expect(evaluateExercise('', ['back']).matches).toEqual([]);
    expect(evaluateExercise('   ', ['back']).severity).toBeNull();
    expect(evaluateExercise(null, ['back']).matches).toEqual([]);
    expect(evaluateExercise('Bench Press', []).matches).toEqual([]);
    expect(evaluateExercise('Wall Sit', ['back', 'knees']).matches).toEqual([]);
  });

  it('flags lower-back risks and stays quiet on supported lifts', () => {
    const deadlift = evaluateExercise('Barbell Deadlift', ['back']);
    expect(deadlift.severity).toBe('avoid');
    expect(deadlift.matches[0]).toMatchObject({ areaId: 'back', ruleId: 'back-hinge' });
    expect(deadlift.matches[0].reason).toMatch(/lower back/i);
    expect(deadlift.matches[0].cue).toMatch(/glute|leg curl|hip/i);

    expect(evaluateExercise('Dumbbell Romanian Deadlift', ['back']).severity).toBe('avoid');
    expect(evaluateExercise('Back Extension', ['back']).severity).toBe('avoid');
    expect(evaluateExercise('Barbell Bent-Over Row', ['back']).severity).toBe('avoid');
    expect(evaluateExercise('T-Bar Row', ['back']).severity).toBe('avoid');
    expect(evaluateExercise('Weighted Decline Sit-Up', ['back']).severity).toBe('avoid');
    expect(evaluateExercise('Russian Twist', ['back']).severity).toBe('avoid');
    expect(evaluateExercise('Ab Crunch Machine', ['back'])).toMatchObject({ severity: 'caution' });
    expect(evaluateExercise('Barbell Back Squat', ['back'])).toMatchObject({ severity: 'caution' });

    expect(evaluateExercise('Leg Press', ['back']).matches).toEqual([]);
    expect(evaluateExercise('Chest-Supported Machine Row', ['back']).matches).toEqual([]);
    expect(evaluateExercise('Plank', ['back']).matches).toEqual([]);
    expect(evaluateExercise('Glute Bridge', ['back']).matches).toEqual([]);
  });

  it('flags knee risks, with plyometrics as high strain and loaded squats as a form check', () => {
    const jump = evaluateExercise('Jump Squat', ['knees']);
    expect(jump.severity).toBe('avoid');
    expect(jump.matches[0].ruleId).toBe('knees-impact');

    expect(evaluateExercise('Box Jump', ['knees']).severity).toBe('avoid');
    expect(evaluateExercise('Burpees', ['knees']).severity).toBe('avoid');
    expect(evaluateExercise('Sissy Squat', ['knees']).matches[0].ruleId).toBe('knees-deep');
    expect(evaluateExercise('Pistol Squat', ['knees']).severity).toBe('avoid');
    expect(evaluateExercise('Bulgarian Split Squat', ['knees']).severity).toBe('caution');
    expect(evaluateExercise('Walking Lunge', ['knees']).severity).toBe('caution');

    expect(evaluateExercise('Leg Press', ['knees']).matches).toEqual([]);
    expect(evaluateExercise('Leg Extension', ['knees']).matches).toEqual([]);
    expect(evaluateExercise('Hip Thrust', ['knees']).matches).toEqual([]);
  });

  it('flags shoulder risks without double-flagging one movement', () => {
    const press = evaluateExercise('Standing Overhead Press', ['shoulders']);
    expect(press.severity).toBe('avoid');
    expect(press.matches).toHaveLength(1);
    expect(press.matches[0].ruleId).toBe('shoulders-overhead');

    expect(evaluateExercise('Seated Dumbbell Shoulder Press', ['shoulders']).severity).toBe('avoid');
    expect(evaluateExercise('Pike Push-Up', ['shoulders']).severity).toBe('avoid');
    expect(evaluateExercise('Behind-the-Neck Press', ['shoulders']).matches[0].ruleId).toBe('shoulders-behind-neck');
    expect(evaluateExercise('Upright Row', ['shoulders']).severity).toBe('avoid');
    expect(evaluateExercise('Bench Dip', ['shoulders']).severity).toBe('avoid');
    expect(evaluateExercise('Barbell Bench Press', ['shoulders'])).toMatchObject({ severity: 'caution' });
    expect(evaluateExercise('Pec Deck', ['shoulders']).matches[0].ruleId).toBe('shoulders-fly');
    expect(evaluateExercise('Overhead Dumbbell Extension', ['shoulders']).severity).toBe('caution');

    expect(evaluateExercise('Landmine Press', ['shoulders']).matches).toEqual([]);
    expect(evaluateExercise('Barbell Floor Press', ['shoulders']).matches).toEqual([]);
    expect(evaluateExercise('Dumbbell Lateral Raise', ['shoulders']).matches).toEqual([]);
    expect(evaluateExercise('Cable Rope Pushdown', ['shoulders']).matches).toEqual([]);
  });

  it('flags wrist risks and hands out no guessed swap for loaded wrist work', () => {
    const pushUp = evaluateExercise('Push-Up', ['wrists']);
    expect(pushUp.severity).toBe('avoid');
    expect(pushUp.matches[0].ruleId).toBe('wrists-push');
    expect(evaluateExercise('Plank', ['wrists']).severity).toBe('caution');
    expect(evaluateExercise('Banded Wrist Curl', ['wrists']).severity).toBe('avoid');
    expect(evaluateExercise('Front Squat', ['wrists']).severity).toBe('caution');
    expect(evaluateExercise('Power Clean', ['wrists']).severity).toBe('caution');
    expect(evaluateExercise('Barbell Curl', ['wrists']).severity).toBe('caution');

    expect(evaluateExercise('EZ-Bar Curl', ['wrists']).matches).toEqual([]);
    expect(evaluateExercise('Dumbbell Bench Press', ['wrists']).matches).toEqual([]);
    expect(evaluateExercise('Chest Press Machine', ['wrists']).matches).toEqual([]);
    expect(findSaferSwap('Banded Wrist Curl', ['wrists'])).toBeNull();
  });

  it('flags neck risks and leaves neutral pulls alone', () => {
    expect(evaluateExercise('Behind the Neck Press', ['neck']).severity).toBe('avoid');
    expect(evaluateExercise('Neck Harness', ['neck']).severity).toBe('avoid');
    expect(evaluateExercise('Shrug Machine', ['neck']).severity).toBe('caution');
    expect(evaluateExercise('Sit-Up', ['neck']).severity).toBe('caution');
    expect(findSaferSwap('Neck Harness', ['neck'])).toBeNull();

    expect(evaluateExercise('Cable Face Pull', ['neck']).matches).toEqual([]);
    expect(evaluateExercise('Lat Pulldown', ['neck']).matches).toEqual([]);
  });
});

describe('findSaferSwap', () => {
  it('prefers a clean, same-intent swap for each area', () => {
    expect(findSaferSwap('Barbell Deadlift', ['back']).name).toBe('Glute Bridge');
    expect(findSaferSwap('Barbell Bent-Over Row', ['back']).name).toBe('Chest-Supported Machine Row');
    expect(findSaferSwap('Weighted Decline Sit-Up', ['back']).name).toBe('Pallof Press');
    expect(findSaferSwap('Barbell Back Squat', ['knees']).name).toBe('Leg Press');
    expect(findSaferSwap('Box Jump', ['knees']).name).toBe('Leg Press');
    expect(findSaferSwap('Standing Overhead Press', ['shoulders']).name).toBe('Landmine Press');
    expect(findSaferSwap('Bench Dip', ['shoulders']).name).toBe('Cable Rope Pushdown');
    expect(findSaferSwap('Upright Row', ['shoulders']).name).toBe('Dumbbell Lateral Raise');
    expect(findSaferSwap('Push-Up', ['wrists']).name).toBe('Dumbbell Bench Press');
    expect(findSaferSwap('Plank', ['wrists']).name).toBe('Pallof Press');
    expect(findSaferSwap('Front Squat', ['wrists']).name).toBe('Goblet Squat');
    expect(findSaferSwap('Barbell Curl', ['wrists']).name).toBe('EZ-Bar Curl');
    expect(findSaferSwap('Behind-the-Neck Press', ['neck']).name).toBe('Landmine Press');
    expect(findSaferSwap('Shrug', ['neck']).name).toBe('Cable Face Pull');
  });

  it('skips a preferred swap that still clashes with another flagged area', () => {
    // Dumbbell Bench Press is fine for wrists, but a bench press is only a
    // "caution" for shoulders, so the floor press wins when both are flagged.
    const both = findSaferSwap('Push-Up', ['wrists', 'shoulders']);
    expect(both.name).toBe('Barbell Floor Press');
    expect(evaluateExercise(both.name, ['wrists', 'shoulders']).matches).toEqual([]);
    expect(findSaferSwap('Push-Up', ['wrists']).name).toBe('Dumbbell Bench Press');
  });

  it('never suggests a substitute that is itself flagged for the active areas', () => {
    const risky = [
      'Barbell Deadlift', 'Barbell Bent-Over Row', 'Back Extension', 'Weighted Decline Sit-Up',
      'Russian Twist', 'Ab Crunch Machine', 'Barbell Back Squat', 'Box Jump', 'Burpees',
      'Sissy Squat', 'Pistol Squat', 'Bulgarian Split Squat', 'Walking Lunge',
      'Standing Overhead Press', 'Seated Dumbbell Shoulder Press', 'Pike Push-Up',
      'Behind-the-Neck Press', 'Upright Row', 'Bench Dip', 'Barbell Bench Press', 'Pec Deck',
      'Overhead Dumbbell Extension', 'Push-Up', 'Plank', 'Banded Wrist Curl', 'Front Squat',
      'Power Clean', 'Barbell Curl', 'Neck Harness', 'Shrug Machine', 'Sit-Up'
    ];
    for (const name of risky) {
      const active = ALL_AREAS.filter(area => evaluateExercise(name, [area]).matches.length);
      const swap = findSaferSwap(name, ALL_AREAS);
      if (swap) {
        expect(evaluateExercise(swap.name, ALL_AREAS).matches, `${name} → ${swap.name}`).toEqual([]);
        expect(swap.guide.length).toBeGreaterThan(0);
        expect(swap.equipmentLabel.length).toBeGreaterThan(0);
      }
      else {
        expect(active.length).toBeGreaterThan(0);
      }
    }
  });

  it('returns null for an unknown lift, a safe lift or an empty area list', () => {
    expect(findSaferSwap('', ['back'])).toBeNull();
    expect(findSaferSwap('Cable Face Pull', ['back'])).toBeNull();
    expect(findSaferSwap('Barbell Deadlift', [])).toBeNull();
    expect(findSaferSwap('Made-Up Machine', ['back'])).toBeNull();
  });

  it('every preferred swap named in the rules exists in the exercise library', () => {
    Object.values(AREA_RULES).flat().forEach(rule => {
      rule.swapTo.forEach(name => {
        expect(catalogNames.has(normalize(name)), `${rule.id} → ${name}`).toBe(true);
      });
    });
  });

  it('falls back to a same-pattern safe option when no preferred swap matches', () => {
    const swap = findSaferSwap('Barbell Romanian Deadlift', ['back']);
    expect(swap.name).toBe('Glute Bridge');
    expect(swap.pattern).toBe('hinge');
    expect(swap.patternLabel).toBe('Hinge');
    expect(swap.equipmentLabel).toBe('Bodyweight');
  });
});

const SCHEDULE = [
  {
    id: 'day1',
    label: 'Lower Body',
    exercises: [
      { name: 'Barbell Back Squat', sets: 4, reps: '6-8', rest: '120s', weight: 'Start: 40kg', guide: 'Brace.' },
      { name: 'Romanian Deadlift', sets: 3, reps: '8-10', rest: '90s', weight: 'Start: 50kg', guide: 'Hinge.' },
      { name: 'Leg Press', sets: 3, reps: '10-12', rest: '90s', weight: 'Start: 80kg', guide: 'Press.' }
    ]
  },
  {
    id: 'day2',
    label: 'Upper Body',
    exercises: [
      { name: '', sets: 3 },
      { name: 'Pull-Up', sets: 3, reps: '6-8', rest: '90s', weight: 'Bodyweight' },
      { name: 'Barbell Bench Press', sets: 4, reps: '6-8', rest: '120s', weight: 'Start: 40kg', guide: 'Tuck.' },
      { name: 'Banded Wrist Curl', sets: 3, reps: '15', rest: '45s', weight: 'Band' }
    ]
  }
];

describe('scanWeek', () => {
  it('reports flags worst-first with day, exercise, rules and safe swaps', () => {
    const result = scanWeek({ schedule: SCHEDULE, areas: ['back', 'shoulders', 'wrists'] });

    expect(result.areas).toEqual(['back', 'shoulders', 'wrists']);
    expect(result.totalExercises).toBe(6);
    expect(result.flags).toHaveLength(4);
    expect(result.avoidCount).toBe(2);
    expect(result.cautionCount).toBe(2);
    expect(result.clearCount).toBe(2);
    expect(result.areaLabels).toEqual(['Lower back', 'Shoulders', 'Wrists']);

    expect(result.flags.map(flag => flag.name)).toEqual([
      'Romanian Deadlift',
      'Banded Wrist Curl',
      'Barbell Back Squat',
      'Barbell Bench Press'
    ]);
    expect(result.flags.map(flag => flag.severity)).toEqual(['avoid', 'avoid', 'caution', 'caution']);
    expect(result.flags[0].swap.name).toBe('Glute Bridge');

    const squat = result.flags.find(flag => flag.name === 'Barbell Back Squat');
    expect(squat).toMatchObject({ dayIndex: 0, dayLabel: 'Lower Body', exerciseIndex: 0, key: '0-0', severity: 'caution' });
    expect(squat.swap.name).toBe('Leg Press');
    expect(squat.matches.map(match => match.areaId)).toEqual(['back']);

    const bench = result.flags.find(flag => flag.name === 'Barbell Bench Press');
    expect(bench).toMatchObject({ dayIndex: 1, exerciseIndex: 2, severity: 'caution', key: '1-2' });
    expect(bench.matches[0].areaId).toBe('shoulders');
    expect(bench.swap.name).toBe('Barbell Floor Press');

    const wrist = result.flags.find(flag => flag.name === 'Banded Wrist Curl');
    expect(wrist.swap).toBeNull();
    expect(wrist.severity).toBe('avoid');
  });

  it('keeps caution-only weeks out of the avoid bucket and sorts them in order', () => {
    const result = scanWeek({
      schedule: [{ label: 'Push', exercises: [{ name: 'Barbell Bench Press' }, { name: 'Push-Up' }] }],
      areas: ['shoulders', 'wrists']
    });
    expect(result.flags.map(flag => flag.name)).toEqual(['Push-Up', 'Barbell Bench Press']);
    expect(result.flags.map(flag => flag.severity)).toEqual(['avoid', 'caution']);
    expect(result.avoidCount).toBe(1);
    expect(result.cautionCount).toBe(1);
  });

  it('returns clear counts when nothing clashes and handles missing inputs', () => {
    const clear = scanWeek({
      schedule: [{ label: 'Pull', exercises: [{ name: 'Lat Pulldown' }, { name: 'Cable Face Pull' }] }],
      areas: ['back', 'shoulders']
    });
    expect(clear.flags).toEqual([]);
    expect(clear.clearCount).toBe(2);
    expect(clear.totalExercises).toBe(2);
    expect(clear.avoidCount).toBe(0);

    const noAreas = scanWeek({ schedule: SCHEDULE, areas: ['none'] });
    expect(noAreas.areas).toEqual([]);
    expect(noAreas.flags).toEqual([]);
    expect(noAreas.totalExercises).toBe(6);

    expect(scanWeek({ schedule: null, areas: ['back'] }).flags).toEqual([]);
    expect(scanWeek().totalExercises).toBe(0);
  });
});

describe('applyInjurySwap', () => {
  it('replaces one exercise, keeps sets/reps/rest and resets weight when the kit changes', () => {
    const original = JSON.parse(JSON.stringify(SCHEDULE));
    const swap = findSaferSwap('Barbell Back Squat', ['back', 'knees']);
    const next = applyInjurySwap(SCHEDULE, 0, 0, swap);

    expect(next).not.toBe(SCHEDULE);
    expect(next[0].exercises[0]).toMatchObject({
      name: 'Leg Press',
      sets: 4,
      reps: '6-8',
      rest: '120s',
      weight: 'Start: light, pain-free',
      guide: swap.guide
    });
    expect(next[0].exercises[1]).toBe(SCHEDULE[0].exercises[1]);
    expect(next[1]).toBe(SCHEDULE[1]);
    expect(SCHEDULE).toEqual(original);
  });

  it('keeps the weight cue when the kit is unchanged', () => {
    const swap = findSaferSwap('Barbell Bench Press', ['shoulders']);
    const next = applyInjurySwap(SCHEDULE, 1, 2, swap);
    expect(next[1].exercises[2]).toMatchObject({
      name: 'Barbell Floor Press',
      weight: 'Start: 40kg',
      sets: 4,
      reps: '6-8',
      rest: '120s'
    });
  });

  it('returns the same schedule for invalid inputs', () => {
    expect(applyInjurySwap(SCHEDULE, 9, 0, { name: 'Glute Bridge' })).toBe(SCHEDULE);
    expect(applyInjurySwap(SCHEDULE, 0, 9, { name: 'Glute Bridge' })).toBe(SCHEDULE);
    expect(applyInjurySwap(SCHEDULE, 0, 0, null)).toBe(SCHEDULE);
    expect(applyInjurySwap(null, 0, 0, { name: 'Glute Bridge' })).toBeNull();
  });
});
