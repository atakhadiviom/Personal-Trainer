import React, { useMemo, useState } from 'react';
import Icon from '../Layout/Icon';
import {
  SEVERITY_LABEL,
  areaIcon,
  areaLabel,
  scanWeek
} from '../../utils/injuryGuard';

const InjuryGuardCard = ({ schedule = [], areas = [], week = 1, onSwap }) => {
  const result = useMemo(() => scanWeek({ schedule, areas }), [schedule, areas]);
  const [busyKey, setBusyKey] = useState(null);
  const [error, setError] = useState('');
  const [syncedWeek, setSyncedWeek] = useState(week);

  // Sync during render so switching week clears stale errors without an extra effect pass.
  if (syncedWeek !== week) {
    setSyncedWeek(week);
    setBusyKey(null);
    setError('');
  }

  const hasAreas = result.areas.length > 0;
  const summary = !hasAreas
    ? ''
    : result.flags.length
      ? `${result.flags.length} ${result.flags.length === 1 ? 'lift' : 'lifts'} to review · ${result.avoidCount} high strain · ${result.cautionCount} form check`
      : `All ${result.totalExercises} ${result.totalExercises === 1 ? 'lift' : 'lifts'} clear`;

  const handleSwap = async (flag) => {
    if (!flag.swap || busyKey) return;
    setError('');
    if (!onSwap) {
      setError('Swapping is not available from this screen right now.');
      return;
    }
    setBusyKey(flag.key);
    try {
      await onSwap({
        dayIndex: flag.dayIndex,
        exerciseIndex: flag.exerciseIndex,
        swap: flag.swap,
        flag
      });
    } catch {
      setError(`Could not swap ${flag.name}. Try again or edit the plan manually.`);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section className="ig-card" aria-label="Injury-safe exercise check" data-testid="injury-guard-card">
      <div className="ig-header">
        <span className="ig-icon" aria-hidden="true"><Icon name="shield" /></span>
        <div className="ig-heading">
          <h3 className="ig-title">Injury-Safe Exercise Check</h3>
          <p className="ig-subtitle">
            Scans week {week}&apos;s lifts against your problem areas and offers a safer swap.
          </p>
        </div>
      </div>

      {!hasAreas ? (
        <p className="ig-empty" data-testid="injury-empty">
          No problem areas selected in your profile. Add any in your health details to turn on this check.
        </p>
      ) : (
        <>
          <div className="ig-areas" aria-label="Problem areas checked">
            {result.areas.map(id => (
              <span className="ig-area-chip" key={id} data-testid={`injury-area-${id}`}>
                <Icon name={areaIcon(id)} /> {areaLabel(id)}
              </span>
            ))}
          </div>

          {result.flags.length === 0 ? (
            <div className="ig-clear" data-testid="injury-clear">
              <span className="ig-clear-icon" aria-hidden="true"><Icon name="checkCircle" /></span>
              <div>
                <p className="ig-clear-title">No lifts clash with your flagged areas this week.</p>
                <p className="ig-clear-body">
                  {result.totalExercises} {result.totalExercises === 1 ? 'exercise' : 'exercises'} checked for {result.areaLabels.join(', ').toLowerCase()}.
                </p>
              </div>
            </div>
          ) : (
            <>
              <p className="ig-summary" data-testid="injury-summary">{summary}</p>

              {error && (
                <p className="ig-error" role="alert" data-testid="injury-error">{error}</p>
              )}

              <ul className="ig-list">
                {result.flags.map(flag => {
                  const busy = busyKey === flag.key;
                  const primaryArea = flag.matches[0];
                  return (
                    <li
                      key={flag.key}
                      className={`ig-flag ${flag.severity}`}
                      data-testid={`injury-flag-${flag.dayIndex}-${flag.exerciseIndex}`}
                    >
                      <div className="ig-flag-top">
                        <span className={`ig-badge ${flag.severity}`}>{SEVERITY_LABEL[flag.severity]}</span>
                        <span className="ig-day">{flag.dayLabel}</span>
                      </div>
                      <h4 className="ig-ex-name">{flag.name}</h4>
                      <p className="ig-reason">
                        <span className="ig-area-tag"><Icon name={areaIcon(primaryArea.areaId)} /> {primaryArea.areaLabel}</span>
                        {flag.matches.map(match => match.reason).filter((text, index, all) => all.indexOf(text) === index).join(' ')}
                      </p>
                      <p className="ig-cue">
                        <span className="ig-cue-icon" aria-hidden="true"><Icon name="lightbulb" /></span>
                        {flag.matches.map(match => match.cue).filter((text, index, all) => all.indexOf(text) === index).join(' ')}
                      </p>
                      <div className="ig-swap-row">
                        {flag.swap ? (
                          <>
                            <span className="ig-swap-target">
                              Swap to <strong>{flag.swap.name}</strong>
                              <span className="ig-swap-meta"> ({flag.swap.equipmentLabel})</span>
                            </span>
                            <button
                              type="button"
                              className="btn-primary ig-swap-btn"
                              data-testid={`injury-swap-${flag.dayIndex}-${flag.exerciseIndex}`}
                              aria-label={`Swap ${flag.name} for ${flag.swap.name}`}
                              disabled={busy}
                              onClick={() => handleSwap(flag)}
                            >
                              {busy ? <><Icon name="loader" className="spin" /> Swapping…</> : <><Icon name="swap" /> Swap</>}
                            </button>
                          </>
                        ) : (
                          <span className="ig-no-swap">No direct swap for this lift. Apply the cue above or pick a pain-free alternative.</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}

      <p className="ig-note">
        Coaching guidance, not medical advice. Stop any movement that hurts and check with a physio or doctor.
      </p>
    </section>
  );
};

export default InjuryGuardCard;
