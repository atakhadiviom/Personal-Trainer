import { describe, it, expect } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NutritionReviewCard from '../components/Dashboard/NutritionReviewCard';

const TODAY = new Date('2026-12-17T12:00:00');
const TARGETS = { calories: 2000, protein: 150, carbs: 220, fat: 67 };
const DATES = [
  '2026-12-11',
  '2026-12-12',
  '2026-12-13',
  '2026-12-14',
  '2026-12-15',
  '2026-12-16',
  '2026-12-17'
];

const day = (date, cals, protein = 160) => ({
  date,
  meals: 3,
  cals,
  protein,
  carbs: 200,
  fat: 60
});

describe('NutritionReviewCard', () => {
  it('shows a compact summary row and keeps the dialog closed until asked', () => {
    const days = [
      day(DATES[0], 2000),
      day(DATES[1], 1950),
      day(DATES[2], 2050),
      day(DATES[3], 2000)
    ];
    render(<NutritionReviewCard days={days} targets={TARGETS} today={TODAY} />);

    expect(screen.getByTestId('nutrition-review-card')).toBeInTheDocument();
    expect(screen.getByTestId('nr-summary')).toHaveTextContent('4/7 logged · 4 on target');
    expect(screen.getByTestId('nr-open')).toHaveAttribute('aria-haspopup', 'dialog');
    expect(screen.queryByTestId('nr-dialog')).not.toBeInTheDocument();
  });

  it('opens a seven-day breakdown with honest averages, target hits and one focus', async () => {
    const user = userEvent.setup();
    const days = [
      day(DATES[0], 2000, 150),
      day(DATES[1], 2000, 150),
      day(DATES[2], 2400, 90),
      day(DATES[3], 2400, 90)
    ];
    const { container } = render(<NutritionReviewCard days={days} targets={TARGETS} today={TODAY} />);

    await user.click(screen.getByTestId('nr-open'));

    const dialog = screen.getByTestId('nr-dialog');
    expect(dialog).toHaveAttribute('role', 'dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('nr-summary')).toHaveTextContent('4/7 logged · 2 on target');

    // Seven columns, in chronological order, with gaps left empty.
    const chart = screen.getByTestId('nr-chart');
    expect(within(chart).getAllByTitle(/2026-12-/)).toHaveLength(7);
    expect(screen.getByTestId(`nr-day-${DATES[0]}`)).toHaveAttribute('data-status', 'on');
    expect(screen.getByTestId(`nr-day-${DATES[2]}`)).toHaveAttribute('data-status', 'over');
    expect(screen.getByTestId(`nr-day-${DATES[6]}`)).toHaveAttribute('data-status', 'none');
    expect(screen.getByTestId(`nr-day-${DATES[6]}`)).toHaveTextContent('—');

    // Protein hit / miss colouring follows the 90% floor.
    expect(screen.getByTestId(`nr-pro-${DATES[0]}`)).toHaveClass('hit');
    expect(screen.getByTestId(`nr-pro-${DATES[2]}`)).toHaveClass('miss');

    // A 2,000 kcal day reaches 2/3 of a chart scaled to 1.5x the 2,000 target.
    const fill = screen.getByTestId(`nr-day-${DATES[0]}`).querySelector('.nr-fill');
    expect(fill.style.height).toBe('67%');
    expect(container.querySelectorAll('.nr-target-line')).toHaveLength(4);

    // Averages use only the four logged days: (2000+2000+2400+2400)/4 = 2200, (150+150+90+90)/4 = 120.
    expect(screen.getByTestId('nr-stat-logged')).toHaveTextContent('4/7');
    expect(screen.getByTestId('nr-stat-cals')).toHaveTextContent('2,200');
    expect(screen.getByTestId('nr-stat-cals')).toHaveTextContent('vs 2,000 target');
    expect(screen.getByTestId('nr-stat-protein')).toHaveTextContent('120 g');
    expect(screen.getByTestId('nr-stat-protein')).toHaveTextContent('hit 2/4');
    expect(screen.getByTestId('nr-stat-ontarget')).toHaveTextContent('2/4');

    const focus = screen.getByTestId('nr-focus');
    expect(focus).toHaveAttribute('data-focus', 'protein');
    expect(focus).toHaveTextContent(/Protein fell short/);
    expect(focus).toHaveTextContent(/30–40 g protein source/);
    expect(screen.getByText(/Averages use logged days only/i)).toBeInTheDocument();
  });

  it('caps very high days at full bar height instead of overflowing the chart', async () => {
    const user = userEvent.setup();
    const days = [day(DATES[0], 9000), day(DATES[1], 500), day(DATES[2], 2000), day(DATES[3], 2000)];
    render(<NutritionReviewCard days={days} targets={TARGETS} today={TODAY} />);

    await user.click(screen.getByTestId('nr-open'));
    expect(screen.getByTestId(`nr-day-${DATES[0]}`).querySelector('.nr-fill').style.height).toBe('100%');
    expect(screen.getByTestId(`nr-day-${DATES[1]}`).querySelector('.nr-fill').style.height).toBe('17%');
  });

  it('keeps the empty state honest when no day has a log', async () => {
    const user = userEvent.setup();
    render(<NutritionReviewCard days={[]} targets={TARGETS} today={TODAY} />);

    expect(screen.getByTestId('nr-summary')).toHaveTextContent('No days logged yet');
    await user.click(screen.getByTestId('nr-open'));

    expect(screen.getByTestId('nr-stat-cals')).toHaveTextContent('—');
    expect(screen.getByTestId('nr-stat-protein')).toHaveTextContent('—');
    expect(screen.getByTestId('nr-focus')).toHaveAttribute('data-focus', 'start');
    expect(screen.getByTestId('nr-focus')).toHaveTextContent(/No meals logged yet/);
  });

  it('closes with the close button, Escape and a backdrop click', async () => {
    const user = userEvent.setup();
    render(<NutritionReviewCard days={[]} targets={TARGETS} today={TODAY} />);

    await user.click(screen.getByTestId('nr-open'));
    await user.click(screen.getByTestId('nr-close'));
    expect(screen.queryByTestId('nr-dialog')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('nr-open'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('nr-dialog')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('nr-open'));
    await user.click(screen.getByTestId('nr-backdrop'));
    expect(screen.queryByTestId('nr-dialog')).not.toBeInTheDocument();
  });

  it('does not close when clicking inside the dialog', async () => {
    const user = userEvent.setup();
    render(<NutritionReviewCard days={[]} targets={TARGETS} today={TODAY} />);

    await user.click(screen.getByTestId('nr-open'));
    await user.click(screen.getByTestId('nr-dialog'));
    expect(screen.getByTestId('nr-dialog')).toBeInTheDocument();
  });
});
