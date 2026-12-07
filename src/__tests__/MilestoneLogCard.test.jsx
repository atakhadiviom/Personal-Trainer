import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MilestoneLogCard from '../components/Dashboard/MilestoneLogCard';
import { logSet } from '../utils/progressiveOverload';
import { toDateKey } from '../utils/streaks';

const TODAY = new Date(2026, 11, 7, 10, 0, 0); // Mon 7 Dec 2026

const dayKey = (daysAgo) => {
  const d = new Date(2026, 11, 7, 12, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return toDateKey(d);
};

const buildLog = (exercises) => Object.entries(exercises).reduce((log, [exercise, sets]) => {
  let next = log;
  sets.forEach(([daysAgo, weightKg, reps]) => {
    next = logSet(next, { exercise, weightKg, reps, date: dayKey(daysAgo) });
  });
  return next;
}, {});

const climbingSquat = buildLog({
  'Barbell Back Squat': [[14, 80, 5], [9, 85, 5], [4, 90, 5], [1, 95, 5]]
});

describe('MilestoneLogCard', () => {
  it('shows the empty state before any set is logged', () => {
    render(<MilestoneLogCard setLog={{}} today={TODAY} />);
    expect(screen.getByTestId('milestone-log-card')).toBeInTheDocument();
    expect(screen.getByTestId('ml-total')).toHaveTextContent('0');
    expect(screen.getByTestId('ml-window')).toHaveTextContent('last 12 weeks');
    expect(screen.getByTestId('ml-window')).toHaveTextContent('no sets yet');
    expect(screen.getByTestId('ml-coverage')).toHaveTextContent('No logged sessions yet');
    expect(screen.getByTestId('ml-empty')).toBeInTheDocument();
    expect(screen.getByTestId('ml-focus')).toHaveAttribute('data-status', 'start');
    expect(screen.getByTestId('ml-focus')).toHaveTextContent('first working sets');
  });

  it('lists sessions and records newest first with type tags', () => {
    render(<MilestoneLogCard setLog={climbingSquat} today={TODAY} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows.length).toBeGreaterThan(3);
    expect(rows[0]).toHaveAttribute('data-type', 'e1rm');
    expect(within(rows[0]).getByText('Barbell Back Squat')).toBeInTheDocument();
    expect(screen.getByTestId('ml-total')).toHaveTextContent('10');
    expect(screen.getByTestId('ml-coverage')).toHaveTextContent('4 sessions across 1 lift');
  });

  it('shows the kilograms gained on a record', () => {
    render(<MilestoneLogCard setLog={climbingSquat} today={TODAY} />);
    const newest = screen.getAllByRole('listitem')[0];
    const delta = within(newest).getByText(/^\+\d/);
    expect(delta).toHaveTextContent('kg');
    expect(within(newest).getByText('yesterday')).toBeInTheDocument();
  });

  it('marks the records that still stand as the athlete\'s best', () => {
    render(<MilestoneLogCard setLog={climbingSquat} today={TODAY} />);
    const standings = screen.getAllByText('standing best');
    expect(standings.length).toBeGreaterThan(0);
    // A debut is never labelled a standing best.
    screen.getAllByRole('listitem').forEach(row => {
      if (row.getAttribute('data-type') === 'debut') {
        expect(within(row).queryByText('standing best')).toBeNull();
      }
    });
  });

  it('filters to one record type and back', async () => {
    const user = userEvent.setup();
    render(<MilestoneLogCard setLog={climbingSquat} today={TODAY} />);

    await user.click(screen.getByTestId('ml-filter-weight'));
    expect(screen.getByTestId('ml-filter-weight')).toHaveAttribute('aria-pressed', 'true');
    screen.getAllByRole('listitem').forEach(row => {
      expect(row).toHaveAttribute('data-type', 'weight');
    });

    await user.click(screen.getByTestId('ml-filter-all'));
    const types = new Set(screen.getAllByRole('listitem').map(row => row.getAttribute('data-type')));
    expect(types.size).toBeGreaterThan(1);
  });

  it('disables a filter that has nothing to show', () => {
    const log = buildLog({ 'Barbell Back Squat': [[3, 80, 5]] });
    render(<MilestoneLogCard setLog={log} today={TODAY} />);
    // A single debut session has no strength, load or volume record yet.
    expect(screen.getByTestId('ml-filter-e1rm')).toBeDisabled();
    expect(screen.getByTestId('ml-filter-weight')).toBeDisabled();
    expect(screen.getByTestId('ml-filter-volume')).toBeDisabled();
    expect(screen.getByTestId('ml-filter-all')).toBeEnabled();
  });

  it('renders bodyweight-only work without inventing a load record', () => {
    const log = buildLog({ 'Pull-Up': [[6, 0, 8], [2, 0, 10]] });
    render(<MilestoneLogCard setLog={log} today={TODAY} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveAttribute('data-type', 'debut');
    expect(screen.queryByText('standing best')).not.toBeInTheDocument();
  });

  it('opens only six rows until the athlete expands the list', async () => {
    const user = userEvent.setup();
    const log = buildLog({
      'Barbell Back Squat': Array.from({ length: 12 }, (_, i) => [20 - i, 70 + i * 2.5, 5])
    });
    render(<MilestoneLogCard setLog={log} today={TODAY} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(6);

    const more = screen.getByTestId('ml-more');
    await user.click(more);
    expect(screen.getAllByRole('listitem').length).toBeGreaterThan(6);

    await user.click(screen.getByTestId('ml-less'));
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
  });

  it('names the closest record to take back', () => {
    const log = buildLog({
      'Barbell Bench Press': [[14, 80, 5], [3, 77.5, 5]]
    });
    render(<MilestoneLogCard setLog={log} today={TODAY} />);
    expect(screen.getByTestId('ml-focus')).toHaveAttribute('data-status', 'closest');
    expect(screen.getByTestId('ml-focus')).toHaveTextContent('Barbell Bench Press');
  });

  it('counts this week\'s milestones', () => {
    const log = buildLog({ 'Barbell Back Squat': [[30, 80, 5], [2, 90, 5]] });
    render(<MilestoneLogCard setLog={log} today={TODAY} />);
    expect(screen.getByTestId('ml-recent')).toBeInTheDocument();
    expect(screen.getByTestId('ml-recent')).toHaveTextContent('this week');
  });
});
