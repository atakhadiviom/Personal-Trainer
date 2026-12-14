import React, { useEffect, useState } from 'react';
import Icon from '../Layout/Icon';
import {
  getReadiness,
  loadReadinessHistory,
  onReadinessChange,
  saveReadinessScore,
  summarizeReadinessHistory
} from '../../utils/readiness';
import { toDateKey } from '../../utils/streaks';

const TREND_LABEL = {
  up: 'Trending up',
  down: 'Trending down',
  flat: 'Holding steady',
  none: 'No trend yet'
};

const CONFIDENCE_LABEL = {
  high: 'Three signals',
  partial: 'Two of three signals',
  low: 'One signal only',
  none: 'No signals yet'
};

const Gauge = ({ score, band }) => {
  const markerLeft = Number.isFinite(score) ? Math.min(100, Math.max(0, score)) : null;
  return (
    <div
      className="rd-gauge"
      role="img"
      aria-label={Number.isFinite(score) ? `Readiness ${score} of 100, ${band.label}` : 'Readiness score unavailable'}
    >
      <div className="rd-gauge-track" aria-hidden="true">
        <span className="rd-zone recover" style={{ width: '50%' }} />
        <span className="rd-zone caution" style={{ width: '15%' }} />
        <span className="rd-zone ready" style={{ width: '15%' }} />
        <span className="rd-zone primed" style={{ width: '20%' }} />
      </div>
      {markerLeft !== null && (
        <span
          className="rd-gauge-marker"
          style={{ left: `${markerLeft}%`, background: band.color }}
          aria-hidden="true"
        />
      )}
      <div className="rd-gauge-scale" aria-hidden="true">
        {[0, 50, 65, 80, 100].map(tick => (
          <span key={tick} style={{ left: `${tick}%` }}>{tick}</span>
        ))}
      </div>
    </div>
  );
};

const ReadinessCard = ({
  sleepHours = null,
  restingHr = null,
  restingHrBaseline = null,
  hrvMs = null,
  hrvBaseline = null,
  loadRatio = null,
  consecutiveDays = 0,
  today = new Date()
}) => {
  const readiness = getReadiness({
    sleepHours,
    restingHr,
    restingHrBaseline,
    hrvMs,
    hrvBaseline,
    trainingLoad: Number.isFinite(loadRatio) ? { ratio: loadRatio, consecutiveDays } : null,
    today
  });

  const { score } = readiness;
  const bandId = readiness.band.id;
  const presentKey = readiness.presentIds.join('+');

  const [history, setHistory] = useState(() => loadReadinessHistory());

  const todayKey = toDateKey(today);

  // Saving writes to the device; the subscription below is what re-reads it, so the
  // effect itself only talks to the outside world.
  useEffect(() => onReadinessChange(() => setHistory(loadReadinessHistory())), []);

  // File the score against the day the card is showing, not the wall clock, so an app
  // left open across midnight does not overwrite yesterday. Keying the dependency on
  // the date string keeps a fresh Date object from re-running the effect forever.
  useEffect(() => {
    if (!Number.isFinite(score)) return;
    saveReadinessScore(score, bandId, presentKey ? presentKey.split('+') : [], {
      today: new Date(`${todayKey}T12:00:00`)
    });
  }, [score, bandId, presentKey, todayKey]);

  // Recompute the strip from the latest saved score so today's dot is never stale.
  const trend = summarizeReadinessHistory(history, { today });
  const shown = trend.days.slice(-7);

  return (
    <section className="rd-card" data-testid="readiness-card" aria-label="Daily readiness">
      <div className="rd-header">
        <div className="rd-title-wrap">
          <span className="rd-icon" aria-hidden="true"><Icon name="heart" /></span>
          <div>
            <h3 className="rd-title">Daily Readiness</h3>
            <p className="rd-subtitle">Sleep, heart rate and training load, graded into one decision for today.</p>
          </div>
        </div>
        <div className="rd-score-block">
          <div className="rd-score-line">
            <span className="rd-score" data-testid="rd-score">{Number.isFinite(score) ? score : '—'}</span>
            <span className="rd-score-max">/100</span>
          </div>
          <span className="rd-band" style={{ color: readiness.band.color }} data-testid="rd-band">
            {readiness.band.label}
          </span>
          {Number.isFinite(score) && (
            <span className="rd-confidence" data-testid="rd-confidence">
              {CONFIDENCE_LABEL[readiness.confidence]}
            </span>
          )}
        </div>
      </div>

      <Gauge score={score} band={readiness.band} />

      <p className="rd-blurb" data-testid="rd-blurb">
        {Number.isFinite(score)
          ? readiness.band.blurb
          : 'Two of the three signals below are needed before this number means anything.'}
      </p>

      <div className="rd-components">
        {readiness.components.map(component => (
          <div
            key={component.id}
            className={`rd-row ${component.state}`}
            data-testid={`rd-component-${component.id}`}
          >
            <span className="rd-row-icon" aria-hidden="true"><Icon name={component.icon} /></span>
            <div className="rd-row-main">
              <div className="rd-row-top">
                <strong>{component.label}</strong>
                <span className="rd-row-value" data-testid={`rd-value-${component.id}`}>{component.valueLabel}</span>
              </div>
              <div className="rd-row-bar" aria-hidden="true">
                <span
                  className="rd-row-fill"
                  style={{ width: `${component.state === 'missing' ? 0 : Math.round((component.points / component.max) * 100)}%` }}
                />
              </div>
              <p className="rd-row-note">{component.note}</p>
            </div>
            <span className="rd-row-points" data-testid={`rd-points-${component.id}`}>
              {component.state === 'missing' ? '—' : `${component.points}/${component.max}`}
            </span>
          </div>
        ))}
      </div>

      <div className={`rd-action ${readiness.action.type}`} data-testid="rd-action" data-type={readiness.action.type}>
        <span className="rd-action-icon" aria-hidden="true"><Icon name="lightbulb" /></span>
        <div>
          <strong>{readiness.action.title}</strong>
          <p>{readiness.action.text}</p>
        </div>
      </div>

      {readiness.drag && (
        <p className="rd-drag" data-testid="rd-drag">{readiness.drag.text}</p>
      )}

      <div className="rd-footer">
        <div className="rd-strip" data-testid="rd-strip" aria-label="Last seven days of readiness">
          {shown.map(day => (
            <div
              key={day.date}
              className={`rd-day ${day.score === null ? 'empty' : ''}`}
              data-testid={`rd-dot-${day.date}`}
              title={day.score === null ? `${day.date}: no score` : `${day.date}: ${day.score}`}
            >
              <span className="rd-bar">
                <span
                  className="rd-bar-fill"
                  style={{ height: `${day.score === null ? 0 : Math.max(6, day.score)}%` }}
                />
              </span>
              <span className="rd-day-label" aria-hidden="true">{day.label}</span>
            </div>
          ))}
        </div>
        <div className="rd-trend" data-testid="rd-trend" data-trend={trend.trend}>
          <strong>{TREND_LABEL[trend.trend]}</strong>
          <span>
            {trend.average === null
              ? 'No scores saved yet'
              : `${trend.average} average · ${trend.daysLogged} of 7 days logged`}
          </span>
        </div>
      </div>

      <p className="rd-note">
        Scores are saved on this device, one per day. HRV is used only when a wearable shares it;
        otherwise resting heart rate against your own baseline stands in. This is a training nudge, not a medical reading.
      </p>
    </section>
  );
};

export default ReadinessCard;
