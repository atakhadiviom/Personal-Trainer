import React, { useMemo } from 'react';
import Icon from '../Layout/Icon';
import { getStrengthStandards, LEVELS } from '../../utils/strengthStandards';
import { formatKg } from '../../utils/progressiveOverload';
import { getBodySummary, loadBodyLog } from '../../utils/bodyProgress';

const StrengthStandardsCard = ({
  setLog = {},
  bodyWeightKg,
  gender = 'other',
  bodyLog
}) => {
  const weight = useMemo(() => {
    const log = bodyLog === undefined ? loadBodyLog() : bodyLog;
    const latest = getBodySummary(log).weight.latest;
    if (Number.isFinite(Number(latest)) && Number(latest) > 0) return Number(latest);
    const fallback = Number(bodyWeightKg);
    return Number.isFinite(fallback) ? fallback : null;
  }, [bodyLog, bodyWeightKg]);

  const standards = useMemo(
    () => getStrengthStandards(setLog, { bodyWeightKg: weight, gender }),
    [setLog, weight, gender]
  );

  return (
    <section className="ss-card" aria-label="Strength standards" data-testid="strength-standards-card">
      <div className="ss-header">
        <div className="ss-title-wrap">
          <span className="ss-icon" aria-hidden="true"><Icon name="trending" /></span>
          <div>
            <h3 className="ss-title">Strength Standards</h3>
            <p className="ss-subtitle">
              Best estimated 1RM against bodyweight for the four big barbell lifts.
            </p>
          </div>
        </div>
        <div className="ss-total-block">
          <span className="ss-total" data-testid="ss-tracked">{standards.tracked}/{standards.total}</span>
          <span className="ss-total-label">lifts ranked</span>
          <span className="ss-bodyweight" data-testid="ss-bodyweight">
            {standards.bodyWeightKg ? `${standards.bodyWeightKg} kg bodyweight` : 'Bodyweight missing'}
          </span>
        </div>
      </div>

      <div className="ss-list">
        {standards.lifts.map(lift => (
          <div
            className={`ss-row ${lift.status} level-${lift.level.id}`}
            key={lift.id}
            data-testid={`ss-row-${lift.id}`}
            data-status={lift.status}
          >
            <div className="ss-row-top">
              <span className="ss-lift">{lift.label}</span>
              {lift.e1rm !== null ? (
                <span className="ss-numbers">
                  <strong>{formatKg(lift.e1rm)}</strong>
                  <span className="ss-ratio" data-testid={`ss-ratio-${lift.id}`}>
                    {lift.ratio !== null ? `${lift.ratio}× BW` : 'e1RM'}
                  </span>
                </span>
              ) : (
                <span className="ss-empty">Not logged</span>
              )}
            </div>

            <div
              className="ss-ladder"
              role="img"
              aria-label={`${lift.label}: ${lift.e1rm === null
                ? 'not logged'
                : `${lift.level.label}${lift.ratio !== null ? `, ${lift.ratio} times bodyweight` : ''}`}`}
            >
              {LEVELS.map((level, index) => (
                <span
                  key={level.id}
                  className={`ss-dot${index <= lift.levelIndex && lift.e1rm !== null ? ' filled' : ''}`}
                  aria-hidden="true"
                />
              ))}
            </div>

            <div className="ss-row-foot">
              {lift.e1rm !== null && lift.ratio !== null ? (
                <>
                  <span className="ss-level" data-testid={`ss-level-${lift.id}`}>{lift.level.label}</span>
                  <span className="ss-next" data-testid={`ss-next-${lift.id}`}>
                    {lift.nextLevel && lift.kgToNext !== null
                      ? `+${formatKg(lift.kgToNext)} → ${lift.nextLevel.label}`
                      : 'Top level'}
                  </span>
                </>
              ) : lift.e1rm !== null ? (
                <span className="ss-next">Add bodyweight to rank this lift</span>
              ) : (
                <span className="ss-next">Log a straight-bar set to rank it</span>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className={`ss-focus ${standards.focus.type}`} data-testid="ss-focus" data-status={standards.focus.type}>
        <span className="ss-focus-icon" aria-hidden="true"><Icon name="lightbulb" /></span>
        <span>{standards.focus.text}</span>
      </div>

      <p className="ss-note">
        e1RM uses the Epley formula. Level ratios are coaching guides from common strength tables, not lab standards.
      </p>
    </section>
  );
};

export default StrengthStandardsCard;
