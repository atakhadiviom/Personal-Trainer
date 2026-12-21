import React, { useMemo, useState } from 'react';
import Icon from '../Layout/Icon';
import {
  WEEKDAYS,
  CALENDAR_WEEKS,
  DEFAULT_TIME,
  MIN_DURATION_MINUTES,
  MAX_DURATION_MINUTES,
  REMINDER_MINUTES,
  buildCalendarExport,
  defaultWeekdayAssignment,
  formatShortDate,
  getDayEntries,
  normalizeDuration
} from '../../utils/calendarExport';
import { parseSessionMinutes } from '../../utils/sessionBudget';

const CalendarExportCard = ({
  schedule = [],
  week = 1,
  sessionLength,
  today,
  onDownload
}) => {
  const now = useMemo(() => (today instanceof Date ? today : new Date()), [today]);
  const entries = useMemo(() => getDayEntries(schedule), [schedule]);
  const entrySignature = entries.map(entry => `${entry.key}:${entry.label}`).join('|');

  const [assignment, setAssignment] = useState(() => defaultWeekdayAssignment(schedule));
  const [assignedFor, setAssignedFor] = useState(entrySignature);
  if (assignedFor !== entrySignature) {
    setAssignedFor(entrySignature);
    setAssignment(defaultWeekdayAssignment(schedule));
  }

  const defaultDuration = useMemo(
    () => normalizeDuration(parseSessionMinutes(sessionLength)),
    [sessionLength]
  );
  const [duration, setDuration] = useState(() => String(defaultDuration));
  const [durationSyncedTo, setDurationSyncedTo] = useState(defaultDuration);
  if (durationSyncedTo !== defaultDuration) {
    setDurationSyncedTo(defaultDuration);
    setDuration(String(defaultDuration));
  }

  const [time, setTime] = useState(DEFAULT_TIME);
  const durationValue = normalizeDuration(duration, defaultDuration);

  const plan = useMemo(
    () => buildCalendarExport({
      schedule,
      week,
      assignment,
      time,
      durationMinutes: durationValue,
      today: now
    }),
    [schedule, week, assignment, time, durationValue, now]
  );

  const errorText = (() => {
    if (!plan.hasDays) return '';
    const parts = [];
    if (plan.unassigned.length) parts.push('Pick a weekday for every training day.');
    if (plan.invalid.length) parts.push('Choose a valid weekday for each training day.');
    if (plan.duplicates.length) parts.push("Two sessions can't share the same weekday.");
    return parts.join(' ');
  })();

  const canDownload = plan.valid && plan.events.length > 0 && Boolean(plan.ics);

  const handleWeekdayChange = (key, value) => {
    setAssignment(prev => ({ ...prev, [key]: value }));
  };

  const handleDownload = () => {
    if (!plan.ics) return;
    if (onDownload) {
      onDownload(plan.ics, plan.fileName);
      return;
    }
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
    const blob = new Blob([plan.ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = plan.fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const summary = plan.valid && plan.events.length > 0
    ? `${plan.weeksRemaining} ${plan.weeksRemaining === 1 ? 'week' : 'weeks'} left · ${plan.totalOccurrences} ${plan.totalOccurrences === 1 ? 'event' : 'events'} · ${plan.durationMinutes} min each`
    : '';

  return (
    <section className="cal-card" aria-label="Add training to calendar" data-testid="calendar-export-card">
      <div className="cal-header">
        <span className="cal-icon" aria-hidden="true"><Icon name="calendar" /></span>
        <div>
          <h3 className="cal-title">Add Training to Calendar</h3>
          <p className="cal-subtitle">
            Turn this week&apos;s sessions into a weekly repeating calendar file.
          </p>
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="cal-empty" data-testid="cal-empty">
          No training days in this week to add to your calendar yet.
        </p>
      ) : (
        <>
          <div className="cal-rows">
            {entries.map(entry => {
              const value = assignment[entry.key] || '';
              return (
                <div className="cal-row" key={entry.key} data-testid={`cal-row-${entry.key}`}>
                  <span className="cal-row-label">{entry.label}</span>
                  <select
                    className="cal-select"
                    aria-label={`Weekday for ${entry.label}`}
                    data-testid={`cal-weekday-${entry.key}`}
                    value={value}
                    onChange={event => handleWeekdayChange(entry.key, event.target.value)}
                  >
                    <option value="">Pick a day</option>
                    {WEEKDAYS.map(weekday => (
                      <option key={weekday.id} value={weekday.id}>{weekday.label}</option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>

          <div className="cal-controls">
            <label className="cal-field">
              <span>Start time</span>
              <input
                type="time"
                className="cal-input"
                data-testid="cal-time"
                value={time}
                onChange={event => setTime(event.target.value)}
              />
            </label>
            <label className="cal-field">
              <span>Minutes</span>
              <input
                type="number"
                className="cal-input"
                data-testid="cal-duration"
                min={MIN_DURATION_MINUTES}
                max={MAX_DURATION_MINUTES}
                step="5"
                value={duration}
                onChange={event => setDuration(event.target.value)}
              />
            </label>
          </div>

          {errorText && (
            <p className="cal-error" role="alert" data-testid="cal-error">{errorText}</p>
          )}

          {plan.valid && (
            <div className="cal-preview" data-testid="cal-preview">
              {plan.events.map(event => (
                <span
                  key={event.dayKey}
                  className={`cal-chip${event.rolled ? ' next' : ''}`}
                  data-testid={`cal-chip-${event.dayKey}`}
                  title={`${event.occurrences} weekly ${event.occurrences === 1 ? 'session' : 'sessions'} at ${plan.time.text}`}
                >
                  {event.weekdayLabel} {formatShortDate(event.start)} · {event.label}
                </span>
              ))}
              {plan.events.length === 0 && (
                <span className="cal-none" data-testid="cal-none">
                  No future sessions left in week {plan.week} of {CALENDAR_WEEKS}.
                </span>
              )}
            </div>
          )}

          <div className="cal-footer">
            <span className="cal-summary" data-testid="cal-summary">{summary}</span>
            <button
              type="button"
              className="btn-primary cal-download"
              data-testid="cal-download"
              disabled={!canDownload}
              onClick={handleDownload}
            >
              <Icon name="calendar" /> Download .ics
            </button>
          </div>
        </>
      )}

      <p className="cal-note">
        Repeats weekly to the end of your {CALENDAR_WEEKS}-week plan, in your local time, with a {REMINDER_MINUTES}-minute reminder.
      </p>
    </section>
  );
};

export default CalendarExportCard;
