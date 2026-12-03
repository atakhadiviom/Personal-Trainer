import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import SessionBudgetCard from '../components/Dashboard/SessionBudgetCard';

const lift = (over = {}) => ({
  name: 'Barbell Bench Press',
  sets: 3,
  reps: '10',
  rest: '90s',
  ...over
});

const day = (over = {}) => ({
  id: 'day1',
  label: 'Upper Body Push',
  warmup: [{ name: 'Bike', duration: '5 min' }],
  cooldown: [{ name: 'Stretch', duration: '5 min' }],
  exercises: [lift()],
  ...over
});

describe('SessionBudgetCard', () => {
  it('shows the athlete limit and how many sessions fit', () => {
    render(<SessionBudgetCard schedule={[day()]} sessionLength="45" />);

    expect(screen.getByTestId('session-budget-card')).toBeInTheDocument();
    expect(screen.getByTestId('sb-budget')).toHaveTextContent('45');
    expect(screen.getByTestId('sb-coverage')).toHaveTextContent('1 of 1 session fits');
    expect(screen.getByTestId('sb-minutes-day1')).toHaveTextContent('~16 min');
    expect(screen.getByTestId('sb-badge-day1')).toHaveTextContent('Fits');
    expect(screen.getByTestId('sb-focus')).toHaveAttribute('data-status', 'fits');
  });

  it('counts overrunning days and shows the overrun in minutes', () => {
    const heavy = day({
      id: 'day2',
      label: 'Legs',
      exercises: [lift({ name: 'Back Squat', sets: 5, reps: '8', rest: '180s' })]
    });
    render(<SessionBudgetCard schedule={[day(), heavy]} sessionLength="20" />);

    expect(screen.getByTestId('sb-day-day2')).toHaveAttribute('data-status', 'over');
    // 5x8 squat at 180 s rest is 15 min of work and rest; with 10 min of warm-up
    // and cool-down the leg day is 25 min against a 20-minute limit.
    expect(screen.getByTestId('sb-badge-day2')).toHaveTextContent('+5 min');
    expect(screen.getByTestId('sb-over-count')).toHaveTextContent('1 over');
    expect(screen.getByTestId('sb-focus')).toHaveAttribute('data-status', 'over');
    expect(screen.getByTestId('sb-focus')).toHaveTextContent('Legs');
  });

  it('opens a day to show the breakdown, the per-lift cost and the fix', () => {
    render(<SessionBudgetCard schedule={[day()]} sessionLength="45" />);

    expect(screen.queryByTestId('sb-detail-day1')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { expanded: false }));

    const detail = screen.getByTestId('sb-detail-day1');
    expect(detail).toBeInTheDocument();
    expect(screen.getByTestId('sb-focus-day1')).toHaveTextContent('with 29 min to spare');
    expect(screen.getByTestId('sb-lift-day1-0')).toHaveTextContent('Barbell Bench Press');
    expect(screen.getByTestId('sb-lift-day1-0')).toHaveTextContent('3×10');
    expect(screen.getByTestId('sb-lift-day1-0')).toHaveTextContent('~6 min');
  });

  it('reports warm-up blocks it could not time instead of hiding them', () => {
    const vague = day({ warmup: [{ name: 'Bike', duration: 'easy spin' }] });
    render(<SessionBudgetCard schedule={[vague]} sessionLength="60" initialOpen />);

    expect(screen.getByTestId('sb-unknown-day1')).toHaveTextContent('no readable time');
  });

  it('shows an empty state when there is nothing to time', () => {
    render(<SessionBudgetCard schedule={[]} sessionLength="60" />);

    expect(screen.getByTestId('sb-coverage')).toHaveTextContent('No training days to time');
    expect(screen.getByTestId('sb-focus')).toHaveAttribute('data-status', 'empty');
    expect(screen.getByTestId('sb-budget')).toHaveTextContent('60');
  });

  it('falls back to a 60-minute limit when the wizard answer is missing', () => {
    render(<SessionBudgetCard schedule={[day()]} />);
    expect(screen.getByTestId('sb-budget')).toHaveTextContent('60');
  });

  it('exposes each day as a meter for screen readers', () => {
    render(<SessionBudgetCard schedule={[day()]} sessionLength="45" />);
    const meter = screen.getByRole('meter', { name: /Upper Body Push planned clock time/i });
    expect(meter).toHaveAttribute('aria-valuenow', '16');
    expect(meter).toHaveAttribute('aria-valuetext', '16 minutes against a 45 minute limit');
  });
});
