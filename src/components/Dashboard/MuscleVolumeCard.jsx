import React, { useMemo } from 'react';
import Icon from '../Layout/Icon';
import { getWeeklyMuscleVolume } from '../../utils/muscleVolume';

const MIN_SCALE = 24;

const MuscleVolumeCard = ({ setLog = {}, today }) => {
  const now = useMemo(() => today || new Date(), [today]);
  const volume = useMemo(() => getWeeklyMuscleVolume(setLog, { today: now }), [setLog, now]);

  const peak = Math.max(MIN_SCALE, ...volume.groups.map(group => group.sets));
  const scaleMax = Math.ceil(peak / 4) * 4;
  const { coverage } = volume;

  return (
    <section className="mv-card" aria-label="Weekly muscle volume" data-testid="muscle-volume-card">
      <div className="mv-header">
        <div className="mv-title-wrap">
          <span className="mv-icon" aria-hidden="true"><Icon name="dumbbell" /></span>
          <div>
            <h3 className="mv-title">Weekly Muscle Volume</h3>
            <p className="mv-subtitle">
              Hard sets per muscle. One set counts once, for its primary muscle.
            </p>
          </div>
        </div>
        <div className="mv-total-block">
          <span className="mv-total" data-testid="mv-total">{volume.totalSets}</span>
          <span className="mv-total-label">sets this week</span>
          <span className="mv-week" data-testid="mv-week">{volume.weekLabel}</span>
        </div>
      </div>

      <div className="mv-coverage" data-testid="mv-coverage">
        <span>{coverage.trainedGroups === 0
          ? 'No sets logged yet'
          : `${coverage.onTarget} of ${coverage.trainedGroups} trained muscles in range`}</span>
        {coverage.lowGroups > 0 && (
          <span className="mv-chip low" data-testid="mv-low-count">{coverage.lowGroups} under</span>
        )}
        {coverage.highGroups > 0 && (
          <span className="mv-chip high" data-testid="mv-high-count">{coverage.highGroups} over</span>
        )}
      </div>

      <div className="mv-grid">
        {volume.groups.map(group => {
          const fill = Math.min(100, (group.sets / scaleMax) * 100);
          return (
            <div
              className={`mv-row ${group.status}`}
              key={group.id}
              data-testid={`mv-row-${group.id}`}
              data-status={group.status}
            >
              <div className="mv-row-head">
                <span className="mv-muscle">{group.label}</span>
                <span className="mv-count" data-testid={`mv-count-${group.id}`}>{group.sets}</span>
              </div>
              <div
                className="mv-track"
                role="meter"
                aria-label={`${group.label} weekly hard sets`}
                aria-valuemin={0}
                aria-valuemax={scaleMax}
                aria-valuenow={group.sets}
                aria-valuetext={`${group.sets} sets, target ${group.min} to ${group.max}`}
              >
                <span
                  className="mv-band"
                  style={{
                    left: `${(group.min / scaleMax) * 100}%`,
                    width: `${((group.max - group.min) / scaleMax) * 100}%`
                  }}
                />
                <span className="mv-fill" style={{ width: `${fill}%` }} />
              </div>
              <span className="mv-target" data-testid={`mv-target-${group.id}`}>{group.min}–{group.max}</span>
            </div>
          );
        })}
      </div>

      <div className={`mv-focus ${volume.focus.type}`} data-testid="mv-focus" data-status={volume.focus.type}>
        <span className="mv-focus-icon" aria-hidden="true"><Icon name="lightbulb" /></span>
        <span>{volume.focus.text}</span>
      </div>

      {volume.unmappedLifts.length > 0 && (
        <p className="mv-unmapped" data-testid="mv-unmapped">
          Not counted: {volume.unmappedLifts.slice(0, 2)
            .map(lift => `${lift.exercise} (${lift.sets})`)
            .join(', ')}
          {volume.unmappedLifts.length > 2 ? ` +${volume.unmappedLifts.length - 2} more` : ''}
        </p>
      )}
    </section>
  );
};

export default MuscleVolumeCard;
