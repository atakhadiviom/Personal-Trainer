import React, { useMemo, useState } from 'react';
import Icon from '../Layout/Icon';
import {
  QUICK_DRINKS,
  addDrink,
  buildHydrationWeek,
  clearDay,
  entriesForDate,
  formatAgo,
  formatLitres,
  hydrationTargetMl,
  lastDrinkAt,
  loadHydrationLog,
  localDateKey,
  nowMs,
  saveHydrationLog,
  totalMlForDate,
  undoLastDrink
} from '../../utils/hydration';

const HydrationCard = ({ weightKg = 75, activeCalories = 0, today, now }) => {
  const dateObj = useMemo(() => (today instanceof Date ? today : new Date()), [today]);
  const todayKey = localDateKey(dateObj);
  const targetMl = useMemo(
    () => hydrationTargetMl({ weightKg, activeCalories }),
    [weightKg, activeCalories]
  );
  const [log, setLog] = useState(loadHydrationLog);

  const commit = (next) => {
    saveHydrationLog(next);
    setLog(next);
  };

  const handleAdd = (ml) => {
    commit(addDrink(log, todayKey, ml, { at: now ?? nowMs() }));
  };

  const entries = entriesForDate(log, todayKey);
  const totalMl = totalMlForDate(log, todayKey);
  const remainingMl = Math.max(0, targetMl - totalMl);
  const pct = Math.min(100, Math.round((totalMl / targetMl) * 100));
  const goalHit = totalMl >= targetMl;
  const overMl = Math.max(0, totalMl - targetMl);

  const statusText = goalHit
    ? (overMl > 0
      ? `Goal hit — ${formatLitres(overMl)} extra today`
      : `Goal hit — ${formatLitres(totalMl)} today`)
    : totalMl === 0
      ? `Nothing logged yet — ${formatLitres(targetMl)} target today`
      : `${pct}% of target — ${formatLitres(remainingMl)} to go`;

  const lastAt = lastDrinkAt(log, todayKey);
  const refNow = now ?? nowMs();
  const lastText = lastAt !== null
    ? `Last drink ${formatAgo(refNow - lastAt)}`
    : totalMl > 0
      ? `${entries.length} ${entries.length === 1 ? 'drink' : 'drinks'} logged`
      : '';

  const week = useMemo(
    () => buildHydrationWeek(log, { targetMl, today: dateObj }),
    [log, targetMl, dateObj]
  );

  return (
    <div className="hyd-card" data-testid="hydration-card">
      <div className="hyd-head">
        <span className="hyd-title"><Icon name="droplet" /> Hydration</span>
        <span className="hyd-total" data-testid="hyd-total">
          {formatLitres(totalMl)} <span className="hyd-total-of">of {formatLitres(targetMl)}</span>
        </span>
      </div>

      <div
        className="hyd-meter"
        role="meter"
        aria-label="Water logged today"
        aria-valuemin={0}
        aria-valuemax={targetMl}
        aria-valuenow={Math.min(totalMl, targetMl)}
        data-testid="hyd-meter"
      >
        <span
          className={`hyd-fill${goalHit ? ' hit' : ''}`}
          style={{ width: `${pct}%` }}
          data-testid="hyd-fill"
        />
      </div>

      <div className="hyd-status-row">
        <span className={`hyd-status${goalHit ? ' hit' : ''}`} data-testid="hyd-status">{statusText}</span>
        {Number(activeCalories) > 500 && <span className="hyd-bonus" data-testid="hyd-bonus">+0.5 L for activity</span>}
      </div>

      <div className="hyd-actions" role="group" aria-label="Log water">
        {QUICK_DRINKS.map(drink => (
          <button
            key={drink.ml}
            type="button"
            className="hyd-chip"
            data-testid={`hyd-add-${drink.ml}`}
            onClick={() => handleAdd(drink.ml)}
          >
            <span className="hyd-chip-label">{drink.label}</span>
            <small className="hyd-chip-caption">{drink.caption}</small>
          </button>
        ))}
      </div>

      <div className="hyd-footer">
        <div className="hyd-links">
          <button
            type="button"
            className="hyd-link"
            data-testid="hyd-undo"
            disabled={!entries.length}
            onClick={() => commit(undoLastDrink(log, todayKey))}
          >
            Undo
          </button>
          <button
            type="button"
            className="hyd-link"
            data-testid="hyd-reset"
            disabled={!entries.length}
            onClick={() => commit(clearDay(log, todayKey))}
          >
            Reset
          </button>
        </div>
        <span className="hyd-last" data-testid="hyd-last">{lastText}</span>
      </div>

      <div className="hyd-week" data-testid="hyd-week">
        <div className="hyd-week-bars">
          {week.days.map(day => (
            <div
              key={day.date}
              className={`hyd-day${day.hit ? ' hit' : ''}${day.date === todayKey ? ' today' : ''}`}
              title={`${day.shortLabel}: ${formatLitres(day.ml)} logged`}
              data-testid={`hyd-day-${day.date}`}
            >
              <span className="hyd-day-val">{day.ml > 0 ? formatLitres(day.ml) : '—'}</span>
              <span className="hyd-day-track">
                <span className="hyd-day-fill" style={{ height: `${Math.min(100, Math.round(day.ratio * 100))}%` }} />
              </span>
              <span className="hyd-day-label">{day.label}</span>
            </div>
          ))}
        </div>
        <p className="hyd-week-summary" data-testid="hyd-week-summary">
          {week.loggedCount
            ? `${week.daysAtGoal}/7 days at goal · avg ${formatLitres(week.averageMl)} on days logged`
            : 'Nothing logged in the last 7 days'}
        </p>
      </div>

      <p className="hyd-note">
        On-device log. Target is 32 ml per kg bodyweight rounded to the quarter litre, plus 0.5 L on high-activity days.
      </p>
    </div>
  );
};

export default HydrationCard;
