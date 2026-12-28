import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HydrationCard from '../components/Dashboard/HydrationCard';
import { HYDRATION_LOG_KEY, localDateKey, saveHydrationLog } from '../utils/hydration';

const TODAY = new Date(2026, 11, 28, 18, 0, 0); // local Monday 28 Dec 2026, 18:00
const NOW = TODAY.getTime();
const KEY = localDateKey(TODAY);
const daysAgo = (n) => {
  const d = new Date(TODAY);
  d.setDate(d.getDate() - n);
  return localDateKey(d);
};

describe('HydrationCard', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts at zero with a 2.5 L target for a 75 kg athlete and disabled undo/reset', () => {
    render(<HydrationCard weightKg={75} activeCalories={0} today={TODAY} now={NOW} />);

    expect(screen.getByTestId('hydration-card')).toBeInTheDocument();
    expect(screen.getByTestId('hyd-total')).toHaveTextContent('0.0 L of 2.5 L');
    expect(screen.getByTestId('hyd-status')).toHaveTextContent('Nothing logged yet — 2.5 L target today');
    expect(screen.getByTestId('hyd-meter')).toHaveAttribute('aria-valuemin', '0');
    expect(screen.getByTestId('hyd-meter')).toHaveAttribute('aria-valuemax', '2500');
    expect(screen.getByTestId('hyd-meter')).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByTestId('hyd-undo')).toBeDisabled();
    expect(screen.getByTestId('hyd-reset')).toBeDisabled();
    expect(screen.getByTestId('hyd-week-summary')).toHaveTextContent('Nothing logged in the last 7 days');
    expect(screen.getByText(/On-device log/)).toBeInTheDocument();
  });

  it('logs water from quick chips, updates the meter and persists to localStorage', async () => {
    const user = userEvent.setup();
    render(<HydrationCard weightKg={75} today={TODAY} now={NOW} />);

    await user.click(screen.getByTestId('hyd-add-500'));
    await user.click(screen.getByTestId('hyd-add-250'));

    expect(screen.getByTestId('hyd-total')).toHaveTextContent('0.75 L of 2.5 L');
    expect(screen.getByTestId('hyd-status')).toHaveTextContent('30% of target — 1.75 L to go');
    expect(screen.getByTestId('hyd-meter')).toHaveAttribute('aria-valuenow', '750');
    expect(screen.getByTestId('hyd-fill')).toHaveStyle({ width: '30%' });
    expect(screen.getByTestId('hyd-undo')).toBeEnabled();
    expect(screen.getByTestId('hyd-last')).toHaveTextContent('Last drink just now');
    expect(screen.getByTestId(`hyd-day-${KEY}`)).toHaveTextContent('0.75 L');

    const stored = JSON.parse(localStorage.getItem(HYDRATION_LOG_KEY));
    expect(stored[KEY]).toHaveLength(2);
    expect(stored[KEY].reduce((s, e) => s + e.ml, 0)).toBe(750);
  });

  it('undoes only the most recent drink and resets the whole day', async () => {
    const user = userEvent.setup();
    render(<HydrationCard weightKg={75} today={TODAY} now={NOW} />);

    await user.click(screen.getByTestId('hyd-add-500'));
    await user.click(screen.getByTestId('hyd-add-250'));
    await user.click(screen.getByTestId('hyd-undo'));

    expect(screen.getByTestId('hyd-total')).toHaveTextContent('0.5 L of 2.5 L');

    await user.click(screen.getByTestId('hyd-reset'));
    expect(screen.getByTestId('hyd-total')).toHaveTextContent('0.0 L of 2.5 L');
    expect(screen.getByTestId('hyd-undo')).toBeDisabled();
    expect(localStorage.getItem(HYDRATION_LOG_KEY)).toBe('{}');
  });

  it('celebrates the goal once reached and reports extra litres above it', async () => {
    const user = userEvent.setup();
    render(<HydrationCard weightKg={75} today={TODAY} now={NOW} />);

    await user.click(screen.getByTestId('hyd-add-750'));
    await user.click(screen.getByTestId('hyd-add-750'));
    await user.click(screen.getByTestId('hyd-add-500'));
    await user.click(screen.getByTestId('hyd-add-500'));

    expect(screen.getByTestId('hyd-total')).toHaveTextContent('2.5 L of 2.5 L');
    expect(screen.getByTestId('hyd-status')).toHaveTextContent('Goal hit — 2.5 L today');
    expect(screen.getByTestId('hyd-meter')).toHaveAttribute('aria-valuenow', '2500');
    expect(screen.getByTestId('hyd-day-2026-12-28').className).toContain('hit');

    await user.click(screen.getByTestId('hyd-add-500'));
    expect(screen.getByTestId('hyd-status')).toHaveTextContent('Goal hit — 0.5 L extra today');
  });

  it('adds 0.5 L to the target on active days and shows the activity note', () => {
    const { rerender } = render(<HydrationCard weightKg={75} activeCalories={200} today={TODAY} now={NOW} />);
    expect(screen.getByTestId('hyd-total')).toHaveTextContent('of 2.5 L');
    expect(screen.queryByTestId('hyd-bonus')).not.toBeInTheDocument();

    rerender(<HydrationCard weightKg={75} activeCalories={650} today={TODAY} now={NOW} />);
    expect(screen.getByTestId('hyd-total')).toHaveTextContent('of 3.0 L');
    expect(screen.getByTestId('hyd-bonus')).toHaveTextContent('+0.5 L for activity');
    expect(screen.getByTestId('hyd-meter')).toHaveAttribute('aria-valuemax', '3000');
  });

  it('restores saved days on mount, shows history bars and counts days at goal', () => {
    const yesterday = daysAgo(1);
    const threeBack = daysAgo(3);
    saveHydrationLog({
      [yesterday]: [{ ml: 1500, at: NOW - 86400000 }, { ml: 1000, at: NOW - 86000000 }],
      [threeBack]: [{ ml: 1000, at: NOW - 3 * 86400000 }]
    });

    render(<HydrationCard weightKg={75} today={TODAY} now={NOW} />);

    // Today is still empty; past days show in the strip.
    expect(screen.getByTestId('hyd-total')).toHaveTextContent('0.0 L of 2.5 L');
    expect(screen.getByTestId(`hyd-day-${yesterday}`)).toHaveTextContent('2.5 L');
    expect(screen.getByTestId(`hyd-day-${yesterday}`).className).toContain('hit');
    expect(screen.getByTestId(`hyd-day-${threeBack}`)).toHaveTextContent('1.0 L');
    expect(screen.getByTestId(`hyd-day-${threeBack}`).className).not.toContain('hit');
    expect(screen.getByTestId('hyd-week-summary')).toHaveTextContent('1/7 days at goal · avg 1.75 L on days logged');
  });

  it('survives corrupted stored JSON without crashing', () => {
    localStorage.setItem(HYDRATION_LOG_KEY, 'not-json');
    render(<HydrationCard weightKg={75} today={TODAY} now={NOW} />);
    expect(screen.getByTestId('hyd-total')).toHaveTextContent('0.0 L of 2.5 L');
  });

  it('ignores days that fall outside the current window', () => {
    // Hydration for a previous calendar day renders only that date's log.
    const otherDay = new Date(2026, 11, 20, 18, 0, 0);
    saveHydrationLog({ [localDateKey(otherDay)]: [{ ml: 800, at: NOW }] });
    render(<HydrationCard weightKg={75} today={otherDay} now={NOW} />);
    expect(screen.getByTestId('hyd-total')).toHaveTextContent('0.8 L of 2.5 L');
  });
});
