import React, { useEffect, useMemo, useState } from 'react';
import Icon from '../Layout/Icon';
import { buildNutritionReview } from '../../utils/nutritionReview';

const TARGET_LINE_PCT = 66.67; // target sits at 2/3 of a chart scaled to 1.5x target

const NutritionReviewCard = ({ days = [], targets, today = new Date() }) => {
  const [open, setOpen] = useState(false);
  const review = useMemo(
    () => buildNutritionReview({ days, targets, today }),
    [days, targets, today]
  );

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const summary = review.daysLogged === 0
    ? 'No days logged yet'
    : `${review.daysLogged}/7 logged${review.daysOnTarget !== null ? ` · ${review.daysOnTarget} on target` : ''}`;

  const loggedCalories = review.days.filter(day => day.logged).map(day => day.cals);
  const scaleMax = review.targetCalories
    ? review.targetCalories * 1.5
    : Math.max(1, ...loggedCalories) * 1.1;

  const barHeight = (day) => {
    if (!day.logged) return 0;
    return Math.min(100, Math.max(4, Math.round((day.cals / scaleMax) * 100)));
  };

  return (
    <section className="nr-row" data-testid="nutrition-review-card" aria-label="Weekly nutrition review">
      <button
        type="button"
        className="nr-open"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        data-testid="nr-open"
      >
        <span className="nr-row-label">
          <Icon name="utensils" /> Weekly review
        </span>
        <span className="nr-row-right">
          <span className="nr-row-summary" data-testid="nr-summary">{summary}</span>
          <span className="nr-row-cta" aria-hidden="true">View</span>
        </span>
      </button>

      {open && (
        <div
          className="nr-backdrop"
          role="presentation"
          onClick={() => setOpen(false)}
          data-testid="nr-backdrop"
        >
          <div
            className="nr-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Weekly nutrition review"
            onClick={(e) => e.stopPropagation()}
            data-testid="nr-dialog"
          >
            <div className="nr-head">
              <div className="nr-title-wrap">
                <span className="nr-icon" aria-hidden="true"><Icon name="utensils" /></span>
                <div>
                  <h3 className="nr-title">Weekly Nutrition Review</h3>
                  <p className="nr-subtitle">Last 7 days against your current targets.</p>
                </div>
              </div>
              <button
                type="button"
                className="nr-close"
                onClick={() => setOpen(false)}
                aria-label="Close weekly review"
                data-testid="nr-close"
              >
                ×
              </button>
            </div>

            <div
              className="nr-chart"
              data-testid="nr-chart"
              aria-label="Daily calories and protein for the last seven days"
            >
              {review.days.map(day => {
                const status = day.logged ? day.calorieStatus : 'none';
                const proteinState = !day.logged
                  ? 'none'
                  : day.proteinHit === true
                    ? 'hit'
                    : day.proteinHit === false
                      ? 'miss'
                      : 'neutral';
                const detail = day.logged
                  ? `${day.date}: ${day.cals} kcal, ${day.protein} g protein, ${day.meals} meal${day.meals === 1 ? '' : 's'}`
                  : `${day.date}: no log`;
                return (
                  <div
                    key={day.date}
                    className={`nr-day ${status}`}
                    data-testid={`nr-day-${day.date}`}
                    data-status={status}
                    title={detail}
                  >
                    <span className="nr-kcal">{day.logged ? day.cals.toLocaleString('en-US') : '—'}</span>
                    <span className="nr-track" aria-hidden="true">
                      {review.targetCalories && day.logged && (
                        <span className="nr-target-line" style={{ bottom: `${TARGET_LINE_PCT}%` }} />
                      )}
                      <span className="nr-fill" style={{ height: `${barHeight(day)}%` }} />
                    </span>
                    <span className={`nr-pro ${proteinState}`} data-testid={`nr-pro-${day.date}`}>
                      {day.logged ? `P ${day.protein}` : 'P —'}
                    </span>
                    <span className="nr-day-label" aria-hidden="true">{day.label}</span>
                  </div>
                );
              })}
            </div>
            <p className="nr-legend">
              Bars are calories; the line marks your target. P = protein grams.
            </p>

            <div className="nr-stats">
              <div className="nr-stat" data-testid="nr-stat-logged">
                <strong>{review.daysLogged}/7</strong>
                <span>days logged</span>
              </div>
              <div className="nr-stat" data-testid="nr-stat-cals">
                <strong>{review.avgCalories !== null ? review.avgCalories.toLocaleString('en-US') : '—'}</strong>
                <span>{review.targetCalories ? `avg kcal vs ${review.targetCalories.toLocaleString('en-US')} target` : 'avg kcal'}</span>
              </div>
              <div className="nr-stat" data-testid="nr-stat-protein">
                <strong>{review.avgProtein !== null ? `${review.avgProtein} g` : '—'}</strong>
                <span>
                  {review.proteinHitDays !== null && review.daysLogged > 0
                    ? `avg protein · hit ${review.proteinHitDays}/${review.daysLogged}`
                    : 'avg protein'}
                </span>
              </div>
              <div className="nr-stat" data-testid="nr-stat-ontarget">
                <strong>{review.daysOnTarget !== null && review.daysLogged > 0 ? `${review.daysOnTarget}/${review.daysLogged}` : '—'}</strong>
                <span>days on calorie target</span>
              </div>
            </div>

            <div className={`nr-focus ${review.focus.tone}`} data-testid="nr-focus" data-focus={review.focus.id}>
              <span className="nr-focus-icon" aria-hidden="true"><Icon name="lightbulb" /></span>
              <div>
                <strong>{review.focus.title}</strong>
                <p>{review.focus.text}</p>
              </div>
            </div>

            <p className="nr-note">
              Averages use logged days only; days without a log stay empty, not zero. A day counts as on target
              within 10% of your calorie target, and protein counts as hit at 90% of target. Targets are the ones
              in force today.
            </p>
          </div>
        </div>
      )}
    </section>
  );
};

export default NutritionReviewCard;
