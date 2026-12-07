import React, { useMemo, useState } from 'react';
import Icon from '../Layout/Icon';
import { getMilestones, MILESTONE_TYPES } from '../../utils/milestones';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'e1rm', label: 'Strength' },
  { id: 'weight', label: 'Heaviest' },
  { id: 'volume', label: 'Volume' }
];

const INITIAL_ROWS = 6;

const MilestoneLogCard = ({ setLog = {}, today }) => {
  const now = useMemo(() => today || new Date(), [today]);
  const milestones = useMemo(() => getMilestones(setLog, { today: now }), [setLog, now]);
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState(false);

  const filtered = filter === 'all'
    ? milestones.milestones
    : milestones.milestones.filter(event => event.type === filter);
  const visible = expanded ? filtered : filtered.slice(0, INITIAL_ROWS);
  const hiddenInList = filtered.length - visible.length;

  const { counts } = milestones;

  return (
    <section className="ml-card" aria-label="Milestone log" data-testid="milestone-log-card">
      <div className="ml-header">
        <div className="ml-title-wrap">
          <span className="ml-icon" aria-hidden="true"><Icon name="zap" /></span>
          <div>
            <h3 className="ml-title">Milestone Log</h3>
            <p className="ml-subtitle">
              First sessions, strength and volume records — replayed from your logged sets.
            </p>
          </div>
        </div>
        <div className="ml-total-block">
          <span className="ml-total" data-testid="ml-total">{counts.total}</span>
          <span className="ml-total-label">milestones</span>
          <span className="ml-window" data-testid="ml-window">
            last {milestones.windowWeeks} weeks · {milestones.sinceLabel}
          </span>
        </div>
      </div>

      <div className="ml-coverage" data-testid="ml-coverage">
        <span>{milestones.totalSessions === 0
          ? 'No logged sessions yet'
          : `${milestones.totalSessions} sessions across ${milestones.trackedExercises} ${milestones.trackedExercises === 1 ? 'lift' : 'lifts'}`}</span>
        {counts.weight > 0 && (
          <span className="ml-chip weight" data-testid="ml-count-weight">{counts.weight} heaviest</span>
        )}
        {counts.volume > 0 && (
          <span className="ml-chip volume" data-testid="ml-count-volume">{counts.volume} volume</span>
        )}
        {milestones.recentCount > 0 && (
          <span className="ml-chip fresh" data-testid="ml-recent">{milestones.recentCount} this week</span>
        )}
      </div>

      <div className="ml-filters" role="group" aria-label="Filter milestones">
        {FILTERS.map(option => {
          const active = filter === option.id;
          const count = option.id === 'all' ? counts.total : counts[option.id];
          return (
            <button
              key={option.id}
              type="button"
              className={`ml-filter ${active ? 'is-active' : ''}`}
              aria-pressed={active}
              data-testid={`ml-filter-${option.id}`}
              disabled={count === 0 && option.id !== 'all'}
              onClick={() => setFilter(option.id)}
            >
              {option.label}
              <span className="ml-filter-count">{count}</span>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <p className="ml-empty" data-testid="ml-empty">
          {counts.total === 0
            ? 'Nothing to celebrate yet — log one working set and the first milestone appears here.'
            : `No ${FILTERS.find(option => option.id === filter)?.label.toLowerCase()} milestones in this window.`}
        </p>
      ) : (
        <ul className="ml-list">
          {visible.map(event => (
            <li
              className={`ml-row type-${event.type}`}
              key={event.id}
              data-testid={`ml-row-${event.id}`}
              data-type={event.type}
            >
              <span className="ml-type-icon" aria-hidden="true"><Icon name={event.icon} /></span>
              <div className="ml-row-body">
                <div className="ml-row-top">
                  <span className="ml-exercise">{event.exercise}</span>
                  <span className={`ml-tag ${event.type}`} data-testid={`ml-tag-${event.id}`}>
                    {event.typeLabel}
                  </span>
                  {event.stillBest && event.type !== 'debut' && (
                    <span className="ml-tag standing" data-testid={`ml-standing-${event.id}`}>standing best</span>
                  )}
                </div>
                <p className="ml-detail">{event.detail}</p>
              </div>
              <div className="ml-row-side">
                {event.delta !== null && event.delta > 0 && (
                  <span className="ml-delta" data-testid={`ml-delta-${event.id}`}>
                    +{event.delta >= 100 ? Math.round(event.delta).toLocaleString('en-US') : event.delta} kg
                  </span>
                )}
                <span className="ml-date" data-testid={`ml-date-${event.id}`}>{event.dateLabel}</span>
                <span className="ml-age">
                  {event.daysAgo === 0 ? 'today' : event.daysAgo === 1 ? 'yesterday' : `${event.daysAgo}d ago`}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {hiddenInList > 0 && (
        <button type="button" className="ml-more" onClick={() => setExpanded(true)} data-testid="ml-more">
          Show {hiddenInList} more
        </button>
      )}
      {expanded && filtered.length > INITIAL_ROWS && (
        <button type="button" className="ml-more" onClick={() => setExpanded(false)} data-testid="ml-less">
          Show less
        </button>
      )}
      {expanded && milestones.hidden > 0 && (
        <p className="ml-note" data-testid="ml-hidden-note">
          {milestones.hidden} older {milestones.hidden === 1 ? 'milestone is' : 'milestones are'} outside the {milestones.windowWeeks}-week window.
        </p>
      )}

      <div className={`ml-focus ${milestones.focus.type}`} data-testid="ml-focus" data-status={milestones.focus.type}>
        <span className="ml-focus-icon" aria-hidden="true"><Icon name="lightbulb" /></span>
        <span>{milestones.focus.text}</span>
      </div>
    </section>
  );
};

export default MilestoneLogCard;
export { MILESTONE_TYPES };
