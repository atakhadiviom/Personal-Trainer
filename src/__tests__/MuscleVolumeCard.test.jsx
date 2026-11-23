import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import MuscleVolumeCard from '../components/Dashboard/MuscleVolumeCard';
import { logSet } from '../utils/progressiveOverload';
import { toDateKey } from '../utils/streaks';

const TODAY = new Date(2026, 10, 18, 10, 0, 0);
const dayKey = (day) => toDateKey(new Date(2026, 10, day, 12, 0, 0));

const addSets = (log, exercise, count, { day = 18, weightKg = 60 } = {}) => {
  let next = log;
  for (let i = 0; i < count; i += 1) {
    next = logSet(next, { exercise, weightKg, reps: 5 + i, date: dayKey(day) });
  }
  return next;
};

const buildLog = (plan) => plan.reduce(
  (log, { exercise, count, day, weightKg }) => addSets(log, exercise, count, { day, weightKg }),
  {}
);

describe('MuscleVolumeCard', () => {
  it('shows the ten muscle groups and a start state before any set is logged', () => {
    render(<MuscleVolumeCard setLog={{}} today={TODAY} />);
    expect(screen.getByTestId('muscle-volume-card')).toBeInTheDocument();
    expect(screen.getByTestId('mv-total')).toHaveTextContent('0');
    expect(screen.getByTestId('mv-week')).toHaveTextContent('Nov 16 – Nov 22');
    expect(screen.getByTestId('mv-coverage')).toHaveTextContent('No sets logged yet');
    expect(screen.getByTestId('mv-focus')).toHaveAttribute('data-status', 'start');
    expect(screen.getByTestId('mv-focus')).toHaveTextContent('Log your first working sets');

    ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'core']
      .forEach(id => expect(screen.getByTestId(`mv-row-${id}`)).toHaveAttribute('data-status', 'empty'));
    expect(screen.queryByTestId('mv-low-count')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mv-high-count')).not.toBeInTheDocument();
  });

  it('renders the weekly counts, in-range band and a focus on the biggest gap', () => {
    const log = buildLog([
      { exercise: 'Barbell Bench Press', count: 18 },
      { exercise: 'Seated Cable Row', count: 6 },
      { exercise: 'Barbell Back Squat', count: 22 },
      { exercise: 'Plank', count: 4 }
    ]);
    render(<MuscleVolumeCard setLog={log} today={TODAY} />);

    expect(screen.getByTestId('mv-total')).toHaveTextContent('50');
    expect(screen.getByTestId('mv-coverage')).toHaveTextContent('1 of 4 trained muscles in range');
    expect(screen.getByTestId('mv-low-count')).toHaveTextContent('2 under');
    expect(screen.getByTestId('mv-high-count')).toHaveTextContent('1 over');

    expect(screen.getByTestId('mv-row-chest')).toHaveAttribute('data-status', 'on');
    expect(screen.getByTestId('mv-count-chest')).toHaveTextContent('18');
    expect(screen.getByTestId('mv-target-chest')).toHaveTextContent('10–20');

    expect(screen.getByTestId('mv-row-back')).toHaveAttribute('data-status', 'low');
    expect(screen.getByTestId('mv-count-back')).toHaveTextContent('6');

    expect(screen.getByTestId('mv-row-quads')).toHaveAttribute('data-status', 'high');
    expect(screen.getByTestId('mv-count-quads')).toHaveTextContent('22');

    expect(screen.getByTestId('mv-row-core')).toHaveAttribute('data-status', 'low');

    const backMeter = screen.getByRole('meter', { name: /back weekly hard sets/i });
    expect(backMeter).toHaveAttribute('aria-valuenow', '6');
    expect(backMeter).toHaveAttribute('aria-valuemax', '24');
    expect(backMeter).toHaveAttribute('aria-valuetext', '6 sets, target 10 to 20');

    expect(screen.getByTestId('mv-focus')).toHaveAttribute('data-status', 'low');
    expect(screen.getByTestId('mv-focus')).toHaveTextContent('Back is 6 sets — add 4 sets');
  });

  it('tells an athlete over the ceiling to hold and redistribute', () => {
    const log = buildLog([{ exercise: 'Barbell Back Squat', count: 22 }]);
    render(<MuscleVolumeCard setLog={log} today={TODAY} />);
    expect(screen.getByTestId('mv-focus')).toHaveAttribute('data-status', 'high');
    expect(screen.getByTestId('mv-focus')).toHaveTextContent('above the 20-set ceiling');
    expect(screen.getByTestId('mv-focus')).toHaveTextContent('Hold it there this week');
  });

  it('greens-lights a balanced week', () => {
    const log = buildLog([
      { exercise: 'Barbell Bench Press', count: 12 },
      { exercise: 'Seated Cable Row', count: 12 }
    ]);
    render(<MuscleVolumeCard setLog={log} today={TODAY} />);
    expect(screen.getByTestId('mv-focus')).toHaveAttribute('data-status', 'balanced');
    expect(screen.getByTestId('mv-focus')).toHaveTextContent('inside the guardrail');
    expect(screen.getByTestId('mv-coverage')).toHaveTextContent('2 of 2 trained muscles in range');
  });

  it('ignores sets from the previous week', () => {
    const log = buildLog([{ exercise: 'Barbell Bench Press', count: 12, day: 15 }]);
    render(<MuscleVolumeCard setLog={log} today={TODAY} />);
    expect(screen.getByTestId('mv-total')).toHaveTextContent('0');
    expect(screen.getByTestId('mv-focus')).toHaveAttribute('data-status', 'start');
  });

  it('reports lifts it could not classify instead of guessing', () => {
    const log = buildLog([
      { exercise: 'Barbell Bench Press', count: 10 },
      { exercise: 'Turkish Get-Up', count: 2 }
    ]);
    render(<MuscleVolumeCard setLog={log} today={TODAY} />);
    expect(screen.getByTestId('mv-unmapped')).toHaveTextContent('Not counted: Turkish Get-Up (2)');
  });
});
