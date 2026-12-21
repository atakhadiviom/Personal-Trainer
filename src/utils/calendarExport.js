// Training calendar export (.ics).
//
// The plan gives a week of sessions but no weekdays and no dates: the athlete trains
// when their life allows. This module turns the current week's schedule into an
// RFC 5545 iCalendar file with one weekly recurring event per training day for every
// program week still ahead, each with a 30-minute reminder. Times are written as
// floating local time so the athlete's own calendar rings at 18:00 in their timezone,
// not 18:00 UTC.
//
// Nothing is guessed silently: two sessions cannot share a weekday, a day whose time
// has already passed this week rolls to next week and loses one occurrence, and the
// final program week produces no event for a day already behind us.

export const CALENDAR_WEEKS = 12;
export const DEFAULT_TIME = '18:00';
export const DEFAULT_DURATION_MINUTES = 60;
export const MIN_DURATION_MINUTES = 10;
export const MAX_DURATION_MINUTES = 240;
export const REMINDER_MINUTES = 30;
export const ICS_PRODID = '-//NovaFit AI//Training Calendar//EN';
export const ICS_UID_DOMAIN = 'novafitai.tech';
export const LINE_FOLD_OCTETS = 75;

// Monday-first, with the RFC 5545 weekday code and its Monday-based column.
export const WEEKDAYS = Object.freeze([
  { id: 'MO', label: 'Mon', name: 'Monday', index: 0 },
  { id: 'TU', label: 'Tue', name: 'Tuesday', index: 1 },
  { id: 'WE', label: 'Wed', name: 'Wednesday', index: 2 },
  { id: 'TH', label: 'Thu', name: 'Thursday', index: 3 },
  { id: 'FR', label: 'Fri', name: 'Friday', index: 4 },
  { id: 'SA', label: 'Sat', name: 'Saturday', index: 5 },
  { id: 'SU', label: 'Sun', name: 'Sunday', index: 6 }
]);

export const WEEKDAY_BY_ID = Object.freeze(
  WEEKDAYS.reduce((map, weekday) => ({ ...map, [weekday.id]: weekday }), {})
);

// Sensible default splits: the gaps are deliberate, not just the first N days.
const DEFAULT_WEEKDAY_IDS = Object.freeze({
  1: ['MO'],
  2: ['MO', 'TH'],
  3: ['MO', 'WE', 'FR'],
  4: ['MO', 'TU', 'TH', 'SA'],
  5: ['MO', 'TU', 'WE', 'FR', 'SA'],
  6: ['MO', 'TU', 'WE', 'TH', 'FR', 'SA'],
  7: ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']
});

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n) => String(n).padStart(2, '0');

const isValidDate = (value) => value instanceof Date && !Number.isNaN(value.getTime());

/**
 * Training days with stable, unique keys. A missing id falls back to its position;
 * a duplicate id is suffixed instead of silently overwriting the earlier day.
 */
export const getDayEntries = (schedule) => {
  if (!Array.isArray(schedule)) return [];
  const used = new Set();
  const entries = [];
  schedule.forEach((day, index) => {
    if (!day || typeof day !== 'object') return;
    const explicitLabel = typeof day.label === 'string' ? day.label.trim() : '';
    const hasExercises = Array.isArray(day.exercises) && day.exercises.length > 0;
    if (!explicitLabel && !hasExercises) return;
    const label = explicitLabel || `Training day ${index + 1}`;
    const base = day.id != null && String(day.id).trim() ? String(day.id).trim() : `day${index + 1}`;
    let key = base;
    let suffix = 2;
    while (used.has(key)) {
      key = `${base}-${suffix}`;
      suffix += 1;
    }
    used.add(key);
    entries.push({ key, index, day, label });
  });
  return entries;
};

/**
 * Default weekday per training day for a week with this many sessions. A week with
 * more than seven days leaves the extras unassigned rather than double-booking.
 */
export const defaultWeekdayAssignment = (schedule) => {
  const entries = getDayEntries(schedule);
  const defaults = DEFAULT_WEEKDAY_IDS[Math.min(entries.length, 7)] || [];
  const assignment = {};
  entries.forEach((entry, index) => {
    assignment[entry.key] = defaults[index] || null;
  });
  return assignment;
};

export const formatTime = (hours, minutes) =>
  `${pad2(hours)}:${pad2(minutes)}`;

const parseTimeParts = (value) => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  const match = text.match(/^(\d{1,2})(?:[:.](\d{1,2}))?\s*(am|pm)?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = match[2] !== undefined ? Number(match[2]) : 0;
  const meridiem = match[3] ? match[3].toLowerCase() : null;
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || minutes > 59) return null;
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'am') hours = hours === 12 ? 0 : hours;
    else hours = hours === 12 ? 12 : hours + 12;
  } else if (hours > 23) {
    return null;
  }
  return { hours, minutes };
};

/**
 * Parse "18:00", "6:30 pm" or "6am" into hours/minutes plus a zero-padded text
 * value. Unreadable input falls back to the supplied time, then to 18:00.
 */
export const parseTime = (value, fallback = DEFAULT_TIME) => {
  const parsed = parseTimeParts(value) || parseTimeParts(fallback) || { hours: 18, minutes: 0 };
  return {
    hours: parsed.hours,
    minutes: parsed.minutes,
    text: formatTime(parsed.hours, parsed.minutes)
  };
};

export const normalizeDuration = (value, fallback = DEFAULT_DURATION_MINUTES) => {
  const raw = typeof value === 'string' ? value.trim().replace(',', '.') : value;
  const num = typeof raw === 'number' ? raw : (raw === '' || raw == null ? Number.NaN : Number(raw));
  if (!Number.isFinite(num)) {
    return fallback === DEFAULT_DURATION_MINUTES
      ? DEFAULT_DURATION_MINUTES
      : normalizeDuration(fallback, DEFAULT_DURATION_MINUTES);
  }
  return Math.min(MAX_DURATION_MINUTES, Math.max(MIN_DURATION_MINUTES, Math.round(num)));
};

export const normalizeWeek = (week) => {
  const num = typeof week === 'number' ? week : Number(week);
  if (!Number.isFinite(num)) return 1;
  return Math.min(CALENDAR_WEEKS, Math.max(1, Math.round(num)));
};

export const weeksRemainingFor = (week) => CALENDAR_WEEKS - normalizeWeek(week) + 1;

export const validateWeekdayAssignment = (schedule, assignment) => {
  const entries = getDayEntries(schedule);
  const map = assignment && typeof assignment === 'object' ? assignment : {};
  const unassigned = [];
  const invalid = [];
  const counts = new Map();
  entries.forEach(entry => {
    const id = map[entry.key];
    if (id == null || id === '') {
      unassigned.push(entry.key);
      return;
    }
    if (!WEEKDAY_BY_ID[id]) {
      invalid.push({ dayKey: entry.key, weekday: String(id) });
      return;
    }
    counts.set(id, (counts.get(id) || 0) + 1);
  });
  const duplicates = [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([id]) => id);
  const hasDays = entries.length > 0;
  return {
    valid: hasDays && unassigned.length === 0 && invalid.length === 0 && duplicates.length === 0,
    hasDays,
    unassigned,
    invalid,
    duplicates
  };
};

const startOfWeekMonday = (date) => {
  const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
  const offset = (noon.getDay() + 6) % 7; // Mon = 0 ... Sun = 6
  return new Date(noon.getFullYear(), noon.getMonth(), noon.getDate() - offset, 12, 0, 0, 0);
};

const firstOccurrence = (today, weekday, hours, minutes) => {
  const monday = startOfWeekMonday(today);
  let start = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + weekday.index,
    hours,
    minutes,
    0,
    0
  );
  let rolled = false;
  if (start.getTime() <= today.getTime()) {
    start = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() + 7,
      hours,
      minutes,
      0,
      0
    );
    rolled = true;
  }
  return { start, rolled };
};

const formatDetail = (sets, reps) => {
  if (sets && reps) return ` (${sets}×${reps})`;
  if (sets) return ` (${sets} sets)`;
  if (reps) return ` (${reps} reps)`;
  return '';
};

export const describeSession = (day, week = 1) => {
  const normalizedWeek = normalizeWeek(week);
  const exercises = Array.isArray(day?.exercises) ? day.exercises : [];
  const items = [];
  exercises.forEach(exercise => {
    if (!exercise || typeof exercise !== 'object') return;
    const name = typeof exercise.name === 'string' ? exercise.name.trim() : '';
    if (!name) return;
    const sets = exercise.sets != null && String(exercise.sets).trim() ? String(exercise.sets).trim() : '';
    const reps = exercise.reps != null && String(exercise.reps).trim() ? String(exercise.reps).trim() : '';
    items.push(`${items.length + 1}. ${name}${formatDetail(sets, reps)}`);
  });
  const lines = [`Week ${normalizedWeek} of ${CALENDAR_WEEKS}`];
  if (items.length) lines.push(...items);
  else lines.push('Open NovaFit for the full session.');
  lines.push('Log sets and see form cues in NovaFit AI.');
  return lines.join('\n');
};

/**
 * Turn a week's schedule into dated weekly events. Returns the plan even when it is
 * invalid (empty schedule, duplicate weekday, unassigned day) with `valid: false`
 * and no events, so the caller can explain what is missing.
 */
export const buildCalendarEvents = ({
  schedule = [],
  week = 1,
  assignment,
  time = DEFAULT_TIME,
  durationMinutes = DEFAULT_DURATION_MINUTES,
  today = new Date()
} = {}) => {
  const entries = getDayEntries(schedule);
  const normalizedWeek = normalizeWeek(week);
  const weeksRemaining = CALENDAR_WEEKS - normalizedWeek + 1;
  const parsedTime = parseTime(time);
  const duration = normalizeDuration(durationMinutes);
  const reference = isValidDate(today) ? today : new Date();
  const validation = validateWeekdayAssignment(schedule, assignment);
  const base = {
    week: normalizedWeek,
    weeksRemaining,
    time: parsedTime,
    durationMinutes: duration,
    valid: validation.valid,
    hasDays: validation.hasDays,
    unassigned: validation.unassigned,
    invalid: validation.invalid,
    duplicates: validation.duplicates,
    events: [],
    skipped: [],
    totalOccurrences: 0
  };
  if (!validation.valid) return base;

  const events = [];
  const skipped = [];
  entries.forEach(entry => {
    const weekday = WEEKDAY_BY_ID[assignment[entry.key]];
    const first = firstOccurrence(reference, weekday, parsedTime.hours, parsedTime.minutes);
    const occurrences = weeksRemaining - (first.rolled ? 1 : 0);
    if (occurrences <= 0) {
      skipped.push({
        dayKey: entry.key,
        label: entry.label,
        weekday: weekday.id,
        reason: 'no-weeks-left'
      });
      return;
    }
    const start = first.start;
    const end = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate(),
      start.getHours(),
      start.getMinutes() + duration,
      0,
      0
    );
    events.push({
      dayKey: entry.key,
      label: entry.label,
      weekday: weekday.id,
      weekdayLabel: weekday.label,
      weekdayName: weekday.name,
      start,
      end,
      durationMinutes: duration,
      occurrences,
      rolled: first.rolled,
      rrule: `FREQ=WEEKLY;COUNT=${occurrences}`,
      summary: `NovaFit: ${entry.label}`,
      description: describeSession(entry.day, normalizedWeek)
    });
  });
  events.sort((a, b) => a.start.getTime() - b.start.getTime() || a.dayKey.localeCompare(b.dayKey));
  return {
    ...base,
    events,
    skipped,
    totalOccurrences: events.reduce((sum, event) => sum + event.occurrences, 0)
  };
};

export const formatShortDate = (date) => {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

export const formatIcsLocalDateTime = (date) =>
  `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}T${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;

export const formatIcsUtcDateTime = (date) =>
  `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`;

// RFC 5545 TEXT escaping: backslash first, then newlines, semicolons and commas.
export const escapeIcsText = (value) =>
  String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');

const utf8Octets = (char) => {
  const cp = char.codePointAt(0);
  if (cp <= 0x7f) return 1;
  if (cp <= 0x7ff) return 2;
  if (cp <= 0xffff) return 3;
  return 4;
};

/**
 * Fold a content line at 75 UTF-8 octets per RFC 5545, never splitting a multi-byte
 * character. Continuation lines start with a single space, which counts toward
 * their 75-octet limit.
 */
export const foldIcsLine = (line, limit = LINE_FOLD_OCTETS) => {
  const max = Math.max(4, Math.floor(limit) || LINE_FOLD_OCTETS);
  const chars = Array.from(String(line ?? ''));
  const lines = [];
  let current = '';
  let bytes = 0;
  for (const char of chars) {
    const size = utf8Octets(char);
    if (bytes + size > max && current) {
      lines.push(current);
      current = ' ';
      bytes = 1;
    }
    current += char;
    bytes += size;
  }
  lines.push(current);
  return lines.join('\r\n');
};

const uidPart = (value) =>
  String(value ?? '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'day';

const buildUid = (week, event) =>
  `novafit-w${week}-${uidPart(event.dayKey)}-${event.weekday}@${ICS_UID_DOMAIN}`;

/**
 * Full downloadable calendar: every event in the plan, or an empty `ics` string
 * when the plan is invalid or has no future occurrence left.
 */
export const buildCalendarExport = (options = {}) => {
  const plan = buildCalendarEvents(options);
  const reference = isValidDate(options.today) ? options.today : new Date();
  const fileName = `novafit-week-${plan.week}-training.ics`;
  if (!plan.valid || plan.events.length === 0) {
    return { ...plan, ics: '', fileName };
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${ICS_PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(`NovaFit Training - Week ${plan.week}`)}`
  ];
  const stamp = formatIcsUtcDateTime(reference);
  plan.events.forEach(event => {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${buildUid(plan.week, event)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${formatIcsLocalDateTime(event.start)}`,
      `DTEND:${formatIcsLocalDateTime(event.end)}`,
      `RRULE:${event.rrule}`,
      `SUMMARY:${escapeIcsText(event.summary)}`,
      `DESCRIPTION:${escapeIcsText(event.description)}`,
      'BEGIN:VALARM',
      `TRIGGER:-PT${REMINDER_MINUTES}M`,
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(`Training starts in ${REMINDER_MINUTES} minutes`)}`,
      'END:VALARM',
      'END:VEVENT'
    );
  });
  lines.push('END:VCALENDAR');

  const ics = lines.map(line => foldIcsLine(line)).join('\r\n') + '\r\n';
  return { ...plan, ics, fileName };
};
