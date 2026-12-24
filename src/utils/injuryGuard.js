// Injury-safe exercise guard.
// The onboarding wizard asks about lower-back, knee, shoulder, wrist and neck
// problems, but the generated plan is free text: nothing checks the lifts
// against those answers after the prompt. This module scans a week's schedule
// for exercises that commonly aggravate each flagged area and proposes a
// safer substitute from the same exercise library.
//
// Matching is keyword-based and deliberately conservative: plans are free text,
// so there is no id to look up. Rules are coaching heuristics, not medical
// advice — every flagged lift explains why, names one cue, and the UI carries
// a clear "check with a professional" note. When a safe substitute cannot be
// found, the flag stays with a cue and no swap button rather than guessing.
import {
  SUBSTITUTES,
  detectPattern,
  detectEquipment,
  equipmentLabel,
  patternLabel
} from './substitution';

export const INJURY_AREAS = Object.freeze([
  { id: 'back', label: 'Lower back', icon: 'spine' },
  { id: 'knees', label: 'Knees', icon: 'knee' },
  { id: 'shoulders', label: 'Shoulders', icon: 'dumbbell' },
  { id: 'wrists', label: 'Wrists', icon: 'hand' },
  { id: 'neck', label: 'Neck', icon: 'neck' }
]);

export const SEVERITY = Object.freeze({
  avoid: 'avoid',
  caution: 'caution'
});

export const SEVERITY_LABEL = Object.freeze({
  avoid: 'High strain',
  caution: 'Check form'
});

const AREA_IDS = INJURY_AREAS.map(area => area.id);

const rule = (id, severity, terms, reason, cue, options = {}) => ({
  id,
  severity,
  terms,
  reason,
  cue,
  swapTo: options.swapTo || [],
  allowFallback: options.allowFallback !== false
});

// Rules per problem area, most specific first. The first rule that matches an
// exercise in an area wins, so "jump squat" is read as a plyometric before the
// generic loaded-squat caution catches it.
export const AREA_RULES = Object.freeze({
  back: Object.freeze([
    rule('back-hinge', 'avoid',
      ['deadlift', 'deadlifts', 'rdl', 'romanian', 'stiff leg', 'good morning', 'good mornings'],
      'Heavy hinging puts a long lever on the lower back.',
      'Use a hip bridge or a supported leg curl until the back settles.',
      { swapTo: ['Glute Bridge', 'Seated Leg Curl', 'Cable Pull-Through'] }),
    rule('back-extension', 'avoid',
      ['back extension', 'back extensions', 'hyperextension', 'hyperextensions'],
      'Extending the spine against load can pinch a sore lower back.',
      'Keep the hips on the floor and squeeze the glutes instead.',
      { swapTo: ['Glute Bridge', 'Seated Leg Curl'] }),
    rule('back-bent-row', 'avoid',
      ['bent over', 'bentover', 'barbell row', 'barbell rows', 't bar row', 't bar rows', 'pendlay', 'landmine row'],
      'Bending over with a load strains the lower back.',
      'A chest-supported row takes the lower back out of the lift.',
      { swapTo: ['Chest-Supported Machine Row', 'Seated Cable Row'] }),
    rule('back-flexion', 'avoid',
      ['sit up', 'sit ups', 'situp', 'situps', 'russian twist', 'russian twists', 'v up', 'v ups', 'toe touch', 'toe touches'],
      'Repeated spinal flexion under load can aggravate the lower back.',
      'Anti-rotation core work protects the spine while it heals.',
      { swapTo: ['Pallof Press', 'Plank'] }),
    rule('back-crunch', 'caution',
      ['crunch', 'crunches'],
      'Rounding the spine under load can irritate the lower back.',
      'Keep the range small and stop if the back rounds or pinches.',
      { swapTo: ['Pallof Press', 'Plank'] }),
    rule('back-squat', 'caution',
      ['squat', 'squats'],
      'Axial load asks the lower back to brace hard.',
      'Brace before every rep, keep a neutral spine, and stop if you feel a pinch.',
      { swapTo: ['Leg Press', 'Glute Bridge'] })
  ]),

  knees: Object.freeze([
    rule('knees-impact', 'avoid',
      ['jump', 'jumps', 'jumping', 'jump squat', 'box jump', 'jump lunge', 'plyo', 'plyometric',
        'burpee', 'burpees', 'tuck jump', 'depth jump', 'hop', 'hops', 'hopping', 'bound', 'bounds',
        'bounding', 'skater', 'skaters', 'jump rope', 'sprint', 'sprints'],
      'Plyometrics and jumping slam the knee joint.',
      'Trade the jump for controlled tempo work.',
      { swapTo: ['Leg Press', 'Leg Extension'] }),
    rule('knees-deep', 'avoid',
      ['sissy squat', 'sissy squats', 'pistol', 'pistols', 'pistol squat', 'hack squat', 'hack squats', 'deep squat'],
      'Deep knee flexion under load can irritate a sore knee.',
      'Keep a partial, pain-free range with a controlled tempo.',
      { swapTo: ['Leg Press', 'Leg Extension'] }),
    rule('knees-loaded', 'caution',
      ['squat', 'squats', 'lunge', 'lunges', 'split squat', 'split squats', 'step up', 'step ups',
        'stepup', 'stepups', 'bulgarian', 'bulgarian split squat'],
      'Loaded knee bending asks a lot of a sore joint.',
      'Stay in a pain-free range and keep the knee tracking over the toes.',
      { swapTo: ['Leg Press', 'Leg Extension'] })
  ]),

  shoulders: Object.freeze([
    rule('shoulders-behind-neck', 'avoid',
      ['behind neck', 'behind the neck', 'behind neck press'],
      'Pressing behind the neck puts the shoulder in its most pinched position.',
      'Keep every press in front of the face.',
      { swapTo: ['Landmine Press', 'Barbell Floor Press'] }),
    rule('shoulders-overhead', 'avoid',
      ['overhead press', 'overhead presses', 'shoulder press', 'shoulder presses', 'military press',
        'push press', 'arnold press', 'pike push', 'pike push up', 'pike push ups', 'kettlebell press',
        'seated dumbbell press', 'dumbbell press', 'barbell press', 'z press', 'overhead pressing'],
      'Pressing straight overhead can pinch a sore shoulder.',
      'An angled landmine press loads the shoulder without the pinch.',
      { swapTo: ['Landmine Press'] }),
    rule('shoulders-upright-row', 'avoid',
      ['upright row', 'upright rows'],
      'A narrow-grip upright row can impinge the shoulder.',
      'Lead with the elbows and stop at shoulder height.',
      { swapTo: ['Dumbbell Lateral Raise', 'Cable Lateral Raise', 'Band Lateral Raise'] }),
    rule('shoulders-dip', 'avoid',
      ['dip', 'dips', 'bench dip', 'bench dips', 'triceps dip'],
      'Dips sink the shoulder into deep extension under bodyweight.',
      'Pushdowns train the triceps without the shoulder stretch.',
      { swapTo: ['Cable Rope Pushdown', 'Band Pushdown'] }),
    rule('shoulders-triceps-overhead', 'caution',
      ['overhead extension', 'overhead triceps', 'triceps extension', 'overhead dumbbell extension',
        'skull crusher', 'skull crushers'],
      'Deep overhead elbow flexion can provoke a sore shoulder.',
      'Keep the elbows narrow and stop short of a painful stretch.',
      { swapTo: ['Cable Rope Pushdown', 'Band Pushdown'] }),
    rule('shoulders-chest-press', 'caution',
      ['bench press', 'bench presses', 'chest press', 'chest presses', 'push up', 'push ups',
        'pushup', 'pushups', 'close grip bench press'],
      'Pressing from a deep chest stretch can pinch the front of the shoulder.',
      'Tuck the elbows to ~45°, keep the shoulders down and back, and stop short of pain.',
      { swapTo: ['Barbell Floor Press'] }),
    rule('shoulders-fly', 'caution',
      ['pec deck', 'chest fly', 'chest flye', 'cable fly', 'cable flye', 'dumbbell fly', 'dumbbell flye',
        'fly', 'flye', 'flys', 'flyes', 'cable crossover'],
      'A deep fly stretch loads the front of the shoulder.',
      'Limit the stretch to a comfortable range and keep a soft elbow.',
      { swapTo: ['Barbell Floor Press'] })
  ]),

  wrists: Object.freeze([
    rule('wrists-push', 'avoid',
      ['push up', 'push ups', 'pushup', 'pushups', 'burpee', 'burpees'],
      'Bodyweight on flat palms bends the wrist back sharply.',
      'Use dumbbell handles or push-up bars so the wrist stays neutral.',
      { swapTo: ['Dumbbell Bench Press', 'Chest Press Machine', 'Standing Cable Chest Press'] }),
    rule('wrists-plank', 'caution',
      ['plank', 'planks', 'mountain climber', 'mountain climbers'],
      'Holding bodyweight on flat palms loads the wrist in extension.',
      'Drop to your forearms instead of flat palms.',
      { swapTo: ['Pallof Press'] }),
    rule('wrists-loaded', 'avoid',
      ['wrist curl', 'wrist curls', 'wrist extension', 'wrist extensions', 'handstand', 'handstands',
        'planche', 'wrist roller'],
      'Loaded wrist bending directly stresses a sore wrist.',
      'Skip loaded wrist work until it settles.',
      { allowFallback: false }),
    rule('wrists-front-rack', 'caution',
      ['front squat', 'front squats', 'clean', 'cleans', 'clean and press', 'power clean', 'hang clean',
        'snatch', 'snatches', 'front rack'],
      'The front rack bends the wrist back under load.',
      'Use straps or a neutral grip, and keep the wrist stacked over the forearm.',
      { swapTo: ['Goblet Squat', 'Leg Press'] }),
    rule('wrists-curl', 'caution',
      ['barbell curl', 'barbell curls', 'straight bar curl', 'straight bar curls', 'straight bar'],
      'A straight bar locks the wrist and can aggravate it.',
      'An EZ bar or neutral-grip dumbbells keep the wrist happier.',
      { swapTo: ['EZ-Bar Curl', 'Dumbbell Incline Curl'] })
  ]),

  neck: Object.freeze([
    rule('neck-behind', 'avoid',
      ['behind neck', 'behind the neck', 'behind neck press'],
      'Loading the neck behind the head strains the cervical spine.',
      'Keep pressing in front of the face.',
      { swapTo: ['Landmine Press', 'Barbell Floor Press'] }),
    rule('neck-direct', 'avoid',
      ['neck harness', 'neck curl', 'neck curls', 'neck extension', 'neck extensions', 'wrestler bridge',
        'neck press'],
      'Direct neck loading under fatigue can strain the neck.',
      'Skip direct neck work until it settles.',
      { allowFallback: false }),
    rule('neck-overhead', 'caution',
      ['overhead press', 'shoulder press', 'military press', 'push press', 'upright row', 'arnold press'],
      'Pressing or pulling overhead asks the neck to stabilise hard.',
      "Keep the neck long and neutral — don't jut the chin forward.",
      { swapTo: ['Landmine Press'] }),
    rule('neck-shrug', 'caution',
      ['shrug', 'shrugs'],
      'Shrugging toward the ears can tighten an irritated neck.',
      'Glide the shoulders back and down instead of up.',
      { swapTo: ['Cable Face Pull', 'Dumbbell Reverse Fly'] }),
    rule('neck-situp', 'caution',
      ['sit up', 'sit ups', 'situp', 'situps', 'crunch', 'crunches'],
      'Pulling the head forward can strain the neck.',
      'Keep the chin tucked and let the ribs move, not the neck.',
      { swapTo: ['Pallof Press', 'Plank'] })
  ])
});

const RULES_BY_ID = {};
Object.values(AREA_RULES).forEach(rules => {
  rules.forEach(item => { RULES_BY_ID[item.id] = item; });
});

const normalize = (value) => String(value ?? '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const pad = (text) => ` ${text} `;

const areaMeta = (id) => INJURY_AREAS.find(area => area.id === id) || null;

// Same order as the onboarding list, ignoring "none", unknown ids and repeats.
export const normalizeAreas = (areas) => {
  const list = Array.isArray(areas) ? areas : [];
  const present = new Set(
    list.map(item => String(item ?? '').trim().toLowerCase()).filter(Boolean)
  );
  return AREA_IDS.filter(id => present.has(id));
};

export const areaLabel = (id) => areaMeta(id)?.label || '';

export const areaIcon = (id) => areaMeta(id)?.icon || 'alert';

// One exercise against every flagged area: first matching rule per area, worst
// severity overall. An empty or non-string name matches nothing.
export const evaluateExercise = (name, areas = []) => {
  const active = normalizeAreas(areas);
  const text = normalize(name);
  const matches = [];
  if (!text) return { name: String(name ?? ''), matches, severity: null };

  const padded = pad(text);
  for (const areaId of active) {
    const hit = (AREA_RULES[areaId] || []).find(item => item.terms.some(term => padded.includes(pad(term))));
    if (!hit) continue;
    matches.push({
      areaId,
      areaLabel: areaMeta(areaId).label,
      ruleId: hit.id,
      severity: hit.severity,
      reason: hit.reason,
      cue: hit.cue
    });
  }

  const severity = matches.some(item => item.severity === SEVERITY.avoid)
    ? SEVERITY.avoid
    : (matches.length ? SEVERITY.caution : null);

  return { name: String(name ?? ''), matches, severity };
};

// Finds a substitute that is itself clear of every flagged area. Preferred swaps
// from the matched rules are tried first, then same-pattern library entries,
// unless a matched rule forbids generic fallbacks (loaded wrist / neck work).
export const findSaferSwap = (name, areas = [], { catalog = SUBSTITUTES } = {}) => {
  const active = normalizeAreas(areas);
  const self = normalize(name);
  if (!active.length || !self) return null;

  const evaluation = evaluateExercise(name, active);
  if (!evaluation.matches.length) return null;

  const byName = new Map();
  catalog.forEach(item => {
    if (item?.name) byName.set(normalize(item.name), item);
  });

  const tried = new Set([self]);
  const format = (candidate) => {
    if (!candidate?.name) return null;
    const key = normalize(candidate.name);
    if (!key || tried.has(key)) return null;
    tried.add(key);
    if (evaluateExercise(candidate.name, active).matches.length) return null;
    const equipment = candidate.equipment || detectEquipment(candidate.name);
    const pattern = candidate.pattern || detectPattern(candidate.name);
    return {
      name: candidate.name,
      guide: candidate.guide || '',
      equipment,
      equipmentLabel: equipmentLabel(equipment),
      pattern,
      patternLabel: pattern ? patternLabel(pattern) : ''
    };
  };

  const matchedRules = evaluation.matches
    .map(match => RULES_BY_ID[match.ruleId])
    .filter(Boolean);

  for (const item of matchedRules) {
    for (const preferredName of item.swapTo) {
      const found = byName.get(normalize(preferredName));
      const chosen = format(found);
      if (chosen) return chosen;
    }
  }

  if (matchedRules.some(item => item.allowFallback === false)) return null;

  const pattern = detectPattern(name);
  if (!pattern) return null;
  for (const item of catalog) {
    if (item?.pattern !== pattern) continue;
    const chosen = format(item);
    if (chosen) return chosen;
  }
  return null;
};

// Scans one week's schedule. Avoid flags come first, then cautions, each group
// in schedule order. Exercises with a blank name are skipped, not counted.
export const scanWeek = ({ schedule, areas } = {}) => {
  const active = normalizeAreas(areas);
  const days = Array.isArray(schedule) ? schedule : [];
  const flags = [];
  let checked = 0;

  days.forEach((day, dayIndex) => {
    const exercises = Array.isArray(day?.exercises) ? day.exercises : [];
    exercises.forEach((exercise, exerciseIndex) => {
      const name = typeof exercise?.name === 'string' ? exercise.name.trim() : '';
      if (!name) return;
      checked += 1;
      if (!active.length) return;
      const evaluation = evaluateExercise(name, active);
      if (!evaluation.matches.length) return;
      flags.push({
        key: `${dayIndex}-${exerciseIndex}`,
        dayIndex,
        dayLabel: day?.label || `Day ${dayIndex + 1}`,
        exerciseIndex,
        name,
        severity: evaluation.severity,
        matches: evaluation.matches,
        swap: findSaferSwap(name, active)
      });
    });
  });

  const rank = { avoid: 0, caution: 1 };
  const sorted = flags
    .map((flag, index) => ({ flag, index }))
    .sort((a, b) => (rank[a.flag.severity] - rank[b.flag.severity]) || (a.index - b.index))
    .map(entry => entry.flag);

  return {
    areas: active,
    areaLabels: active.map(id => areaLabel(id)),
    flags: sorted,
    totalExercises: checked,
    clearCount: Math.max(0, checked - sorted.length),
    avoidCount: sorted.filter(flag => flag.severity === SEVERITY.avoid).length,
    cautionCount: sorted.filter(flag => flag.severity === SEVERITY.caution).length
  };
};

// Returns a new schedule with one exercise swapped. Sets, reps and rest stay;
// the weight cue is kept only when the kit is unchanged, otherwise it resets so
// a barbell number never lands on a dumbbell or bodyweight movement.
export const applyInjurySwap = (schedule, dayIndex, exerciseIndex, swap) => {
  if (!Array.isArray(schedule) || !swap?.name) return schedule;
  const day = schedule[dayIndex];
  const current = day?.exercises?.[exerciseIndex];
  const nextName = String(swap.name).trim();
  if (!current || !nextName) return schedule;

  const swapEquipment = swap.equipment || detectEquipment(nextName);
  const sameKit = detectEquipment(current.name) === swapEquipment;

  return schedule.map((item, di) => {
    if (di !== dayIndex) return item;
    return {
      ...item,
      exercises: item.exercises.map((exercise, ei) => {
        if (ei !== exerciseIndex) return exercise;
        return {
          ...exercise,
          name: nextName,
          guide: swap.guide || exercise.guide || '',
          weight: sameKit ? exercise.weight : 'Start: light, pain-free'
        };
      })
    };
  });
};
