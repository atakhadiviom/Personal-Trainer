import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import CalorieTrackerPage from '../components/Dashboard/CalorieTrackerPage';
import { saveMacroTargets } from '../utils/macros';

vi.mock('../firebase', () => ({
  auth: { currentUser: { uid: '123' } },
  db: {},
  aiInstance: {}
}));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn(() => Promise.resolve({ exists: () => false })),
  setDoc: vi.fn()
}));

vi.mock('../utils/aiModel', () => ({
  getAIModel: vi.fn(() => ({ generateContent: vi.fn() }))
}));

vi.mock('../utils/googleFitService', () => ({
  getToken: vi.fn(() => null),
  getSteps: vi.fn(),
  getCaloriesBurned: vi.fn(),
  getWeeklyAverageCalories: vi.fn(() => Promise.resolve(null))
}));

const PRO_KEY = 'novafit_pro_status';
const custom = { calories: 2300, protein: 200, carbs: 210, fat: 70, presetId: 'high-protein' };

const activatePro = () => {
  localStorage.setItem(PRO_KEY, JSON.stringify({ status: 'active', cycle: 'monthly' }));
};

beforeEach(() => {
  localStorage.clear();
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

describe('CalorieTrackerPage — macro targets', () => {
  it('draws the rings against the suggested targets when nothing custom is saved', () => {
    render(<CalorieTrackerPage formData={{ weight: '90', goal: 'muscle' }} />);

    expect(screen.getByTestId('macro-targets-card')).toHaveAttribute('data-source', 'recommended');
    expect(screen.getByTestId('mt-source')).toHaveTextContent('Suggested from your weight and goal');
    // 90 kg x 30 = 2,700 kcal and 180 g protein.
    expect(screen.getByText('/ 2700kcal')).toBeInTheDocument();
    expect(screen.getByText('/ 180g')).toBeInTheDocument();
  });

  it('switches the rings to saved custom grams for a Pro athlete', () => {
    activatePro();
    saveMacroTargets(custom);
    render(<CalorieTrackerPage formData={{ weight: '90', goal: 'muscle' }} />);

    expect(screen.getByTestId('macro-targets-card')).toHaveAttribute('data-source', 'custom');
    expect(screen.getByTestId('mt-source')).toHaveTextContent('Custom · High protein');
    expect(screen.getByText('/ 2300kcal')).toBeInTheDocument();
    expect(screen.getByText('/ 200g')).toBeInTheDocument();
    expect(screen.getByText('/ 210g')).toBeInTheDocument();
  });

  it('ignores saved custom grams once Pro has lapsed', () => {
    saveMacroTargets(custom);
    render(<CalorieTrackerPage formData={{ weight: '90', goal: 'muscle' }} />);

    expect(screen.getByTestId('macro-targets-card')).toHaveAttribute('data-source', 'recommended');
    expect(screen.getByText('/ 2700kcal')).toBeInTheDocument();
    expect(screen.getByTestId('mt-lock')).toBeInTheDocument();
  });
});
