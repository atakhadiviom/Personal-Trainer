import { describe, it, expect } from 'vitest';
import {
  CALENDAR_WEEKS,
  DEFAULT_DURATION_MINUTES,
  DEFAULT_TIME,
  MAX_DURATION_MINUTES,
  MIN_DURATION_MINUTES,
  REMINDER_MINUTES,
  WEEKDAYS,
  buildCalendarEvents,
  buildCalendarExport,
  defaultWeekdayAssignment,
  describeSession,
  escapeIcsText,
  foldIcsLine,
  formatIcsLocalDateTime,
  formatIcsUtcDateTime,
  formatShortDate,
  formatTime,
  getDayEntries,
  normalizeDuration,
  normalizeWeek,
  parseTime,
  validateWeekdayAssignment,
  weeksRemainingFor
} from '../utils/calendarExport';

// Monday 21 Dec 2026, 12:00 local time.
const TODAY = new Date(2026, 11, 21, 12, 0, 0);

const lift = (over = {}) => ({
  name: 'Bench Press',
  sets: 3,
  reps: '8-12',
  rest: '90s',
  ...over
});

const day = (id, label, exercises = [lift()]) => ({ id, label, exercises });

const SCHEDULE = [
  day('day1', 'Upper Body Push', [
    lift({ name: 'Bench Press', sets: 4, reps: '8-12' }),
    lift({ name: 'Incline DB Press', sets: 3, reps: '10-12' })
  ]),
  day('day2', 'Lower Body', [lift({ name: 'Back Squat', sets: 4, reps: '6-8' })]),
  day('day3', 'Pull & Core', [lift({ name: 'Deadlift', sets: 3, reps: '5' })])
];

const ASSIGN_3 = { day1: 'MO', day2: 'WE', day3: 'FR' };

const unfold = (ics) => ics.replace(/\r\n /g, '');
const byteLength = (text) => new TextEncoder().encode(text).length;

describe('getDayEntries', () => {
  it('keeps valid days, falls back to positional keys and drops empty junk', () => {
    const entries = getDayEntries([
      null,
      { label: 'Push', exercises: [lift()] },
      { id: 'legs', label: 'Legs' },
      { id: 'empty' },
      'nope',
      { id: 'push', label: 'Push', exercises: [] }
    ]);

    expect(entries.map(e => e.key)).toEqual(['day2', 'legs', 'push']);
    expect(entries.map(e => e.label)).toEqual(['Push', 'Legs', 'Push']);
  });

  it('makes duplicate day ids unique instead of overwriting the earlier day', () => {
    const entries = getDayEntries([
      { id: 'day1', label: 'Push', exercises: [lift()] },
      { id: 'day1', label: 'Pull', exercises: [lift()] }
    ]);

    expect(entries.map(e => e.key)).toEqual(['day1', 'day1-2']);
    expect(entries.map(e => e.label)).toEqual(['Push', 'Pull']);
  });

  it('returns an empty list for non-array input', () => {
    expect(getDayEntries(null)).toEqual([]);
    expect(getDayEntries(undefined)).toEqual([]);
    expect(getDayEntries({})).toEqual([]);
  });
});

describe('defaultWeekdayAssignment', () => {
  it('splits three days as Mon/Wed/Fri and leaves gaps for two and four days', () => {
    expect(defaultWeekdayAssignment(SCHEDULE)).toEqual({ day1: 'MO', day2: 'WE', day3: 'FR' });
    expect(defaultWeekdayAssignment([day('a', 'A'), day('b', 'B')])).toEqual({ a: 'MO', b: 'TH' });
    expect(defaultWeekdayAssignment([day('a', 'A'), day('b', 'B'), day('c', 'C'), day('d', 'D')]))
      .toEqual({ a: 'MO', b: 'TU', c: 'TH', d: 'SA' });
    expect(defaultWeekdayAssignment([day('only', 'Only')])).toEqual({ only: 'MO' });
  });

  it('assigns all seven weekdays and leaves an eighth day unassigned', () => {
    const seven = WEEKDAYS.map((w, i) => day(`d${i}`, `Day ${i}`));
    expect(Object.values(defaultWeekdayAssignment(seven))).toEqual(WEEKDAYS.map(w => w.id));

    const eight = [...seven, day('d7', 'Extra')];
    const assignment = defaultWeekdayAssignment(eight);
    expect(assignment.d7).toBeNull();
    expect(validateWeekdayAssignment(eight, assignment).unassigned).toEqual(['d7']);
  });

  it('returns an empty object for an empty schedule', () => {
    expect(defaultWeekdayAssignment([])).toEqual({});
  });
});

describe('parseTime', () => {
  it('parses 24-hour and 12-hour times into hours, minutes and padded text', () => {
    expect(parseTime('18:00')).toEqual({ hours: 18, minutes: 0, text: '18:00' });
    expect(parseTime('07:05')).toEqual({ hours: 7, minutes: 5, text: '07:05' });
    expect(parseTime('6:30 pm')).toEqual({ hours: 18, minutes: 30, text: '18:30' });
    expect(parseTime('6am')).toEqual({ hours: 6, minutes: 0, text: '06:00' });
    expect(parseTime('6 PM')).toEqual({ hours: 18, minutes: 0, text: '18:00' });
    expect(parseTime('12:00 am')).toEqual({ hours: 0, minutes: 0, text: '00:00' });
    expect(parseTime('12:30 pm')).toEqual({ hours: 12, minutes: 30, text: '12:30' });
    expect(parseTime('23:59')).toEqual({ hours: 23, minutes: 59, text: '23:59' });
  });

  it('rejects out-of-range times and falls back to the supplied time, then 18:00', () => {
    expect(parseTime('25:00', '07:30')).toEqual({ hours: 7, minutes: 30, text: '07:30' });
    expect(parseTime('13:00 pm', '07:30')).toEqual({ hours: 7, minutes: 30, text: '07:30' });
    expect(parseTime('10:75')).toEqual({ hours: 18, minutes: 0, text: DEFAULT_TIME });
    expect(parseTime('')).toEqual({ hours: 18, minutes: 0, text: DEFAULT_TIME });
    expect(parseTime(null)).toEqual({ hours: 18, minutes: 0, text: DEFAULT_TIME });
    expect(parseTime('not a time', 'also bad')).toEqual({ hours: 18, minutes: 0, text: DEFAULT_TIME });
  });

  it('formats a padded HH:MM string', () => {
    expect(formatTime(7, 5)).toBe('07:05');
    expect(formatTime(18, 0)).toBe('18:00');
  });
});

describe('normalizeDuration and normalizeWeek', () => {
  it('clamps duration to the supported range and falls back on junk', () => {
    expect(normalizeDuration(45)).toBe(45);
    expect(normalizeDuration('60')).toBe(60);
    expect(normalizeDuration('59.6')).toBe(60);
    expect(normalizeDuration(5)).toBe(MIN_DURATION_MINUTES);
    expect(normalizeDuration(999)).toBe(MAX_DURATION_MINUTES);
    expect(normalizeDuration('')).toBe(DEFAULT_DURATION_MINUTES);
    expect(normalizeDuration('abc')).toBe(DEFAULT_DURATION_MINUTES);
    expect(normalizeDuration('abc', 45)).toBe(45);
    expect(normalizeDuration(undefined, 'nope')).toBe(DEFAULT_DURATION_MINUTES);
  });

  it('clamps the program week to 1..12 and counts remaining weeks inclusively', () => {
    expect(normalizeWeek(1)).toBe(1);
    expect(normalizeWeek('3')).toBe(3);
    expect(normalizeWeek(0)).toBe(1);
    expect(normalizeWeek(99)).toBe(CALENDAR_WEEKS);
    expect(normalizeWeek('abc')).toBe(1);
    expect(weeksRemainingFor(1)).toBe(12);
    expect(weeksRemainingFor(5)).toBe(8);
    expect(weeksRemainingFor(12)).toBe(1);
  });
});

describe('validateWeekdayAssignment', () => {
  it('accepts one distinct weekday per training day', () => {
    const result = validateWeekdayAssignment(SCHEDULE, ASSIGN_3);
    expect(result.valid).toBe(true);
    expect(result.duplicates).toEqual([]);
    expect(result.unassigned).toEqual([]);
    expect(result.invalid).toEqual([]);
  });

  it('reports duplicate weekdays', () => {
    const result = validateWeekdayAssignment(SCHEDULE, { day1: 'MO', day2: 'MO', day3: 'FR' });
    expect(result.valid).toBe(false);
    expect(result.duplicates).toEqual(['MO']);
  });

  it('reports missing and unknown weekdays separately', () => {
    const result = validateWeekdayAssignment(SCHEDULE, { day1: 'MO', day2: '', day3: 'FUNDAY' });
    expect(result.valid).toBe(false);
    expect(result.unassigned).toEqual(['day2']);
    expect(result.invalid).toEqual([{ dayKey: 'day3', weekday: 'FUNDAY' }]);
  });

  it('is invalid for an empty schedule', () => {
    const result = validateWeekdayAssignment([], {});
    expect(result.valid).toBe(false);
    expect(result.hasDays).toBe(false);
  });
});

describe('buildCalendarEvents', () => {
  it('creates one weekly event per training day for all 12 weeks', () => {
    const plan = buildCalendarEvents({
      schedule: SCHEDULE,
      week: 1,
      assignment: ASSIGN_3,
      time: '18:00',
      durationMinutes: 60,
      today: TODAY
    });

    expect(plan.valid).toBe(true);
    expect(plan.week).toBe(1);
    expect(plan.weeksRemaining).toBe(12);
    expect(plan.events).toHaveLength(3);
    expect(plan.totalOccurrences).toBe(36);
    expect(plan.skipped).toEqual([]);

    const [first, second, third] = plan.events;
    expect(first.start).toEqual(new Date(2026, 11, 21, 18, 0, 0));
    expect(first.end).toEqual(new Date(2026, 11, 21, 19, 0, 0));
    expect(second.start).toEqual(new Date(2026, 11, 23, 18, 0, 0));
    expect(third.start).toEqual(new Date(2026, 11, 25, 18, 0, 0));
    expect(plan.events.map(e => e.weekday)).toEqual(['MO', 'WE', 'FR']);
    expect(plan.events.map(e => e.occurrences)).toEqual([12, 12, 12]);
    expect(plan.events.map(e => e.rrule)).toEqual([
      'FREQ=WEEKLY;COUNT=12',
      'FREQ=WEEKLY;COUNT=12',
      'FREQ=WEEKLY;COUNT=12'
    ]);
    expect(plan.events.every(e => e.rolled === false)).toBe(true);
    expect(first.summary).toBe('NovaFit: Upper Body Push');
  });

  it('counts only the program weeks that remain from the selected week', () => {
    const plan = buildCalendarEvents({
      schedule: SCHEDULE,
      week: 5,
      assignment: ASSIGN_3,
      today: TODAY
    });

    expect(plan.weeksRemaining).toBe(8);
    expect(plan.events.map(e => e.occurrences)).toEqual([8, 8, 8]);
    expect(plan.totalOccurrences).toBe(24);
    expect(plan.events[0].rrule).toBe('FREQ=WEEKLY;COUNT=8');
  });

  it('rolls a day whose time already passed to next week and drops one occurrence', () => {
    const evening = new Date(2026, 11, 21, 19, 0, 0); // Monday after the 18:00 session
    const plan = buildCalendarEvents({
      schedule: SCHEDULE,
      week: 1,
      assignment: ASSIGN_3,
      time: '18:00',
      today: evening
    });

    expect(plan.events.map(e => e.dayKey)).toEqual(['day2', 'day3', 'day1']);
    const byKey = Object.fromEntries(plan.events.map(e => [e.dayKey, e]));
    expect(byKey.day1.start).toEqual(new Date(2026, 11, 28, 18, 0, 0));
    expect(byKey.day1.rolled).toBe(true);
    expect(byKey.day1.occurrences).toBe(11);
    expect(byKey.day1.rrule).toBe('FREQ=WEEKLY;COUNT=11');
    expect(byKey.day2.start).toEqual(new Date(2026, 11, 23, 18, 0, 0));
    expect(byKey.day2.rolled).toBe(false);
    expect(byKey.day2.occurrences).toBe(12);
    expect(byKey.day3.occurrences).toBe(12);
    expect(plan.totalOccurrences).toBe(35);
  });

  it('treats a session starting at this exact minute as already passed', () => {
    const plan = buildCalendarEvents({
      schedule: [day('day1', 'Push')],
      week: 1,
      assignment: { day1: 'MO' },
      time: '18:00',
      today: new Date(2026, 11, 21, 18, 0, 0)
    });

    expect(plan.events[0].start).toEqual(new Date(2026, 11, 28, 18, 0, 0));
    expect(plan.events[0].occurrences).toBe(11);
  });

  it('skips a day in the final week when it has already passed', () => {
    const plan = buildCalendarEvents({
      schedule: SCHEDULE,
      week: 12,
      assignment: ASSIGN_3,
      time: '18:00',
      today: new Date(2026, 11, 21, 19, 0, 0)
    });

    expect(plan.valid).toBe(true);
    expect(plan.weeksRemaining).toBe(1);
    expect(plan.events).toHaveLength(2);
    expect(plan.events.map(e => e.dayKey)).toEqual(['day2', 'day3']);
    expect(plan.events.map(e => e.occurrences)).toEqual([1, 1]);
    expect(plan.skipped).toEqual([
      { dayKey: 'day1', label: 'Upper Body Push', weekday: 'MO', reason: 'no-weeks-left' }
    ]);
    expect(plan.totalOccurrences).toBe(2);
  });

  it('returns no events when the last week has fully passed', () => {
    const plan = buildCalendarEvents({
      schedule: SCHEDULE,
      week: 12,
      assignment: ASSIGN_3,
      today: new Date(2026, 11, 27, 19, 0, 0) // Sunday evening
    });

    expect(plan.valid).toBe(true);
    expect(plan.events).toEqual([]);
    expect(plan.skipped).toHaveLength(3);
    expect(plan.totalOccurrences).toBe(0);
  });

  it('refuses duplicate, missing or unknown weekdays without inventing events', () => {
    const duplicate = buildCalendarEvents({
      schedule: SCHEDULE,
      assignment: { day1: 'MO', day2: 'MO', day3: 'FR' },
      today: TODAY
    });
    expect(duplicate.valid).toBe(false);
    expect(duplicate.duplicates).toEqual(['MO']);
    expect(duplicate.events).toEqual([]);

    const missing = buildCalendarEvents({
      schedule: SCHEDULE,
      assignment: { day1: 'MO', day2: '', day3: 'FR' },
      today: TODAY
    });
    expect(missing.valid).toBe(false);
    expect(missing.unassigned).toEqual(['day2']);
    expect(missing.events).toEqual([]);
  });

  it('handles an empty schedule as invalid with no days', () => {
    const plan = buildCalendarEvents({ schedule: [], assignment: {}, today: TODAY });
    expect(plan.valid).toBe(false);
    expect(plan.hasDays).toBe(false);
    expect(plan.events).toEqual([]);
    expect(plan.totalOccurrences).toBe(0);
  });

  it('applies custom start time and duration, including sessions crossing midnight', () => {
    const morning = buildCalendarEvents({
      schedule: [day('day1', 'Push')],
      week: 1,
      assignment: { day1: 'MO' },
      time: '07:30',
      durationMinutes: 45,
      today: new Date(2026, 11, 21, 6, 0, 0)
    });
    expect(morning.events[0].start).toEqual(new Date(2026, 11, 21, 7, 30, 0));
    expect(morning.events[0].end).toEqual(new Date(2026, 11, 21, 8, 15, 0));
    expect(morning.time).toEqual({ hours: 7, minutes: 30, text: '07:30' });

    const late = buildCalendarEvents({
      schedule: [day('day1', 'Push')],
      week: 1,
      assignment: { day1: 'MO' },
      time: '23:30',
      durationMinutes: 60,
      today: TODAY
    });
    expect(late.events[0].start).toEqual(new Date(2026, 11, 21, 23, 30, 0));
    expect(late.events[0].end).toEqual(new Date(2026, 11, 22, 0, 30, 0));
  });

  it('sorts events chronologically even when day ids are out of weekday order', () => {
    const plan = buildCalendarEvents({
      schedule: SCHEDULE,
      week: 1,
      assignment: { day1: 'FR', day2: 'MO', day3: 'WE' },
      today: TODAY
    });

    expect(plan.events.map(e => e.dayKey)).toEqual(['day2', 'day3', 'day1']);
    expect(plan.events.map(e => e.start.getDate())).toEqual([21, 23, 25]);
  });

  it('treats an invalid reference date as now rather than crashing', () => {
    const plan = buildCalendarEvents({
      schedule: [day('day1', 'Push')],
      week: 1,
      assignment: { day1: 'MO' },
      today: new Date('not a date')
    });
    expect(plan.valid).toBe(true);
    expect(plan.events).toHaveLength(1);
    expect(Number.isNaN(plan.events[0].start.getTime())).toBe(false);
  });
});

describe('describeSession', () => {
  it('lists numbered exercises with sets and reps under the program week', () => {
    expect(describeSession(SCHEDULE[0], 4)).toBe([
      'Week 4 of 12',
      '1. Bench Press (4×8-12)',
      '2. Incline DB Press (3×10-12)',
      'Log sets and see form cues in NovaFit AI.'
    ].join('\n'));
  });

  it('copes with partial exercises and falls back when nothing is named', () => {
    const partial = {
      exercises: [
        { name: 'Plank', sets: 3 },
        { name: 'Pull-Up', reps: 'AMRAP' },
        { name: '  ' },
        null
      ]
    };
    expect(describeSession(partial, 2)).toContain('1. Plank (3 sets)');
    expect(describeSession(partial, 2)).toContain('2. Pull-Up (AMRAP reps)');
    expect(describeSession(partial, 2)).not.toContain('3.');

    expect(describeSession({ exercises: [] }, 1)).toContain('Open NovaFit for the full session.');
    expect(describeSession({}, 1)).toContain('Week 1 of 12');
    expect(describeSession({ exercises: 'nope' }, 99)).toContain('Week 12 of 12');
  });
});

describe('escapeIcsText and foldIcsLine', () => {
  it('escapes backslashes, newlines, semicolons and commas', () => {
    expect(escapeIcsText('a,b;c\\d')).toBe('a\\,b\\;c\\\\d');
    expect(escapeIcsText('line1\r\nline2\nline3\rline4')).toBe('line1\\nline2\\nline3\\nline4');
    expect(escapeIcsText(null)).toBe('');
  });

  it('leaves short lines alone and folds longer lines at 75 octets with a leading space', () => {
    const short = 'SUMMARY:NovaFit: Push';
    expect(foldIcsLine(short)).toBe(short);

    const exact = `DESCRIPTION:${'a'.repeat(63)}`; // 12 + 63 = 75 octets
    expect(byteLength(exact)).toBe(75);
    expect(foldIcsLine(exact)).toBe(exact);

    const long = `DESCRIPTION:${'a'.repeat(100)}`;
    const folded = foldIcsLine(long);
    const physical = folded.split('\r\n');
    expect(physical.length).toBeGreaterThan(1);
    expect(physical[1].startsWith(' ')).toBe(true);
    physical.forEach(line => expect(byteLength(line)).toBeLessThanOrEqual(75));
    expect(unfold(folded)).toBe(long);
  });

  it('never splits multi-byte characters while folding', () => {
    const line = `SUMMARY:${'بالاتنه '.repeat(12)}🏋️`;
    const folded = foldIcsLine(line);
    const physical = folded.split('\r\n');
    physical.forEach(part => expect(byteLength(part)).toBeLessThanOrEqual(75));
    expect(unfold(folded)).toBe(line);
    expect(folded).not.toContain('\uFFFD');
  });
});

describe('buildCalendarExport', () => {
  const baseOptions = {
    schedule: SCHEDULE,
    week: 1,
    assignment: ASSIGN_3,
    time: '18:00',
    durationMinutes: 60,
    today: TODAY
  };

  it('writes a complete VCALENDAR with CRLF endings and three VEVENT blocks', () => {
    const result = buildCalendarExport(baseOptions);
    const { ics, fileName } = result;

    expect(fileName).toBe('novafit-week-1-training.ics');
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics).toContain('PRODID:-//NovaFit AI//Training Calendar//EN');
    expect(ics).toContain('CALSCALE:GREGORIAN');
    expect(ics).toContain('X-WR-CALNAME:NovaFit Training - Week 1');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);

    const unfolded = unfold(ics);
    expect(unfolded.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(unfolded.match(/END:VEVENT/g)).toHaveLength(3);
    expect(unfolded.match(/BEGIN:VALARM/g)).toHaveLength(3);
    expect(unfolded.match(/END:VALARM/g)).toHaveLength(3);
  });

  it('writes floating local times, a weekly rule, a reminder and deterministic identifiers', () => {
    const first = buildCalendarExport(baseOptions);
    const second = buildCalendarExport(baseOptions);
    expect(first.ics).toBe(second.ics);

    const unfolded = unfold(first.ics);
    expect(unfolded).toContain(`DTSTAMP:${formatIcsUtcDateTime(TODAY)}`);
    expect(unfolded).toContain('UID:novafit-w1-day1-MO@novafitai.tech');
    expect(unfolded).toContain('UID:novafit-w1-day2-WE@novafitai.tech');
    expect(unfolded).toContain('UID:novafit-w1-day3-FR@novafitai.tech');
    expect(unfolded).toContain('DTSTART:20261221T180000\r\n');
    expect(unfolded).toContain('DTEND:20261221T190000\r\n');
    expect(unfolded).toContain('RRULE:FREQ=WEEKLY;COUNT=12\r\n');
    expect(unfolded).toContain(`TRIGGER:-PT${REMINDER_MINUTES}M\r\n`);
    expect(unfolded).toContain('ACTION:DISPLAY\r\n');
    expect(unfolded).not.toContain('DTSTART:20261221T180000Z');
  });

  it('includes the session label and exercise list in the event text', () => {
    const { ics } = buildCalendarExport(baseOptions);
    const unfolded = unfold(ics);

    expect(unfolded).toContain('SUMMARY:NovaFit: Upper Body Push\r\n');
    expect(unfolded).toContain(
      'DESCRIPTION:Week 1 of 12\\n1. Bench Press (4×8-12)\\n2. Incline DB Press (3×10-12)\\nLog sets and see form cues in NovaFit AI.\r\n'
    );
  });

  it('keeps every physical line within 75 octets for long labels and exercise lists', () => {
    const longDay = day('long', 'Full Body Strength, Power; & Conditioning\\Session', [
      lift({ name: 'Romanian Deadlift with a Long Descriptive Exercise Name', sets: 5, reps: '6-8' }),
      lift({ name: 'Single-Arm Dumbbell Row on a Bench, each side', sets: 4, reps: '10-12' }),
      lift({ name: 'Cable Face Pull with External Rotation', sets: 3, reps: '15-20' })
    ]);
    const { ics } = buildCalendarExport({
      schedule: [longDay],
      week: 3,
      assignment: { long: 'TU' },
      today: TODAY
    });

    const physical = ics.split('\r\n').filter(Boolean);
    physical.forEach(line => expect(byteLength(line)).toBeLessThanOrEqual(75));

    const unfolded = unfold(ics);
    expect(unfolded).toContain('SUMMARY:NovaFit: Full Body Strength\\, Power\\; & Conditioning\\\\Session\r\n');
    expect(unfolded).toContain('1. Romanian Deadlift with a Long Descriptive Exercise Name (5×6-8)');
    expect(unfolded).toContain('3. Cable Face Pull with External Rotation (3×15-20)');
  });

  it('writes escaped newlines inside a label instead of breaking the calendar', () => {
    const odd = day('odd', 'Push\nDay', []);
    const { ics } = buildCalendarExport({
      schedule: [odd],
      week: 1,
      assignment: { odd: 'MO' },
      today: TODAY
    });
    const unfolded = unfold(ics);
    expect(unfolded).toContain('SUMMARY:NovaFit: Push\\nDay\r\n');
    expect(unfolded).toContain('BEGIN:VEVENT');
  });

  it('returns an empty ics when the plan is invalid or has no future events', () => {
    const invalid = buildCalendarExport({
      ...baseOptions,
      assignment: { day1: 'MO', day2: 'MO', day3: 'FR' }
    });
    expect(invalid.ics).toBe('');
    expect(invalid.fileName).toBe('novafit-week-1-training.ics');

    const empty = buildCalendarExport({ ...baseOptions, schedule: [] });
    expect(empty.ics).toBe('');

    const finished = buildCalendarExport({
      ...baseOptions,
      week: 12,
      today: new Date(2026, 11, 27, 19, 0, 0)
    });
    expect(finished.valid).toBe(true);
    expect(finished.events).toEqual([]);
    expect(finished.ics).toBe('');
    expect(finished.fileName).toBe('novafit-week-12-training.ics');
  });

  it('uses the selected week in the file name, UID and week count', () => {
    const result = buildCalendarExport({
      ...baseOptions,
      week: 3,
      today: new Date(2026, 11, 21, 19, 0, 0)
    });
    const unfolded = unfold(result.ics);

    expect(result.fileName).toBe('novafit-week-3-training.ics');
    expect(unfolded).toContain('UID:novafit-w3-day1-MO@novafitai.tech');
    expect(unfolded).toContain('RRULE:FREQ=WEEKLY;COUNT=9\r\n');
    expect(unfolded).toContain('DESCRIPTION:Week 3 of 12\\n');
    expect(unfolded).toContain('X-WR-CALNAME:NovaFit Training - Week 3');
  });
});

describe('date helpers', () => {
  it('formats local and UTC timestamps in iCalendar form', () => {
    const date = new Date(2026, 0, 5, 7, 8, 9);
    expect(formatIcsLocalDateTime(date)).toBe('20260105T070809');
    expect(formatIcsUtcDateTime(new Date(Date.UTC(2026, 0, 5, 7, 8, 9)))).toBe('20260105T070809Z');
    expect(formatShortDate(date)).toBe('5 Jan');
    expect(formatShortDate(new Date('nope'))).toBe('');
  });
});
