import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  READINESS_STORAGE_KEY,
  RESTING_HR_STORAGE_KEY,
  getReadiness,
  getReadinessBand,
  getRestingHrBaseline,
  loadReadinessHistory,
  loadRestingHr,
  median,
  parseRestingHr,
  parseSleepHours,
  recordRestingHr,
  saveReadiness,
  saveReadinessScore,
  summarizeReadinessHistory
} from '../utils/readiness';

const component = (result, id) => result.components.find(item => item.id === id);

beforeEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe('readiness parsing', () => {
  it('reads decimal, hour+minute and minute sleep formats', () => {
    expect(parseSleepHours(7.5)).toBe(7.5);
    expect(parseSleepHours('7.5')).toBe(7.5);
    expect(parseSleepHours('7h 30m')).toBe(7.5);
    expect(parseSleepHours('7 h')).toBe(7);
    expect(parseSleepHours('450 min')).toBe(7.5);
  });

  it('refuses nonsense sleep values instead of guessing', () => {
    expect(parseSleepHours('')).toBeNull();
    expect(parseSleepHours(null)).toBeNull();
    expect(parseSleepHours('slept badly')).toBeNull();
    expect(parseSleepHours(0)).toBeNull();
    expect(parseSleepHours(30)).toBeNull();
  });

  it('reads resting heart rate and rejects impossible numbers', () => {
    expect(parseRestingHr(54)).toBe(54);
    expect(parseRestingHr('54 bpm')).toBe(54);
    expect(parseRestingHr('54.4')).toBe(54);
    expect(parseRestingHr('')).toBeNull();
    expect(parseRestingHr(300)).toBeNull();
    expect(parseRestingHr(4)).toBeNull();
  });

  it('takes the median of an even and an odd list', () => {
    expect(median([50, 54, 60])).toBe(54);
    expect(median([50, 54])).toBe(52);
    expect(median([])).toBeNull();
    expect(median([null, 52, undefined, 58])).toBe(55);
  });
});

describe('getReadiness scoring', () => {
  it('enters the primed band when sleep, heart rate and load all line up', () => {
    const result = getReadiness({
      sleepHours: 8.5,
      restingHr: 50,
      restingHrBaseline: 54,
      trainingLoad: { ratio: 1.0, consecutiveDays: 3 }
    });

    expect(result.score).toBe(100);
    expect(result.band.id).toBe('primed');
    expect(result.confidence).toBe('high');
    expect(result.action.type).toBe('push');
    expect(result.presentIds).toEqual(['sleep', 'hr', 'load']);
    expect(result.missingIds).toEqual([]);
  });

  it('treats a short night, an elevated heart rate and a load spike as caution', () => {
    const result = getReadiness({
      sleepHours: 6,
      restingHr: 60,
      restingHrBaseline: 54,
      trainingLoad: { ratio: 1.4 }
    });

    expect(result.score).toBe(54);
    expect(result.band.id).toBe('caution');
    expect(result.action.type).toBe('trim');
    expect(component(result, 'sleep').points).toBe(30);
    expect(component(result, 'hr').points).toBe(12);
    expect(component(result, 'load').points).toBe(12);
    expect(result.action.text).toMatch(/first two lifts/i);
  });

  it('asks for recovery only when two or more signals agree', () => {
    const result = getReadiness({
      sleepHours: 5,
      restingHr: 64,
      restingHrBaseline: 54,
      trainingLoad: { ratio: 1.8 }
    });

    expect(result.score).toBe(22);
    expect(result.band.id).toBe('recover');
    expect(result.action.type).toBe('recover');
  });

  it('never lets one signal claim peak readiness', () => {
    const result = getReadiness({ sleepHours: 8.5 });

    expect(result.score).toBe(100);
    expect(result.presentIds).toEqual(['sleep']);
    expect(result.confidence).toBe('low');
    expect(result.band.id).toBe('ready');
    expect(result.action.type).toBe('provisional');
  });

  it('never turns a single bad night into a rest day', () => {
    const result = getReadiness({ sleepHours: 4 });

    expect(result.score).toBe(16);
    expect(result.band.id).toBe('caution');
    expect(result.action.type).toBe('provisional');
    expect(result.action.text).toMatch(/check again tomorrow/i);
  });

  it('reports no score at all when every signal is missing', () => {
    const result = getReadiness({});

    expect(result.score).toBeNull();
    expect(result.band.id).toBe('unknown');
    expect(result.confidence).toBe('none');
    expect(result.action.type).toBe('connect');
    expect(result.missingIds).toEqual(['sleep', 'hr', 'load']);
    expect(result.drag).toBeNull();
  });

  it('keeps a resting heart rate but refuses to grade it without a baseline', () => {
    const result = getReadiness({ sleepHours: 7, restingHr: 55 });

    expect(component(result, 'hr').state).toBe('missing');
    expect(component(result, 'hr').valueLabel).toBe('55 bpm');
    expect(component(result, 'hr').note).toMatch(/baseline needs a few days/i);
    expect(result.presentIds).toEqual(['sleep']);
  });

  it('prefers HRV over resting heart rate when the wearable shares it', () => {
    const result = getReadiness({
      sleepHours: 7.5,
      restingHr: 70,
      restingHrBaseline: 54,
      hrvMs: 68,
      hrvBaseline: 60,
      trainingLoad: { ratio: 1.0 }
    });

    const hr = component(result, 'hr');
    expect(hr.label).toBe('HRV');
    expect(hr.source).toBe('hrv');
    expect(hr.points).toBe(30);
    expect(hr.note).toMatch(/113% of your baseline variability/);
  });

  it('caps load credit after six straight training days', () => {
    const capped = getReadiness({
      sleepHours: 8.5,
      restingHr: 54,
      restingHrBaseline: 54,
      trainingLoad: { ratio: 1.0, consecutiveDays: 6 }
    });

    expect(component(capped, 'load').points).toBe(12);
    expect(component(capped, 'load').note).toMatch(/6 training days in a row/);
  });

  it('names the signal that cost the most points', () => {
    const result = getReadiness({
      sleepHours: 5,
      restingHr: 54,
      restingHrBaseline: 54,
      trainingLoad: { ratio: 1.0 }
    });

    expect(result.drag.id).toBe('sleep');
    expect(result.drag.lost).toBe(34);
    expect(result.drag.text).toBe('Biggest drag: Sleep, 34 points short of its 50.');
  });

  it('maps scores to bands at the boundaries', () => {
    expect(getReadinessBand(80).id).toBe('primed');
    expect(getReadinessBand(79).id).toBe('ready');
    expect(getReadinessBand(65).id).toBe('ready');
    expect(getReadinessBand(64).id).toBe('caution');
    expect(getReadinessBand(50).id).toBe('caution');
    expect(getReadinessBand(49).id).toBe('recover');
    expect(getReadinessBand(null).id).toBe('unknown');
  });
});

describe('resting heart rate baseline', () => {
  const day = (offset) => {
    const date = new Date('2026-12-10T09:00:00');
    date.setDate(date.getDate() + offset);
    return date;
  };

  it('stores one reading per day and ignores invalid ones', () => {
    const today = day(0);
    recordRestingHr(54, { today });
    const readings = recordRestingHr(56, { today });
    recordRestingHr('nonsense', { today });

    expect(readings).toHaveLength(1);
    expect(readings[0].bpm).toBe(56);
    expect(loadRestingHr()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(RESTING_HR_STORAGE_KEY))).toHaveLength(1);
  });

  it('needs three prior readings before it grades today', () => {
    const today = day(0);
    recordRestingHr(54, { today: day(-3) });
    recordRestingHr(56, { today: day(-2) });
    const two = getRestingHrBaseline(loadRestingHr(), { today });
    expect(two.ready).toBe(false);
    expect(two.baseline).toBe(55);

    recordRestingHr(58, { today: day(-1) });
    const three = getRestingHrBaseline(loadRestingHr(), { today });
    expect(three.ready).toBe(true);
    expect(three.samples).toBe(3);
    expect(three.baseline).toBe(56);
  });

  it('leaves today out of its own baseline', () => {
    const today = day(0);
    recordRestingHr(50, { today: day(-2) });
    recordRestingHr(50, { today: day(-1) });
    recordRestingHr(80, { today });
    const baseline = getRestingHrBaseline(loadRestingHr(), { today });

    expect(baseline.baseline).toBe(50);
    expect(baseline.samples).toBe(2);
  });
});

describe('readiness history', () => {
  const today = new Date('2026-12-10T09:00:00');

  it('replaces a score saved earlier the same day', () => {
    saveReadiness({ score: 40, band: { id: 'recover' }, presentIds: ['sleep'] }, { today });
    const history = saveReadinessScore(78, 'ready', ['sleep', 'hr'], { today });

    expect(history).toHaveLength(1);
    expect(history[0].score).toBe(78);
    expect(history[0].band).toBe('ready');
    expect(history[0].signals).toEqual(['sleep', 'hr']);
  });

  it('refuses to save a missing score', () => {
    saveReadiness({ score: null }, { today });
    saveReadinessScore(Number.NaN, 'unknown');
    expect(loadReadinessHistory()).toEqual([]);
  });

  it('keeps the strip at seven days with honest gaps', () => {
    saveReadinessScore(70, 'ready', ['sleep', 'hr'], { today: new Date('2026-12-10T09:00:00') });
    saveReadinessScore(60, 'caution', ['sleep'], { today: new Date('2026-12-08T09:00:00') });
    const summary = summarizeReadinessHistory(loadReadinessHistory(), { today });

    expect(summary.days).toHaveLength(7);
    expect(summary.days[6].date).toBe('2026-12-10');
    expect(summary.days[6].score).toBe(70);
    expect(summary.days[5].score).toBeNull();
    expect(summary.days[4].score).toBe(60);
    expect(summary.daysLogged).toBe(2);
    expect(summary.average).toBe(65);
  });

  it('calls a rising week a rising week', () => {
    saveReadinessScore(50, 'caution', ['sleep'], { today: new Date('2026-12-07T09:00:00') });
    saveReadinessScore(55, 'caution', ['sleep'], { today: new Date('2026-12-08T09:00:00') });
    saveReadinessScore(72, 'ready', ['sleep', 'hr'], { today: new Date('2026-12-09T09:00:00') });
    saveReadinessScore(80, 'primed', ['sleep', 'hr', 'load'], { today });

    const summary = summarizeReadinessHistory(loadReadinessHistory(), { today });
    expect(summary.trend).toBe('up');
    expect(summary.delta).toBeGreaterThan(0);
  });

  it('says nothing about a trend on a single score', () => {
    saveReadinessScore(70, 'ready', ['sleep'], { today });
    const summary = summarizeReadinessHistory(loadReadinessHistory(), { today });
    expect(summary.trend).toBe('none');
    expect(summary.delta).toBeNull();
    expect(summary.daysLogged).toBe(1);
  });

  it('survives a corrupted storage entry', () => {
    localStorage.setItem(READINESS_STORAGE_KEY, '{not json');
    expect(loadReadinessHistory()).toEqual([]);
  });
});
