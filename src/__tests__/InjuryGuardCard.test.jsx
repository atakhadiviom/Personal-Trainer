import { describe, it, expect, vi } from 'vitest';
import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import InjuryGuardCard from '../components/Dashboard/InjuryGuardCard';
import { applyInjurySwap } from '../utils/injuryGuard';

const lift = (name, over = {}) => ({
  name,
  sets: 3,
  reps: '8-12',
  rest: '90s',
  weight: 'Start: 20kg',
  guide: 'Form cue.',
  ...over
});

const SCHEDULE = [
  {
    id: 'day1',
    label: 'Lower Body',
    exercises: [
      lift('Barbell Back Squat', { sets: 4, reps: '6-8', weight: 'Start: 40kg' }),
      lift('Barbell Deadlift', { weight: 'Start: 60kg' })
    ]
  },
  {
    id: 'day2',
    label: 'Arms',
    exercises: [
      lift('Banded Wrist Curl', { weight: 'Band' }),
      lift('Cable Curl', { weight: 'Start: 15kg' })
    ]
  }
];

describe('InjuryGuardCard', () => {
  it('explains how to turn the check on when no problem areas are selected', () => {
    render(<InjuryGuardCard schedule={SCHEDULE} areas={['none']} week={1} />);

    expect(screen.getByTestId('injury-guard-card')).toBeInTheDocument();
    expect(screen.getByTestId('injury-empty')).toHaveTextContent('No problem areas selected');
    expect(screen.queryByTestId('injury-clear')).not.toBeInTheDocument();
    expect(screen.queryByTestId('injury-summary')).not.toBeInTheDocument();
    expect(screen.getByText(/not medical advice/i)).toBeInTheDocument();
  });

  it('shows an all-clear state listing the areas checked when nothing clashes', () => {
    const safe = [
      { id: 'day1', label: 'Pull', exercises: [lift('Lat Pulldown'), lift('Cable Face Pull')] }
    ];
    render(<InjuryGuardCard schedule={safe} areas={['back', 'knees']} week={3} />);

    expect(screen.getByTestId('injury-area-back')).toHaveTextContent('Lower back');
    expect(screen.getByTestId('injury-area-knees')).toHaveTextContent('Knees');
    expect(screen.getByTestId('injury-clear')).toHaveTextContent('No lifts clash with your flagged areas this week.');
    expect(screen.getByTestId('injury-clear')).toHaveTextContent('2 exercises checked for lower back, knees.');
    expect(screen.queryByTestId('injury-summary')).not.toBeInTheDocument();
  });

  it('lists flags worst-first with reasons, cues and swap targets', () => {
    render(<InjuryGuardCard schedule={SCHEDULE} areas={['back', 'wrists']} week={2} />);

    expect(screen.getByTestId('injury-summary')).toHaveTextContent('3 lifts to review · 2 high strain · 1 form check');

    const deadlift = screen.getByTestId('injury-flag-0-1');
    expect(within(deadlift).getByText('High strain')).toBeInTheDocument();
    expect(within(deadlift).getByText('Lower Body')).toBeInTheDocument();
    expect(within(deadlift).getByText('Barbell Deadlift')).toBeInTheDocument();
    expect(deadlift).toHaveTextContent('Heavy hinging puts a long lever on the lower back.');
    expect(deadlift).toHaveTextContent('Use a hip bridge or a supported leg curl until the back settles.');
    expect(within(deadlift).getByText('Glute Bridge')).toBeInTheDocument();
    expect(screen.getByTestId('injury-swap-0-1')).toHaveAttribute('aria-label', 'Swap Barbell Deadlift for Glute Bridge');

    const wrist = screen.getByTestId('injury-flag-1-0');
    expect(within(wrist).getByText('High strain')).toBeInTheDocument();
    expect(wrist).toHaveTextContent('Banded Wrist Curl');
    expect(wrist).toHaveTextContent('Skip loaded wrist work until it settles.');
    expect(wrist).toHaveTextContent('No direct swap for this lift.');
    expect(screen.queryByTestId('injury-swap-1-0')).not.toBeInTheDocument();

    const squat = screen.getByTestId('injury-flag-0-0');
    expect(within(squat).getByText('Check form')).toBeInTheDocument();
    expect(within(squat).getByText('Leg Press')).toBeInTheDocument();
    expect(screen.getByTestId('injury-swap-0-0')).toBeEnabled();

    const flags = screen.getAllByRole('listitem').map(item => item.getAttribute('data-testid'));
    expect(flags).toEqual(['injury-flag-0-1', 'injury-flag-1-0', 'injury-flag-0-0']);
    // Safe lifts stay out of the list.
    expect(screen.queryByTestId('injury-flag-1-1')).not.toBeInTheDocument();
  });

  it('sends the flag position and swap to onSwap while showing a busy state', async () => {
    let resolveSwap;
    const onSwap = vi.fn(() => new Promise(resolve => { resolveSwap = resolve; }));
    render(<InjuryGuardCard schedule={SCHEDULE} areas={['back', 'wrists']} week={1} onSwap={onSwap} />);

    const button = screen.getByTestId('injury-swap-0-1');
    fireEvent.click(button);

    expect(onSwap).toHaveBeenCalledTimes(1);
    const payload = onSwap.mock.calls[0][0];
    expect(payload.dayIndex).toBe(0);
    expect(payload.exerciseIndex).toBe(1);
    expect(payload.swap.name).toBe('Glute Bridge');
    expect(payload.flag.name).toBe('Barbell Deadlift');
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Swapping');

    resolveSwap();
    await waitFor(() => expect(screen.getByTestId('injury-swap-0-1')).toBeEnabled());
  });

  it('shows an inline error when the swap cannot be saved', async () => {
    const onSwap = vi.fn().mockRejectedValue(new Error('offline'));
    render(<InjuryGuardCard schedule={SCHEDULE} areas={['back']} week={1} onSwap={onSwap} />);

    fireEvent.click(screen.getByTestId('injury-swap-0-1'));

    await waitFor(() => {
      expect(screen.getByTestId('injury-error')).toHaveTextContent('Could not swap Barbell Deadlift.');
    });
    expect(screen.getByTestId('injury-error')).toHaveAttribute('role', 'alert');
    expect(screen.getByTestId('injury-swap-0-1')).toBeEnabled();
  });

  it('reports when no swap handler is wired up', async () => {
    render(<InjuryGuardCard schedule={SCHEDULE} areas={['back']} week={1} />);

    fireEvent.click(screen.getByTestId('injury-swap-0-1'));

    expect(await screen.findByTestId('injury-error')).toHaveTextContent('Swapping is not available');
    expect(screen.getByTestId('injury-flag-0-1')).toBeInTheDocument();
  });

  it('clears an error when the selected week changes', async () => {
    const onSwap = vi.fn().mockRejectedValue(new Error('offline'));
    const { rerender } = render(
      <InjuryGuardCard schedule={SCHEDULE} areas={['back']} week={1} onSwap={onSwap} />
    );

    fireEvent.click(screen.getByTestId('injury-swap-0-1'));
    expect(await screen.findByTestId('injury-error')).toBeInTheDocument();

    rerender(<InjuryGuardCard schedule={SCHEDULE} areas={['back']} week={2} onSwap={onSwap} />);
    await waitFor(() => expect(screen.queryByTestId('injury-error')).not.toBeInTheDocument());
    expect(screen.getByText(/Scans week 2/)).toBeInTheDocument();
  });

  it('drops a flag after the parent saves the swapped schedule', async () => {
    const user = userEvent.setup();
    const Wrapper = () => {
      const [schedule, setSchedule] = useState(SCHEDULE);
      return (
        <InjuryGuardCard
          schedule={schedule}
          areas={['back', 'wrists']}
          week={1}
          onSwap={async ({ dayIndex, exerciseIndex, swap }) => {
            setSchedule(prev => applyInjurySwap(prev, dayIndex, exerciseIndex, swap));
          }}
        />
      );
    };
    render(<Wrapper />);

    expect(screen.getByTestId('injury-flag-0-1')).toBeInTheDocument();
    await user.click(screen.getByTestId('injury-swap-0-1'));

    await waitFor(() => {
      expect(screen.queryByTestId('injury-flag-0-1')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('injury-summary')).toHaveTextContent('2 lifts to review · 1 high strain · 1 form check');
    expect(screen.queryByTestId('injury-error')).not.toBeInTheDocument();
  });
});
