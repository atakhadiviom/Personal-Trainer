import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import StrengthStandardsCard from '../components/Dashboard/StrengthStandardsCard';
import { logSet } from '../utils/progressiveOverload';

const DATE = '2026-11-20';

const add = (log, exercise, sets) => sets.reduce(
  (next, [weightKg, reps]) => logSet(next, { exercise, weightKg, reps, date: DATE }),
  log
);

const BODY_LOG = [
  { date: '2026-11-01', weightKg: 78 },
  { date: '2026-11-20', weightKg: 82 }
];

describe('StrengthStandardsCard', () => {
  it('shows four unranked rungs and a start prompt before any set is logged', () => {
    render(<StrengthStandardsCard setLog={{}} bodyLog={[]} bodyWeightKg={80} gender="male" />);

    expect(screen.getByTestId('strength-standards-card')).toBeInTheDocument();
    expect(screen.getByTestId('ss-tracked')).toHaveTextContent('0/4');
    expect(screen.getByTestId('ss-bodyweight')).toHaveTextContent('80 kg bodyweight');
    expect(screen.getByTestId('ss-row-bench')).toHaveAttribute('data-status', 'empty');
    expect(screen.getAllByText('Not logged')).toHaveLength(4);
    expect(screen.getByTestId('ss-focus')).toHaveAttribute('data-status', 'start');
    expect(screen.getByTestId('ss-focus')).toHaveTextContent('Log a straight-bar squat');
  });

  it('ranks a lift, uses the latest logged bodyweight and names the next rung', () => {
    const log = add({}, 'Barbell Bench Press', [[80, 5]]);
    render(<StrengthStandardsCard setLog={log} bodyLog={BODY_LOG} bodyWeightKg={90} gender="male" />);

    expect(screen.getByTestId('ss-bodyweight')).toHaveTextContent('82 kg bodyweight');
    expect(screen.getByTestId('ss-tracked')).toHaveTextContent('1/4');
    expect(screen.getByTestId('ss-row-bench')).toHaveAttribute('data-status', 'tracked');
    expect(screen.getByTestId('ss-ratio-bench')).toHaveTextContent('1.14× BW');
    expect(screen.getByTestId('ss-level-bench')).toHaveTextContent('Intermediate');
    expect(screen.getByTestId('ss-next-bench')).toHaveTextContent('+9.5 kg → Advanced');
    expect(screen.getByTestId('ss-focus')).toHaveAttribute('data-status', 'milestone');
    expect(screen.getByTestId('ss-focus')).toHaveTextContent('9.5 kg more unlocks Advanced');

    const ladder = screen.getByRole('img', { name: /Bench Press: Intermediate, 1.14 times bodyweight/i });
    expect(ladder).toBeInTheDocument();
    expect(ladder.querySelectorAll('.ss-dot.filled')).toHaveLength(3);
  });

  it('keeps the e1RM but asks for bodyweight when it is missing', () => {
    const log = add({}, 'Conventional Deadlift', [[150, 3]]);
    render(<StrengthStandardsCard setLog={log} bodyLog={[]} gender="male" />);

    expect(screen.getByTestId('ss-bodyweight')).toHaveTextContent('Bodyweight missing');
    expect(screen.getByTestId('ss-row-deadlift')).toHaveTextContent('165 kg');
    expect(screen.getByTestId('ss-row-deadlift')).toHaveTextContent('Add bodyweight to rank this lift');
    expect(screen.getByTestId('ss-focus')).toHaveAttribute('data-status', 'setup');
    expect(screen.getByTestId('ss-focus')).toHaveTextContent('Add your body weight');
  });

  it('marks an elite lifter without inventing another target', () => {
    let log = add({}, 'Barbell Bench Press', [[150, 1]]);
    log = add(log, 'Barbell Back Squat', [[200, 1]]);
    log = add(log, 'Conventional Deadlift', [[220, 1]]);
    log = add(log, 'Overhead Press', [[90, 1]]);
    render(<StrengthStandardsCard setLog={log} bodyLog={[]} bodyWeightKg={80} gender="male" />);

    expect(screen.getByTestId('ss-tracked')).toHaveTextContent('4/4');
    expect(screen.getByTestId('ss-row-bench')).toHaveAttribute('data-status', 'elite');
    expect(screen.getByTestId('ss-level-bench')).toHaveTextContent('Elite');
    expect(screen.getByTestId('ss-next-bench')).toHaveTextContent('Top level');
    expect(screen.getByTestId('ss-focus')).toHaveAttribute('data-status', 'elite');
    expect(screen.getByTestId('ss-focus')).toHaveTextContent('Every lift you track is Elite');
  });

  it('ignores non-barbell and off-ratio variations', () => {
    let log = add({}, 'Dumbbell Bench Press', [[30, 10]]);
    log = add(log, 'Romanian Deadlift', [[100, 8]]);
    render(<StrengthStandardsCard setLog={log} bodyLog={[]} bodyWeightKg={80} gender="female" />);

    expect(screen.getByTestId('ss-tracked')).toHaveTextContent('0/4');
    expect(screen.getByTestId('ss-focus')).toHaveAttribute('data-status', 'start');
  });
});
