import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import ReadinessCard from '../components/Dashboard/ReadinessCard';
import { READINESS_STORAGE_KEY } from '../utils/readiness';
import { toDateKey } from '../utils/streaks';

const today = new Date('2026-12-10T09:00:00');

beforeEach(() => {
  localStorage.clear();
});

describe('ReadinessCard', () => {
  it('shows the score, the band and one action when all three signals are readable', () => {
    render(
      <ReadinessCard
        sleepHours="8.5"
        restingHr={50}
        restingHrBaseline={54}
        loadRatio={1.0}
        consecutiveDays={3}
        today={today}
      />
    );

    expect(screen.getByTestId('readiness-card')).toBeInTheDocument();
    expect(screen.getByTestId('rd-score')).toHaveTextContent('100');
    expect(screen.getByTestId('rd-band')).toHaveTextContent('Primed');
    expect(screen.getByTestId('rd-action')).toHaveAttribute('data-type', 'push');
    expect(screen.getByTestId('rd-action')).toHaveTextContent(/top of each rep range/i);
    expect(screen.getByTestId('rd-component-sleep')).toHaveTextContent('50/50');
    expect(screen.getByTestId('rd-component-hr')).toHaveTextContent('30/30');
    expect(screen.getByTestId('rd-component-load')).toHaveTextContent('20/20');
    expect(screen.getByTestId('rd-value-sleep')).toHaveTextContent('8.5 h');
    expect(screen.getByTestId('rd-confidence')).toHaveTextContent('Three signals');
  });

  it('shows what is missing instead of inventing a number', () => {
    render(<ReadinessCard today={today} />);

    expect(screen.getByTestId('rd-score')).toHaveTextContent('—');
    expect(screen.getByTestId('rd-band')).toHaveTextContent('No data');
    expect(screen.getByTestId('rd-action')).toHaveAttribute('data-type', 'connect');
    expect(screen.getByTestId('rd-value-sleep')).toHaveTextContent('No sleep data');
    expect(screen.getByTestId('rd-value-hr')).toHaveTextContent('No heart rate');
    expect(screen.getByTestId('rd-value-load')).toHaveTextContent('No load ratio');
    expect(screen.getByTestId('rd-points-sleep')).toHaveTextContent('—');
  });

  it('keeps a single signal provisional and does not call it a rest day', () => {
    render(<ReadinessCard sleepHours="4" today={today} />);

    expect(screen.getByTestId('rd-band')).toHaveTextContent('Caution');
    expect(screen.getByTestId('rd-action')).toHaveAttribute('data-type', 'provisional');
    expect(screen.getByTestId('rd-action')).toHaveTextContent(/One signal only/i);
    expect(screen.getByTestId('rd-confidence')).toHaveTextContent('One signal only');
  });

  it('labels the autonomic signal as HRV when the wearable shares it', () => {
    render(
      <ReadinessCard
        sleepHours={7.5}
        hrvMs={68}
        hrvBaseline={60}
        loadRatio={1.0}
        today={today}
      />
    );

    expect(screen.getByTestId('rd-value-hr')).toHaveTextContent('68 ms');
    expect(screen.getByTestId('rd-component-hr')).toHaveTextContent('HRV');
    expect(screen.getByTestId('rd-score')).toHaveTextContent('94');
  });

  it('saves today’s score once and shows a seven-day strip', () => {
    render(
      <ReadinessCard
        sleepHours={6}
        restingHr={60}
        restingHrBaseline={54}
        loadRatio={1.4}
        today={today}
      />
    );

    const saved = JSON.parse(localStorage.getItem(READINESS_STORAGE_KEY));
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      date: toDateKey(today),
      score: 54,
      band: 'caution',
      signals: ['sleep', 'hr', 'load']
    });

    expect(screen.getByTestId('rd-strip').querySelectorAll('.rd-day')).toHaveLength(7);
    expect(screen.getByTestId(`rd-dot-${toDateKey(today)}`)).toHaveAttribute('title', `${toDateKey(today)}: 54`);
    expect(screen.getByTestId('rd-trend')).toHaveTextContent(/No trend yet/);
    expect(screen.getByTestId('rd-trend')).toHaveTextContent('54 average · 1 of 7 days logged');
  });

  it('names the biggest drag under the action', () => {
    render(
      <ReadinessCard
        sleepHours={5}
        restingHr={54}
        restingHrBaseline={54}
        loadRatio={1.0}
        today={today}
      />
    );

    expect(screen.getByTestId('rd-drag')).toHaveTextContent(/Biggest drag: Sleep, 34 points short of its 50/);
  });

  it('describes the gauge for screen readers', () => {
    render(
      <ReadinessCard sleepHours={8.5} restingHr={50} restingHrBaseline={54} loadRatio={1.0} today={today} />
    );

    expect(screen.getByRole('img', { name: 'Readiness 100 of 100, Primed' })).toBeInTheDocument();
  });
});
