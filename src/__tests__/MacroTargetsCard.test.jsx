import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MacroTargetsCard from '../components/Dashboard/MacroTargetsCard';
import { MACRO_STORAGE_KEY, loadMacroTargets, saveMacroTargets } from '../utils/macros';

const suggested = {
  calories: 2400,
  protein: 180,
  carbs: 300,
  fat: 67,
  source: 'recommended',
  presetId: null,
  presetLabel: null
};

const custom = {
  calories: 2300,
  protein: 200,
  carbs: 210,
  fat: 70,
  source: 'custom',
  presetId: 'high-protein',
  presetLabel: 'High protein'
};

const totals = { cals: 1500, protein: 110, carbs: 140, fat: 45 };

beforeEach(() => {
  localStorage.clear();
});

describe('MacroTargetsCard — suggested targets', () => {
  it('shows today against each target with what is left', () => {
    render(<MacroTargetsCard targets={suggested} totals={totals} isPro />);

    expect(screen.getByTestId('macro-targets-card')).toHaveAttribute('data-source', 'recommended');
    expect(screen.getByTestId('mt-source')).toHaveTextContent('Suggested from your weight and goal');

    const protein = screen.getByTestId('mt-row-protein');
    expect(within(protein).getByText('110')).toBeInTheDocument();
    expect(within(protein).getByText(/\/ 180 g/)).toBeInTheDocument();
    expect(screen.getByTestId('mt-left-protein')).toHaveTextContent('70 left');
    expect(screen.getByTestId('mt-left-kcal')).toHaveTextContent('900 left');
    expect(screen.getByTestId('mt-row-carbs')).toHaveAttribute('data-over', 'false');
  });

  it('marks a target that is already passed', () => {
    render(
      <MacroTargetsCard
        targets={suggested}
        totals={{ cals: 2600, protein: 190, carbs: 140, fat: 45 }}
        isPro
      />
    );

    const kcal = screen.getByTestId('mt-row-kcal');
    expect(kcal).toHaveAttribute('data-over', 'true');
    expect(screen.getByTestId('mt-left-kcal')).toHaveTextContent('200 over');
  });

  it('states the split, the per-meal protein anchor and the servings still owed', () => {
    render(<MacroTargetsCard targets={suggested} totals={totals} isPro />);

    expect(screen.getByTestId('mt-split')).toHaveTextContent('2,523 kcal across a 28/48/24 protein/carb/fat split');
    expect(screen.getByTestId('mt-anchor')).toHaveTextContent('About 45 g of protein at each of 4 meals.');
    expect(screen.getByTestId('mt-protein-left')).toHaveTextContent('70 g of protein left, about 3 × 30 g servings.');
  });

  it('drops the leftover line once protein is covered', () => {
    render(
      <MacroTargetsCard targets={suggested} totals={{ ...totals, protein: 185 }} isPro />
    );
    expect(screen.queryByTestId('mt-protein-left')).toBeNull();
  });
});

describe('MacroTargetsCard — Pro editing', () => {
  it('opens the editor with the current targets and applies a preset', async () => {
    const user = userEvent.setup();
    render(<MacroTargetsCard targets={suggested} totals={totals} isPro />);

    await user.click(screen.getByTestId('mt-edit'));
    expect(screen.getByTestId('mt-form')).toBeInTheDocument();
    expect(screen.getByTestId('mt-input-protein')).toHaveValue(180);

    await user.click(screen.getByTestId('mt-preset-lower-carb'));
    expect(screen.getByTestId('mt-input-protein')).toHaveValue(240);
    expect(screen.getByTestId('mt-preset-lower-carb')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('mt-draft-kcal')).toHaveTextContent('Macros total');
  });

  it('saves custom grams and tells the parent', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MacroTargetsCard targets={suggested} totals={totals} isPro onChange={onChange} />);

    await user.click(screen.getByTestId('mt-edit'));
    const protein = screen.getByTestId('mt-input-protein');
    await user.clear(protein);
    await user.type(protein, '220');
    await user.click(screen.getByTestId('mt-save'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('mt-saved')).toHaveTextContent('Custom targets saved.');
    expect(screen.queryByTestId('mt-form')).toBeNull();

    const saved = loadMacroTargets();
    expect(saved).toMatchObject({ calories: 2400, protein: 220, carbs: 300, fat: 67 });
    expect(localStorage.getItem(MACRO_STORAGE_KEY)).toBeTruthy();
  });

  it('validates before saving and keeps the editor open', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MacroTargetsCard targets={suggested} totals={totals} isPro onChange={onChange} />);

    await user.click(screen.getByTestId('mt-edit'));
    const fat = screen.getByTestId('mt-input-fat');
    await user.clear(fat);

    expect(screen.getByTestId('mt-error-fat')).toHaveTextContent('Enter a number for Fat.');
    expect(screen.getByTestId('mt-save')).toBeDisabled();
    expect(screen.getByTestId('mt-input-fat')).toHaveAttribute('aria-invalid', 'true');

    await user.click(screen.getByTestId('mt-save'));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('mt-form')).toBeInTheDocument();
  });

  it('warns, but still saves, when the macros miss the calorie target', async () => {
    const user = userEvent.setup();
    render(<MacroTargetsCard targets={suggested} totals={totals} isPro />);

    await user.click(screen.getByTestId('mt-edit'));
    const carbs = screen.getByTestId('mt-input-carbs');
    await user.clear(carbs);
    await user.type(carbs, '420');

    expect(screen.getByTestId('mt-warning-drift')).toHaveTextContent('above the 2,400 kcal target');
    expect(screen.getByTestId('mt-save')).toBeEnabled();

    await user.click(screen.getByTestId('mt-save'));
    expect(screen.getByTestId('mt-saved')).toBeInTheDocument();
  });

  it('cancels without writing anything', async () => {
    const user = userEvent.setup();
    render(<MacroTargetsCard targets={suggested} totals={totals} isPro />);

    await user.click(screen.getByTestId('mt-edit'));
    await user.click(screen.getByTestId('mt-cancel'));

    expect(screen.queryByTestId('mt-form')).toBeNull();
    expect(localStorage.getItem(MACRO_STORAGE_KEY)).toBeNull();
  });
});

describe('MacroTargetsCard — custom and free states', () => {
  it('labels a saved custom split and lets the athlete go back to the suggestion', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    saveMacroTargets(custom);
    render(<MacroTargetsCard targets={custom} totals={totals} isPro onChange={onChange} />);

    expect(screen.getByTestId('mt-source')).toHaveAttribute('data-custom', 'true');
    expect(screen.getByTestId('mt-source')).toHaveTextContent('Custom · High protein');

    await user.click(screen.getByTestId('mt-reset'));
    expect(onChange).toHaveBeenCalledWith(null);
    expect(screen.getByTestId('mt-saved')).toHaveTextContent('Back to the suggested targets.');
    expect(loadMacroTargets()).toBeNull();
  });

  it('keeps a free athlete on the suggestion and opens the Pro offer instead of the editor', async () => {
    const user = userEvent.setup();
    const onUpgrade = vi.fn();
    render(
      <MacroTargetsCard targets={suggested} totals={totals} isPro={false} onUpgrade={onUpgrade} />
    );

    expect(screen.getByTestId('mt-lock-note')).toHaveTextContent('Exact grams are part of Pro');
    await user.click(screen.getByTestId('mt-lock'));

    expect(onUpgrade).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('mt-form')).toBeNull();
  });

  it('offers the Pro path from the lock note as well', async () => {
    const user = userEvent.setup();
    const onUpgrade = vi.fn();
    render(
      <MacroTargetsCard targets={suggested} totals={totals} isPro={false} onUpgrade={onUpgrade} />
    );

    await user.click(screen.getByRole('button', { name: 'See Pro' }));
    expect(onUpgrade).toHaveBeenCalledTimes(1);
  });
});
