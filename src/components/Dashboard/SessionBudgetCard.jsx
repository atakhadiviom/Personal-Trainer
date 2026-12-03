import React, { useMemo, useState } from 'react';
import Icon from '../Layout/Icon';
import { getWeekBudget, parseSessionMinutes } from '../../utils/sessionBudget';

const STATUS_LABEL = {
  fits: 'Fits',
  tight: 'Tight',
  over: 'Over'
};

const SessionBudgetCard = ({ schedule = [], sessionLength, initialOpen = false }) => {
  const days = useMemo(
    () => (Array.isArray(schedule) ? schedule : []),
    [schedule]
  );
  const week = useMemo(
    () => getWeekBudget(days, { sessionLength }),
    [days, sessionLength]
  );
  const budgetMinutes = parseSessionMinutes(sessionLength);
  const [openDay, setOpenDay] = useState(initialOpen ? week.days[0]?.dayId ?? null : null);

  const peak = Math.max(budgetMinutes, ...week.days.map(day => day.estimatedMinutes));
  const scaleMax = Math.max(peak, 10);

  return (
    <section className="sb-card" aria-label="Session time budget" data-testid="session-budget-card">
      <div className="sb-header">
        <div className="sb-title-wrap">
          <span className="sb-icon" aria-hidden="true"><Icon name="timer" /></span>
          <div>
            <h3 className="sb-title">Session Time Budget</h3>
            <p className="sb-subtitle">
              Clock time per session — work, planned rest and station changes.
            </p>
          </div>
        </div>
        <div className="sb-total-block">
          <span className="sb-total" data-testid="sb-budget">{budgetMinutes}</span>
          <span className="sb-total-label">min per session</span>
          <span className="sb-average" data-testid="sb-average">
            avg ~{week.averageMinutes} min planned
          </span>
        </div>
      </div>

      <div className="sb-coverage" data-testid="sb-coverage">
        <span>{week.days.length === 0
          ? 'No training days to time'
          : `${week.fits} of ${week.days.length} ${week.days.length === 1 ? 'session fits' : 'sessions fit'}`}</span>
        {week.tight > 0 && <span className="sb-chip tight" data-testid="sb-tight-count">{week.tight} tight</span>}
        {week.over > 0 && <span className="sb-chip over" data-testid="sb-over-count">{week.over} over</span>}
      </div>

      <div className="sb-days">
        {week.days.map(day => {
          const isOpen = openDay === day.dayId;
          const width = Math.min(100, (day.estimatedMinutes / scaleMax) * 100);
          const budgetMark = Math.min(100, (budgetMinutes / scaleMax) * 100);
          return (
            <div className={`sb-day ${day.status}`} key={day.dayId} data-testid={`sb-day-${day.dayId}`} data-status={day.status}>
              <button
                type="button"
                className="sb-day-button"
                aria-expanded={isOpen}
                onClick={() => setOpenDay(isOpen ? null : day.dayId)}
              >
                <span className="sb-day-head">
                  <span className="sb-day-label">{day.label}</span>
                  <span className="sb-day-minutes" data-testid={`sb-minutes-${day.dayId}`}>
                    ~{day.estimatedMinutes} min
                  </span>
                  <span className={`sb-badge ${day.status}`} data-testid={`sb-badge-${day.dayId}`}>
                    {day.status === 'over' ? `+${day.overByMinutes} min` : STATUS_LABEL[day.status]}
                  </span>
                </span>
                <span
                  className="sb-track"
                  role="meter"
                  aria-label={`${day.label} planned clock time`}
                  aria-valuemin={0}
                  aria-valuemax={scaleMax}
                  aria-valuenow={day.estimatedMinutes}
                  aria-valuetext={`${day.estimatedMinutes} minutes against a ${budgetMinutes} minute limit`}
                >
                  <span className="sb-budget-mark" style={{ left: `${budgetMark}%` }} />
                  <span className="sb-fill" style={{ width: `${width}%` }} />
                </span>
              </button>

              {isOpen && (
                <div className="sb-detail" data-testid={`sb-detail-${day.dayId}`}>
                  <p className="sb-detail-note" data-testid={`sb-focus-${day.dayId}`} data-status={day.focus.type}>
                    <Icon name="lightbulb" /> {day.focus.text}
                  </p>
                  <ul className="sb-breakdown">
                    <li><span>Main lifts</span><strong>{day.workMinutes} + {day.restMinutes} min rest</strong></li>
                    <li><span>Warm-up</span><strong>{day.warmupMinutes} min</strong></li>
                    <li><span>Cool-down</span><strong>{day.cooldownMinutes} min</strong></li>
                    <li><span>Station changes</span><strong>{day.transitionMinutes} min</strong></li>
                  </ul>
                  <div className="sb-lifts">
                    {day.exercises.map(lift => (
                      <div className="sb-lift" key={`${day.dayId}-${lift.index}`} data-testid={`sb-lift-${day.dayId}-${lift.index}`}>
                        <span className="sb-lift-name">{lift.name}</span>
                        <span className="sb-lift-meta">{lift.sets}×{lift.reps} · rest {lift.restSeconds}s</span>
                        <span className="sb-lift-mins">~{lift.minutes} min</span>
                      </div>
                    ))}
                  </div>
                  {day.unknownDurations > 0 && (
                    <p className="sb-unknown" data-testid={`sb-unknown-${day.dayId}`}>
                      {day.unknownDurations} warm-up or cool-down {day.unknownDurations === 1 ? 'block has' : 'blocks have'} no readable time and {day.unknownDurations === 1 ? 'is' : 'are'} not counted.
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className={`sb-focus ${week.focus.type}`} data-testid="sb-focus" data-status={week.focus.type}>
        <span className="sb-focus-icon" aria-hidden="true"><Icon name="lightbulb" /></span>
        <span>{week.focus.text}</span>
      </div>
    </section>
  );
};

export default SessionBudgetCard;
