import React, { useState, useEffect, useMemo, useRef } from 'react';
import Icon from '../Layout/Icon';
import { createPortal } from 'react-dom';
import { auth, db } from '../../firebase';
import ExerciseRow from './ExerciseRow';
import RestTimer from './RestTimer';
import ShareModal from './ShareModal';
import CoachAudioSummary from './CoachAudioSummary';
import StreakCard from './StreakCard';
import PRCard from './PRCard';
import WorkoutHistoryCard from './WorkoutHistoryCard';
import TrainingLoadCard from './TrainingLoadCard';
import MuscleVolumeCard from './MuscleVolumeCard';
import SessionBudgetCard from './SessionBudgetCard';
import CalendarExportCard from './CalendarExportCard';
import InjuryGuardCard from './InjuryGuardCard';
import { applyInjurySwap, normalizeAreas } from '../../utils/injuryGuard';
import StrengthStandardsCard from './StrengthStandardsCard';
import MilestoneLogCard from './MilestoneLogCard';
import DeloadCard from './DeloadCard';
import WorkoutSession from './WorkoutSession';
import AdherenceCard from './AdherenceCard';
import ReadinessCard from './ReadinessCard';
import { generateCoachScript } from '../../utils/coachVoice';
import { loadActivityLog, saveActivityLog, recordWorkout, mergeActivityLogs, toDateKey } from '../../utils/streaks';
import {
  loadSetLog,
  saveSetLog,
  logSet,
  mergeSetLogs,
  isNewPersonalRecord,
  getPersonalRecord,
  getLastSessionSets,
  formatKg
} from '../../utils/progressiveOverload';
import Toast from '../Layout/Toast';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { getAIModel } from '../../utils/aiModel';
import * as googleFit from '../../utils/googleFitService';
import { getSafeYoutubeUrl } from '../../utils/url';
import { getDailyTargets } from '../../utils/macros';
import { isProSubscriber } from '../../utils/subscription';
import { loadActiveSession, sessionProgress } from '../../utils/workoutSession';
import { getLoadStep } from '../../utils/loadSteps';
import { getAcuteChronicLoad } from '../../utils/trainingLoad';
import {
  getRestingHrBaseline,
  loadRestingHr,
  recordRestingHr
} from '../../utils/readiness';
import {
  buildDeloadSchedule,
  loadDeloadState,
  saveDeloadState,
  clearDeloadState,
  saveDeloadSnapshot,
  loadDeloadSnapshot,
  clearDeloadSnapshot
} from '../../utils/deloadWeek';

const MyPlan = ({ formData, aiPlan }) => {
  const [selectedWeek, setSelectedWeek] = useState(1);
  const [completedExercises, setCompletedExercises] = useState({});
  const [activityLog, setActivityLog] = useState(loadActivityLog);
  const [setLog, setSetLog] = useState(loadSetLog);
  const [weeklyPlans, setWeeklyPlans] = useState({});
  const [swapping, setSwapping] = useState(null);
  const [localPlan, setLocalPlan] = useState(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [activeTimer, setActiveTimer] = useState(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showCheckin, setShowCheckin] = useState(false);
  const [sessionLaunch, setSessionLaunch] = useState(null);
  const [resumeSession, setResumeSession] = useState(() => loadActiveSession());
  const [showCoachAudio, setShowCoachAudio] = useState(false);
  const [coachDebriefData, setCoachDebriefData] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [sleepData, setSleepData] = useState(null);
  const [restingHr, setRestingHr] = useState(null);
  const [hrBaseline, setHrBaseline] = useState(null);
  const [fitSteps, setFitSteps] = useState(null);
  const [fitCalsBurned, setFitCalsBurned] = useState(null);
  const [stepAvg7Day, setStepAvg7Day] = useState(null);
  const [nudgeDismissed, setNudgeDismissed] = useState(!!sessionStorage.getItem('gfit_nudge_dismissed'));
  const [heartRateForCheckin, setHeartRateForCheckin] = useState(null);
  const [sleepHistoryForCheckin, setSleepHistoryForCheckin] = useState([]);
  const [deloadStates, setDeloadStates] = useState(() => {
    const states = {};
    for (let w = 1; w <= 12; w += 1) states[w] = loadDeloadState(w);
    return states;
  });
  const [checkinData, setCheckinData] = useState({
    currentWeight: formData?.weight || '',
    weekRating: 'perfect',
    energyLevel: 3,
    newPain: '',
    notes: ''
  });

  const errorTimeoutRef = useRef(null);
  const isDirtyRef = useRef(false);

  // Adherence scorecard targets read the same custom/suggested macros as the Calorie
  // tab, so the two screens can never quote different daily budgets.
  const weightKg = parseInt(formData?.weight, 10) || 75;
  const dailyTargets = useMemo(
    () => getDailyTargets({ weightKg, goal: formData?.goal, isPro: isProSubscriber() }),
    [weightKg, formData?.goal]
  );
  const targetCals = dailyTargets.calories;
  const proteinTarget = dailyTargets.protein;
  const injuryAreas = useMemo(
    () => normalizeAreas(formData?.injuryAreas),
    [formData?.injuryAreas]
  );

  // Readiness needs today's acute:chronic ratio; recompute only when a set is logged.
  const loadSummary = useMemo(() => getAcuteChronicLoad(setLog), [setLog]);

  const displayError = (msg) => {
    setError(msg);
    if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current);
    errorTimeoutRef.current = setTimeout(() => setError(''), 5000);
  };

  // Sync from prop during render (avoids an extra effect-driven render)
  const [syncedPlan, setSyncedPlan] = useState(null);
  if (syncedPlan !== aiPlan) {
    setSyncedPlan(aiPlan);
    setLocalPlan(aiPlan);
  }

  useEffect(() => {
    const fetchHealthData = async () => {
      if (!googleFit.getToken()) return;
      try {
        // Sleep + resting heart rate. The readiness card grades them; this effect only
        // collects today's numbers and keeps a dated resting-HR baseline on the device.
        const hrs = await googleFit.getSleep();
        if (hrs) setSleepData(hrs);
        const rhr = await googleFit.getRestingHeartRate();
        if (rhr) {
          const readings = recordRestingHr(rhr);
          const baseline = getRestingHrBaseline(readings);
          setRestingHr(Number(rhr));
          setHrBaseline(baseline.ready ? baseline.baseline : null);
        } else {
          const stored = loadRestingHr();
          const baseline = getRestingHrBaseline(stored);
          setHrBaseline(baseline.ready ? baseline.baseline : null);
        }
        // Steps + calories for progress pills
        const [steps, cals, avg] = await Promise.all([
          googleFit.getSteps(),
          googleFit.getCaloriesBurned(),
          googleFit.get7DayStepAverage()
        ]);
        if (steps != null) setFitSteps(steps);
        if (cals != null) setFitCalsBurned(cals);
        if (avg != null) setStepAvg7Day(avg);
      } catch (e) { console.warn('Health data fetch error:', e); }
    };
    fetchHealthData();
  }, []);

  useEffect(() => {
    const load = async () => {
      // Instant offline hydration from cache
      try {
        const cachedComp = localStorage.getItem('novafit_cached_completed');
        if (cachedComp && !isDirtyRef.current) {
          const parsed = JSON.parse(cachedComp);
          if (parsed && typeof parsed === 'object') setCompletedExercises(parsed);
        }
        const cachedPlans = localStorage.getItem('novafit_cached_weekly_plans');
        if (cachedPlans) {
          const parsed = JSON.parse(cachedPlans);
          if (parsed && typeof parsed === 'object') setWeeklyPlans(parsed);
        }
      } catch { /* ignore localStorage unavailable */ }
      const user = auth.currentUser;
      if (!user) return;
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (snap.exists()) {
          const data = snap.data();
          const loadedCompleted = data.completedExercises || {};
          const loadedWeeklyPlans = data.weeklyPlans || {};

          // Only update local state if user hasn't already toggled exercises since mount
          if (!isDirtyRef.current && data.completedExercises) setCompletedExercises(loadedCompleted);
          if (data.weeklyPlans) setWeeklyPlans(loadedWeeklyPlans);
          if (data.activityLog) setActivityLog(prev => mergeActivityLogs(prev, data.activityLog));
          if (data.setLog) setSetLog(prev => mergeSetLogs(prev, data.setLog));
          if (data.formData?.weight) setCheckinData(prev => ({ ...prev, currentWeight: data.formData.weight }));

          // Cache to localStorage for offline access
          try {
            localStorage.setItem('novafit_cached_completed', JSON.stringify(loadedCompleted));
            localStorage.setItem('novafit_cached_weekly_plans', JSON.stringify(loadedWeeklyPlans));
          } catch { /* ignore */ }

          // Auto-jump to the first incomplete week that has a schedule.
          // Use aiPlan prop directly — localPlan state is null at this point
          // because setLocalPlan(aiPlan) hasn't committed yet on first render.
          console.debug('[NovaFit resume] aiPlan available:', !!aiPlan);
          console.debug('[NovaFit resume] loadedWeeklyPlans keys:', Object.keys(loadedWeeklyPlans));
          console.debug('[NovaFit resume] loadedCompleted keys count:', Object.keys(loadedCompleted).length);
          const getSchedule = (week) => {
            if (!aiPlan) return null;
            if (week === 1) return aiPlan.workout.schedule;
            return loadedWeeklyPlans[String(week)]?.schedule || null;
          };
          const checkComplete = (week, schedule, completed) => {
            if (!schedule) return false;
            return schedule.every((day) =>
              day.exercises.every((_, exIdx) => {
                const key = `w${week}_${day.id}_${exIdx}`;
                const oldKey = week === 1 ? `${day.id}_${exIdx}` : null;
                return completed[key] === true || (oldKey && completed[oldKey] === true);
              })
            );
          };
          let resumeWeek = 1;
          for (let w = 1; w <= 12; w++) {
            const s = getSchedule(w);
            // Skip weeks with no schedule (not yet unlocked)
            if (!s) continue;
            const done = checkComplete(w, s, loadedCompleted);
            console.debug(`[NovaFit resume] week ${w}: hasSchedule=true, complete=${done}`);
            if (!done) {
              resumeWeek = w;
              break;
            }
            // This week has a schedule and is complete — continue to find next
            // If we reach week 12 and it's done, stay there
            if (w === 12) resumeWeek = 12;
          }
          console.debug('[NovaFit resume] → jumping to week', resumeWeek);
          setSelectedWeek(resumeWeek);

          // If week 1 already completed before this update (old key format), show check-in automatically
          if (aiPlan && !loadedWeeklyPlans['2']) {
            const schedule = aiPlan.workout.schedule;
            const w1Done = schedule?.every((day) =>
              day.exercises.every((_, exIdx) =>
                loadedCompleted[`w1_${day.id}_${exIdx}`] || loadedCompleted[`${day.id}_${exIdx}`]
              )
            );
            if (w1Done) setTimeout(() => setShowCheckin(true), 800);
          }
        }
      } catch (e) {
        console.error('Could not load user data:', e);
        displayError('Could not load user data.');
      }
    };
    load();
  }, [aiPlan]);

  const getScheduleForWeek = (week) => {
    if (!localPlan) return null;
    if (week === 1) return localPlan.workout.schedule;
    return weeklyPlans[String(week)]?.schedule || null;
  };

  const isWeekComplete = (week, schedule, completed) => {
    if (!schedule) return false;
    return schedule.every((day) =>
      day.exercises.every((_, exIdx) => {
        const key = `w${week}_${day.id}_${exIdx}`;
        const oldKey = week === 1 ? `${day.id}_${exIdx}` : null;
        return completed[key] === true || (oldKey && completed[oldKey] === true);
      })
    );
  };

  const toggleExercise = (dayId, exIdx) => {
    const key = `w${selectedWeek}_${dayId}_${exIdx}`;
    const oldKey = selectedWeek === 1 ? `${dayId}_${exIdx}` : null;
    const wasDone = !!(completedExercises[key] || (oldKey && completedExercises[oldKey]));
    if (!wasDone) {
      const dayLabel = getScheduleForWeek(selectedWeek)?.find(d => d.id === dayId)?.label;
      setActivityLog(prev => recordWorkout(prev, { label: dayLabel }));
    }
    setCompletedExercises(prev => {
      const updated = { ...prev, [key]: !prev[key] };
      isDirtyRef.current = true;
      try {
        localStorage.setItem('novafit_cached_completed', JSON.stringify(updated));
      } catch { /* ignore */ }
      const schedule = getScheduleForWeek(selectedWeek);
      if (!prev[key] && isWeekComplete(selectedWeek, schedule, updated)) {
        const nextExists = getScheduleForWeek(selectedWeek + 1);
        if (!nextExists && selectedWeek < 12) {
          setTimeout(() => setShowCheckin(true), 600);
        }
      }
      return updated;
    });
  };

  const handleLogSet = (exerciseName, weightKg, reps) => {
    const isPR = isNewPersonalRecord(setLog, { exercise: exerciseName, weightKg, reps });
    setSetLog(prev => {
      const next = logSet(prev, { exercise: exerciseName, weightKg, reps });
      saveSetLog(next);
      return next;
    });
    isDirtyRef.current = true;
    setActivityLog(prev => {
      const todayKey = toDateKey(new Date());
      if (prev[todayKey]) return prev;
      const dayLabel = getScheduleForWeek(selectedWeek)?.find(day =>
        day.exercises.some(ex => ex.name === exerciseName)
      )?.label;
      return recordWorkout(prev, { label: dayLabel || 'Strength session' });
    });
    setToast({
      message: isPR
        ? `New PR on ${exerciseName}! ${formatKg(weightKg)} × ${reps} 🔥`
        : `Set logged: ${exerciseName} ${formatKg(weightKg)} × ${reps}.`,
      type: 'success'
    });
  };

  const startSession = (day) => {
    setSessionLaunch({ day, initialSession: null });
    setResumeSession(null);
  };

  const resumeActiveSession = () => {
    if (!resumeSession) return;
    setSessionLaunch({ day: null, initialSession: resumeSession });
  };

  const markDayComplete = (day) => {
    if (!day) return;
    setActivityLog(prev => recordWorkout(prev, { label: day.label }));
    setCompletedExercises(prev => {
      const updated = { ...prev };
      let changed = false;
      day.exercises.forEach((_, exIdx) => {
        const key = `w${selectedWeek}_${day.id}_${exIdx}`;
        if (!updated[key]) {
          updated[key] = true;
          changed = true;
        }
      });
      if (!changed) return prev;
      isDirtyRef.current = true;
      try {
        localStorage.setItem('novafit_cached_completed', JSON.stringify(updated));
      } catch { /* ignore */ }
      const weekSchedule = getScheduleForWeek(selectedWeek);
      if (!getScheduleForWeek(selectedWeek + 1) && selectedWeek < 12
        && isWeekComplete(selectedWeek, weekSchedule, updated)) {
        setTimeout(() => setShowCheckin(true), 600);
      }
      return updated;
    });
  };

  const handleSessionComplete = (summary) => {
    if (!summary) return;
    setResumeSession(null);
    if (summary.complete) {
      const day = (getScheduleForWeek(selectedWeek) || []).find(d => d.id === summary.dayId);
      markDayComplete(day);
      setToast({
        message: `${summary.label || 'Session'} complete — ${summary.sets} sets, ${summary.volumeKg.toLocaleString()} kg moved 💪`,
        type: 'success'
      });
    } else {
      setToast({
        message: `Session saved — ${summary.sets} sets logged. Pick up where you left off anytime.`,
        type: 'success'
      });
    }
  };

  useEffect(() => {
    if (!isDirtyRef.current) return;
    const t = setTimeout(async () => {
      const user = auth.currentUser;
      if (user) {
        try {
          await updateDoc(doc(db, 'users', user.uid), { completedExercises, activityLog, setLog });
          isDirtyRef.current = false;
        } catch (e) { console.warn('Could not save exercise state:', e); }
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [completedExercises, activityLog, setLog]);

  useEffect(() => {
    saveActivityLog(activityLog);
  }, [activityLog]);

  const handleShare = () => {
    setShowShareModal(true);
  };

  const handleSwap = async (dayIdx, exIdx, exName) => {
    const swapKey = `${dayIdx}_${exIdx}`;
    setSwapping(swapKey);
    try {
      const model = getAIModel();
      const prompt = `You are a certified personal trainer. The client wants to swap "${exName}" for an alternative exercise that targets the EXACT same muscle group(s).
Client info: ${formData.fitnessLevel || 'beginner'} level, training in a ${formData.trainingEnv || 'full gym'}.
${formData.injuryAreas?.length > 0 ? `Avoid stressing: ${formData.injuryAreas.join(', ')}` : ''}
Return ONLY this JSON (no markdown):
{"name":"Alternative Exercise Name","sets":3,"reps":"8-12","rest":"90s","weight":"Start: Xkg","guide":"Clear form instructions"}`;
      const result = await model.generateContent(prompt);
      const newEx = JSON.parse(result.response.text().replace(/```json/g, '').replace(/```/g, '').trim());

      const user = auth.currentUser;
      if (selectedWeek === 1) {
        const updatedPlan = JSON.parse(JSON.stringify(localPlan));
        updatedPlan.workout.schedule[dayIdx].exercises[exIdx] = newEx;
        setLocalPlan(updatedPlan);
        if (user) await updateDoc(doc(db, 'users', user.uid), { aiPlan: updatedPlan });
      } else {
        const updatedWeekly = JSON.parse(JSON.stringify(weeklyPlans));
        updatedWeekly[String(selectedWeek)].schedule[dayIdx].exercises[exIdx] = newEx;
        setWeeklyPlans(updatedWeekly);
        if (user) await updateDoc(doc(db, 'users', user.uid), { weeklyPlans: updatedWeekly });
      }
    } catch (err) {
      console.error('AI Swap failed:', err);
      displayError('AI Swap failed.');
    } finally {
      setSwapping(null);
    }
  };

  const persistWeekSchedule = async (week, nextSchedule) => {
    const user = auth.currentUser;
    if (week === 1) {
      const updatedPlan = JSON.parse(JSON.stringify(localPlan));
      updatedPlan.workout = updatedPlan.workout || {};
      updatedPlan.workout.schedule = nextSchedule;
      setLocalPlan(updatedPlan);
      if (user) await updateDoc(doc(db, 'users', user.uid), { aiPlan: updatedPlan });
    } else {
      const updatedWeekly = JSON.parse(JSON.stringify(weeklyPlans));
      const bucket = updatedWeekly[String(week)] || {};
      updatedWeekly[String(week)] = { ...bucket, schedule: nextSchedule };
      setWeeklyPlans(updatedWeekly);
      if (user) await updateDoc(doc(db, 'users', user.uid), { weeklyPlans: updatedWeekly });
    }
  };

  const handleInjurySwap = async ({ dayIndex, exerciseIndex, swap }) => {
    const week = selectedWeek;
    const currentSchedule = getScheduleForWeek(week);
    const oldName = currentSchedule?.[dayIndex]?.exercises?.[exerciseIndex]?.name;
    if (!oldName || !swap?.name) {
      throw new Error('Exercise is no longer in this week.');
    }
    const nextSchedule = applyInjurySwap(currentSchedule, dayIndex, exerciseIndex, swap);
    await persistWeekSchedule(week, nextSchedule);
    setToast({
      message: `${oldName} swapped for ${swap.name}.`,
      type: 'success'
    });
  };

  const handleApplyDeload = async ({ ratio } = {}) => {
    const week = selectedWeek;
    const currentSchedule = getScheduleForWeek(week);
    if (!currentSchedule?.length) {
      displayError('This week has no plan to deload yet.');
      return;
    }
    const result = buildDeloadSchedule(currentSchedule, setLog, { ratio, step: getLoadStep() });
    if (!result.changes.length) {
      displayError('No lifts to adjust this week.');
      return;
    }
    try {
      saveDeloadSnapshot(week, currentSchedule);
      await persistWeekSchedule(week, result.schedule);
      const state = {
        appliedAt: toDateKey(new Date()),
        ratio: result.ratio,
        changes: result.changes.slice(0, 24),
        setsBefore: result.totalSetsBefore,
        setsAfter: result.totalSetsAfter,
        setsDropped: Math.max(0, result.totalSetsBefore - result.totalSetsAfter)
      };
      saveDeloadState(week, state);
      setDeloadStates(prev => ({ ...prev, [week]: state }));
      setToast({
        message: `Deload applied to Week ${week} — ${Math.round(result.ratio * 100)}% loads, ${state.setsDropped} sets removed.`,
        type: 'success'
      });
    } catch (err) {
      console.warn('Could not apply deload:', err);
      displayError('Deload could not be saved. Try again.');
    }
  };

  const handleRevertDeload = async () => {
    const week = selectedWeek;
    const snapshot = loadDeloadSnapshot(week);
    if (!snapshot) {
      displayError('No saved plan to restore for this week.');
      return;
    }
    try {
      await persistWeekSchedule(week, snapshot);
      clearDeloadSnapshot(week);
      clearDeloadState(week);
      setDeloadStates(prev => ({ ...prev, [week]: null }));
      setToast({ message: `Week ${week} restored to the original plan.`, type: 'success' });
    } catch (err) {
      console.warn('Could not revert deload:', err);
      displayError('Could not restore the original plan. Try again.');
    }
  };

  const handleOpenCoachDebrief = (targetWeek = selectedWeek) => {    const checkinWeek = targetWeek > 1 ? targetWeek - 1 : 1;
    let debrief = null;
    try {
      const stored = localStorage.getItem(`novafit_debrief_w${checkinWeek}`);
      if (stored) debrief = JSON.parse(stored);
    } catch (_e) { void _e; }

    if (!debrief) {
      const script = generateCoachScript({
        week: checkinWeek,
        weekRating: 'perfect',
        energyLevel: 4,
        currentWeight: formData?.weight,
        notes: `Focusing on Week ${targetWeek} progression`
      });
      debrief = {
        week: checkinWeek,
        nextWeek: targetWeek,
        checkinData: { weekRating: 'perfect', energyLevel: 4, currentWeight: formData?.weight },
        script
      };
    }
    setCoachDebriefData(debrief);
    setShowCoachAudio(true);
  };

  const generateNextWeek = async () => {
    setIsGenerating(true);
    try {
      const currentSchedule = getScheduleForWeek(selectedWeek);
      if (!currentSchedule?.length) {
        throw new Error('Current week schedule is unavailable.');
      }

      let hrData = heartRateForCheckin;
      let sleepHist = sleepHistoryForCheckin;
      if (googleFit.getToken()) {
        try {
          const [hr, sh] = await Promise.all([googleFit.getHeartRate(), googleFit.getSleepHistory()]);
          if (hr) { hrData = hr; setHeartRateForCheckin(hr); }
          if (sh?.length) { sleepHist = sh.map(d => d.hours); setSleepHistoryForCheckin(sh.map(d => d.hours)); }
        } catch (e) { console.warn('Pre-checkin health fetch:', e); }
      }

      const normalizeExerciseName = (name = '') =>
        name
          .toLowerCase()
          .replace(/\([^)]*\)/g, ' ')
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();

      // Collect ALL exercise names used across every week so far
      const usedEver = new Set([
        ...(localPlan?.workout?.schedule || []).flatMap(d => d.exercises.map(e => e.name)),
        ...Object.values(weeklyPlans).flatMap(wp => (wp.schedule || []).flatMap(d => d.exercises.map(e => e.name)))
      ]);
      const usedEverNormalized = new Set([...usedEver].map(normalizeExerciseName));

      // Full exercise pool per category
      const POOL = {
        push: ['Dumbbell Flat Bench Press','Cable Chest Fly','Pec Deck Machine','Dips (Chest-Leaning)','Smith Machine Incline Press','Low Cable Chest Fly','Dumbbell Shoulder Press','Arnold Press','Lateral Raises (Dumbbell)','Front Raises (Dumbbell)','EZ-Bar Skull Crushers','Overhead Tricep Extension (Cable)','Close-Grip Bench Press','Tricep Dip Machine','Cable Lateral Raise','Seated Dumbbell Press'],
        pull: ['Wide-Grip Assisted Pull-up','Single-Arm Dumbbell Row','T-Bar Row','Bent-Over Barbell Row','High Cable Row (Wide Grip)','Reverse Fly (Pec Deck)','Straight-Arm Pulldown','Incline Dumbbell Curl','Preacher Curl (Machine)','Cable Curl (Straight Bar)','Concentration Curl','Reverse Curl (EZ-Bar)','Chest-Supported Row','Rope Hammer Curl'],
        legs: ['Hack Squat Machine','Bulgarian Split Squat','Smith Machine Squat','Sumo Dumbbell Squat','Step-ups (Dumbbell)','Hip Thrust (Barbell)','Seated Leg Extension Machine','Donkey Calf Raise','Tibialis Raise','Adductor Machine','Abductor Machine','Lying Leg Curl','Single-Leg Press','Reverse Lunge (Dumbbell)'],
        fullbody: ['Barbell Deadlift','Dumbbell Clean & Press','Kettlebell Swing','Farmer Carries','Cable Woodchop','Ab Wheel Rollout','Dead Bug','Hollow Body Hold','Mountain Climbers','Pallof Press','Landmine Rotation','Medicine Ball Slam','Suitcase Carry','TRX Row','Battle Rope Waves']
      };

      const dayConfigs = currentSchedule.map(day => {
        const label = day.label.toLowerCase();
        let pool;
        if (label.includes('push')) pool = POOL.push;
        else if (label.includes('pull')) pool = POOL.pull;
        else if (label.includes('lower') || label.includes('leg')) pool = POOL.legs;
        else pool = POOL.fullbody;

        const carryoverOptions = day.exercises.slice(0, 1).map(e => e.name);
        const freshOptions = pool.filter(ex => !usedEverNormalized.has(normalizeExerciseName(ex)));
        const alternateOptions = pool.filter(
          ex => !day.exercises.some(currentEx => normalizeExerciseName(currentEx.name) === normalizeExerciseName(ex))
        );
        const availableOptions = [...new Set([...carryoverOptions, ...freshOptions, ...alternateOptions])];
        const requiredNewCount = Math.max(1, Math.min(day.exercises.length - 1, availableOptions.length - 1));

        return {
          id: day.id,
          label: day.label,
          warmup: day.warmup,
          cooldown: day.cooldown,
          currentExercises: day.exercises.map(ex => ex.name),
          carryoverOptions,
          availableOptions,
          requiredNewCount
        };
      });

      // Weight progression multiplier
      const weightMult = checkinData.weekRating === 'too_easy' ? 1.075 : checkinData.weekRating === 'too_hard' ? 1.0 : 1.03;
      const lastWeekWeights = {};
      currentSchedule.forEach(d => d.exercises.forEach(e => { lastWeekWeights[e.name] = e.weight; }));

      const model = getAIModel();

      const buildPrompt = (retryFeedback = '') => `You are an expert personal trainer generating Week ${selectedWeek + 1} of a 12-week plan.

CLIENT:
- Goal: ${formData.goal}
- Target weight: ${formData.targetWeight || 'not specified'}kg
- Fitness level: ${formData.fitnessLevel || 'beginner'}
- Age/Sex: ${formData.age} / ${formData.gender}
- Current weight: ${checkinData.currentWeight || formData.weight}kg
- Training environment: ${formData.trainingEnv || 'full_gym'}
- Session length: ${formData.sessionLength || '45'} minutes
- Days per week: ${formData.daysPerWeek || currentSchedule.length}

WEEK ${selectedWeek} FEEDBACK:
- Week rating: ${checkinData.weekRating}
- Energy: ${checkinData.energyLevel}/5
- Pain notes: ${checkinData.newPain?.trim() || 'none'}
- Extra notes: ${checkinData.notes?.trim() || 'none'}
- Heart rate context: ${hrData ? `${hrData} BPM average/intense reading available` : 'not available'}
- Sleep history: ${sleepHist.length ? sleepHist.join(', ') + ' hours' : 'not available'}

PROGRAM RULES:
- Keep the same day labels and the same number of exercises per day.
- Prioritize fat loss, full-body coverage across the week, beginner-safe exercise selection, and balanced muscle coverage.
- Week ${selectedWeek + 1} must be meaningfully different from Week ${selectedWeek}. Do not repeat the same day structure with the same exercise list.
- Use AT MOST 1 carryover exercise from the previous week per day.
- Each day must include AT LEAST the minimum number of new exercises specified below.
- Choose exercise names ONLY from the allowed lists below.
- If pain notes mention an area, avoid movements that heavily aggravate it.
- For carried-over exercises, progress load by about ${weightMult.toFixed(3)}x when appropriate.
- If week was too hard or recovery is poor, keep loads conservative and reduce difficulty slightly.

ALLOWED EXERCISES BY DAY:
${dayConfigs.map(day => `\n${day.label} (${day.id})
- Previous week exercises: ${day.currentExercises.join(', ')}
- Carryover allowed (max 1): ${day.carryoverOptions.join(', ') || 'none'}
- Minimum new exercises required: ${day.requiredNewCount}
- Allowed exercise pool: ${day.availableOptions.join(', ')}`).join('\n')}

${retryFeedback ? `VALIDATION FEEDBACK FROM LAST ATTEMPT:\n${retryFeedback}\n` : ''}

Return ONLY valid JSON in this shape:
{
  "schedule": [
    {
      "id": "day1",
      "label": "Upper Body Push",
      "warmup": [{"name": "string", "duration": "string"}],
      "exercises": [
        {"name": "exercise name from allowed pool", "sets": 3, "reps": "8-12", "rest": "90s", "weight": "22.5kg", "guide": "form cue"}
      ],
      "cooldown": [{"name": "string", "duration": "string"}]
    }
  ]
}`;

      const validateGeneratedPlan = (candidatePlan) => {
        const issues = [];
        const generatedDays = Array.isArray(candidatePlan?.schedule) ? candidatePlan.schedule : [];

        if (generatedDays.length !== dayConfigs.length) {
          issues.push(`Expected ${dayConfigs.length} days but got ${generatedDays.length}.`);
          return issues;
        }

        dayConfigs.forEach((dayConfig, dayIndex) => {
          const generatedDay = generatedDays[dayIndex];
          const generatedExercises = Array.isArray(generatedDay?.exercises) ? generatedDay.exercises : [];
          const allowedNormalized = new Set(dayConfig.availableOptions.map(normalizeExerciseName));
          const carryoverNormalized = new Set(dayConfig.carryoverOptions.map(normalizeExerciseName));
          const currentNormalized = new Set(dayConfig.currentExercises.map(normalizeExerciseName));

          if (generatedDay?.id !== dayConfig.id) {
            issues.push(`${dayConfig.label} should use id ${dayConfig.id}.`);
          }
          if (generatedDay?.label !== dayConfig.label) {
            issues.push(`${dayConfig.id} should keep label "${dayConfig.label}".`);
          }
          if (generatedExercises.length !== dayConfig.currentExercises.length) {
            issues.push(`${dayConfig.label} should have ${dayConfig.currentExercises.length} exercises.`);
            return;
          }

          const seen = new Set();
          let carryoverCount = 0;
          let newCount = 0;

          generatedExercises.forEach((exercise, exerciseIndex) => {
            const name = exercise?.name || '';
            const normalized = normalizeExerciseName(name);

            if (!allowedNormalized.has(normalized)) {
              issues.push(`${dayConfig.label} exercise ${exerciseIndex + 1} uses disallowed movement "${name}".`);
            }
            if (seen.has(normalized)) {
              issues.push(`${dayConfig.label} repeats "${name}" within the same day.`);
            }
            seen.add(normalized);

            if (carryoverNormalized.has(normalized)) carryoverCount += 1;
            if (!currentNormalized.has(normalized)) newCount += 1;
          });

          if (carryoverCount > 1) {
            issues.push(`${dayConfig.label} has more than 1 carryover exercise from last week.`);
          }
          if (newCount < dayConfig.requiredNewCount) {
            issues.push(`${dayConfig.label} needs at least ${dayConfig.requiredNewCount} new exercises but only has ${newCount}.`);
          }
        });

        return issues;
      };

      let nextWeekPlan = null;
      let rawResponseText = '';
      let lastIssues = [];

      for (let attempt = 0; attempt < 3; attempt += 1) {
        const result = await model.generateContent(buildPrompt(lastIssues.join('\n')));
        rawResponseText = result.response.text().replace(/```json/g, '').replace(/```/g, '').trim();
        const candidatePlan = JSON.parse(rawResponseText);
        const issues = validateGeneratedPlan(candidatePlan);

        if (issues.length === 0) {
          nextWeekPlan = candidatePlan;
          break;
        }

        lastIssues = issues;
        console.warn('Week generation validation failed:', { attempt: attempt + 1, issues, rawResponseText });
      }

      if (!nextWeekPlan) {
        throw new Error(`AI returned an invalid week plan. ${lastIssues.join(' ')}`.trim());
      }

      nextWeekPlan.schedule = dayConfigs.map((day, dayIndex) => {
        const generatedDay = nextWeekPlan.schedule?.[dayIndex] || {};
        const generatedExercises = Array.isArray(generatedDay.exercises) ? generatedDay.exercises : [];

        return {
          id: day.id,
          label: day.label,
          warmup: Array.isArray(generatedDay.warmup) && generatedDay.warmup.length ? generatedDay.warmup : day.warmup,
          cooldown: Array.isArray(generatedDay.cooldown) && generatedDay.cooldown.length ? generatedDay.cooldown : day.cooldown,
          exercises: generatedExercises.map((generatedExercise) => {
            const fallbackWeight = lastWeekWeights[generatedExercise.name] || 'Start: 10kg';

            return {
              name: generatedExercise.name,
              sets: generatedExercise.sets ?? 3,
              reps: generatedExercise.reps || '8-12',
              rest: generatedExercise.rest || '90s',
              weight: generatedExercise.weight || fallbackWeight,
              guide: generatedExercise.guide || 'Focus on controlled reps and clean form.'
            };
          })
        };
      });

      const updatedWeekly = { ...weeklyPlans, [String(selectedWeek + 1)]: nextWeekPlan };
      const user = auth.currentUser;
      if (user) {
        const updateObj = { weeklyPlans: updatedWeekly };
        if (String(checkinData.currentWeight) !== String(formData.weight)) {
          updateObj['formData.weight'] = checkinData.currentWeight;
        }
        await updateDoc(doc(db, 'users', user.uid), updateObj);
      }
      setWeeklyPlans(updatedWeekly);
      setShowCheckin(false);
      setSelectedWeek(selectedWeek + 1);

      // Generate & store AI Coach spoken debrief
      const debriefScript = generateCoachScript({
        week: selectedWeek,
        weekRating: checkinData.weekRating,
        energyLevel: checkinData.energyLevel,
        currentWeight: checkinData.currentWeight || formData?.weight,
        previousWeight: formData?.weight,
        newPain: checkinData.newPain,
        notes: checkinData.notes
      });
      const debriefPayload = {
        week: selectedWeek,
        nextWeek: selectedWeek + 1,
        checkinData: { ...checkinData, previousWeight: formData?.weight },
        script: debriefScript
      };
      try {
        localStorage.setItem(`novafit_debrief_w${selectedWeek}`, JSON.stringify(debriefPayload));
      } catch (_e) { void _e; }

      setCoachDebriefData(debriefPayload);
      setShowCoachAudio(true);
      setToast({
        message: `Week ${selectedWeek + 1} unlocked! Listen to Coach Leo's audio debrief 🎙️`,
        type: 'success'
      });

      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      console.error(e);
      displayError('Failed to generate adjustment. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  const schedule = getScheduleForWeek(selectedWeek);
  const weekExercises = schedule ? schedule.flatMap(day => day.exercises) : [];
  const currentWeekDone = isWeekComplete(selectedWeek, schedule, completedExercises);
  const nextWeekExists = !!getScheduleForWeek(selectedWeek + 1);
  const showCheckinBanner = currentWeekDone && !nextWeekExists && selectedWeek < 12;
  const resumeProgress = resumeSession ? sessionProgress(resumeSession) : null;

  if (!localPlan) {
    return (
      <div style={{ textAlign: 'center', padding: '60px 0' }}>
        <Icon name="dumbbell" className="ui-icon-lg" />
        <h3>No plan generated yet</h3>
        <p style={{ color: 'var(--text-secondary)' }}>Complete the wizard to generate your personalized 12-week plan.</p>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      {toast && (
        <div className="toast-container">
          <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
        </div>
      )}
      {activeTimer && (
        <RestTimer
          initialSeconds={activeTimer.rest}
          exerciseName={activeTimer.name}
          onClose={() => setActiveTimer(null)}
          onFinish={() => {
            setToast({
              message: `Rest done for ${activeTimer.name || 'exercise'}! Ready for next set 🔥`,
              type: 'success'
            });
          }}
        />
      )}
      <ShareModal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
        week={selectedWeek}
        totalWeeks={12}
        completedCount={Object.values(completedExercises).filter(Boolean).length}
        onCopySuccess={(msg) => {
          setToast({ message: msg, type: 'success' });
        }}
      />
      <CoachAudioSummary
        isOpen={showCoachAudio}
        onClose={() => setShowCoachAudio(false)}
        week={coachDebriefData?.week || (selectedWeek > 1 ? selectedWeek - 1 : selectedWeek)}
        nextWeek={coachDebriefData?.nextWeek || selectedWeek}
        checkinData={coachDebriefData?.checkinData}
        customScript={coachDebriefData?.script}
        autoPlay={true}
        onProceed={() => {
          setShowCoachAudio(false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
      {error && <div className="alert-box alert-warning" style={{ marginBottom: '16px' }}>{error}</div>}

      {sessionLaunch && (
        <WorkoutSession
          day={sessionLaunch.day}
          initialSession={sessionLaunch.initialSession}
          setLog={setLog}
          onLogSet={handleLogSet}
          onComplete={handleSessionComplete}
          onClose={() => {
            setSessionLaunch(null);
            setResumeSession(loadActiveSession());
          }}
        />
      )}

      {/* Week Complete Banner */}
      {showCheckinBanner && (
        <button
          onClick={() => setShowCheckin(true)}
          style={{ width: '100%', marginBottom: '16px', padding: '16px', borderRadius: 'var(--r-md)', border: '2px solid var(--accent-cyan)', background: 'rgba(0,229,255,0.1)', color: 'var(--accent-cyan)', cursor: 'pointer', fontWeight: 'bold', fontSize: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}
        >
          <Icon name="sparkles" /> Week {selectedWeek} Complete! Submit Check-In to Unlock Week {selectedWeek + 1}
        </button>
      )}

      {/* Daily readiness — sleep, resting HR and load graded into one decision */}
      <ReadinessCard
        sleepHours={sleepData}
        restingHr={restingHr}
        restingHrBaseline={hrBaseline}
        loadRatio={loadSummary.ratio}
        consecutiveDays={loadSummary.consecutiveDays}
      />

      <AdherenceCard
        activityLog={activityLog}
        daysPerWeek={formData?.daysPerWeek}
        goal={formData?.goal || 'fatloss'}
        targetCals={targetCals}
        proteinTarget={proteinTarget}
      />
      <StreakCard activityLog={activityLog} sleepHours={sleepData} />
      <PRCard setLog={setLog} exercises={weekExercises} />
      <WorkoutHistoryCard setLog={setLog} />
      <TrainingLoadCard setLog={setLog} sleepHours={sleepData} />
      <MuscleVolumeCard setLog={setLog} />
      <SessionBudgetCard schedule={schedule || []} sessionLength={formData?.sessionLength} />
      <CalendarExportCard
        schedule={schedule || []}
        week={selectedWeek}
        sessionLength={formData?.sessionLength}
      />
      {injuryAreas.length > 0 && (
        <InjuryGuardCard
          schedule={schedule || []}
          areas={injuryAreas}
          week={selectedWeek}
          onSwap={handleInjurySwap}
        />
      )}
      <StrengthStandardsCard
        setLog={setLog}
        bodyWeightKg={formData?.weight}
        gender={formData?.gender}
      />
      <MilestoneLogCard setLog={setLog} />
      <DeloadCard
        setLog={setLog}
        schedule={schedule}
        week={selectedWeek}
        applied={deloadStates[selectedWeek] || null}
        onApply={handleApplyDeload}
        onRevert={handleRevertDeload}
      />

      {/* Feature 2: Progress Rings / Activity Pills */}
      {(fitSteps != null || fitCalsBurned != null) && (
        <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
          {fitSteps != null && (
            <div style={{ padding: '6px 12px', borderRadius: '20px', background: 'rgba(249,115,22,0.12)', border: '1px solid rgba(249,115,22,0.3)', fontSize: '0.82rem', color: 'var(--accent)', fontWeight: 600 }}>
              <Icon name="footprints" /> {fitSteps.toLocaleString()} steps
            </div>
          )}
          {fitCalsBurned != null && (
            <div style={{ padding: '6px 12px', borderRadius: '20px', background: 'rgba(248,113,113,0.12)', border: '1px solid rgba(248,113,113,0.3)', fontSize: '0.82rem', color: 'var(--terracotta)', fontWeight: 600 }}>
              <Icon name="flame" /> {fitCalsBurned.toLocaleString()} kcal burned
            </div>
          )}
        </div>
      )}

      {/* Feature 7: Inactivity Nudge */}
      {!nudgeDismissed && fitSteps != null && stepAvg7Day != null && new Date().getHours() >= 18 && fitSteps < stepAvg7Day * 0.6 && (
        <div style={{ marginBottom: '12px', padding: '12px 14px', borderRadius: 'var(--r-md)', background: 'rgba(249,115,22,0.08)', border: '1px solid rgba(249,115,22,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <span style={{ fontSize: '0.85rem', color: 'var(--accent)' }}><Icon name="footprints" /> You're behind today — a 10-min walk would close the gap!</span>
          <button onClick={() => { setNudgeDismissed(true); sessionStorage.setItem('gfit_nudge_dismissed', '1'); }} aria-label="Dismiss" style={{ background: 'none', border: 'none', color: 'var(--text-dim)', fontSize: '1.4rem', cursor: 'pointer', lineHeight: 1, minWidth: '44px', minHeight: '44px' }}>×</button>
        </div>
      )}

      {/* Resume an interrupted session */}
      {resumeSession && !sessionLaunch && (
        <button type="button" className="resume-session-bar" onClick={resumeActiveSession} data-testid="resume-session">
          <span className="resume-session-icon" aria-hidden="true"><Icon name="play" /></span>
          <span className="resume-session-text">
            <strong>Resume {resumeSession.label}</strong>
            <span>
              {resumeProgress.doneSets} of {resumeProgress.totalSets} sets logged
              {resumeProgress.percent > 0 ? ` · ${resumeProgress.percent}% done` : ''}
            </span>
          </span>
          <span className="resume-session-cta">Continue</span>
        </button>
      )}

      {/* Week Selector */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
        <div className="week-selector" style={{ flex: 1, paddingBottom: '0' }}>
          {[...Array(12)].map((_, i) => {
            const w = i + 1;
            const s = getScheduleForWeek(w);
            const done = isWeekComplete(w, s, completedExercises);
            const prevDone = w === 1 || isWeekComplete(w - 1, getScheduleForWeek(w - 1), completedExercises);
            const locked = w > 1 && !s && !prevDone;
            return (
              <button
                key={i}
                className={`week-btn ${selectedWeek === w ? 'active' : ''}`}
                onClick={() => setSelectedWeek(w)}
                disabled={locked}
                title={locked ? `Complete Week ${w - 1} first` : ''}
              >
                {done ? <Icon name="check" label={`Week ${w} complete`} /> : locked ? <Icon name="lock" label={`Week ${w} locked`} /> : `W${w}`}
              </button>
            );
          })}
        </div>
        <button className="btn-secondary" style={{ padding: '6px 14px', fontSize: '0.8rem', whiteSpace: 'nowrap', marginLeft: '12px' }} onClick={handleShare}>
          <Icon name="share" /> Share
        </button>
        <button
          type="button"
          className="btn-secondary"
          style={{ padding: '6px 14px', fontSize: '0.8rem', whiteSpace: 'nowrap', marginLeft: '8px' }}
          onClick={() => handleOpenCoachDebrief(selectedWeek)}
          title="Listen to AI Coach Audio Debrief"
          data-testid="btn-coach-debrief"
        >
          <Icon name="mic" /> Debrief
        </button>
      </div>

      {/* Locked week */}
      {!schedule ? (
        <div className="section-card" style={{ textAlign: 'center', padding: '48px 24px', marginTop: '20px' }}>
          <div style={{ fontSize: '3rem', marginBottom: '16px' }}>🔒</div>
          <h3>Week {selectedWeek} Locked</h3>
          <p style={{ color: 'var(--text-secondary)', marginTop: '8px' }}>
            Complete Week {selectedWeek - 1} and submit your check-in to unlock your personalized Week {selectedWeek} workouts.
          </p>
        </div>
      ) : (
        <>
          {/* Phase Label */}
          <div style={{ margin: '20px 0 24px 0' }}>
            {localPlan.progression?.map((p, i) => {
              const isActive = (selectedWeek <= 4 && i === 0) || (selectedWeek >= 5 && selectedWeek <= 8 && i === 1) || (selectedWeek >= 9 && i === 2);
              return isActive ? (
                <div key={i} className="alert-box" style={{ background: 'rgba(0,229,255,0.1)', border: '1px solid var(--accent-cyan)', color: 'var(--accent-cyan)', width: '100%' }}>
                  <strong>{p.phase}:</strong> {p.focus}
                </div>
              ) : null;
            })}
          </div>

          {/* Daily Schedule */}
          {schedule.map((day, dayIdx) => (
            <div key={dayIdx} className="section-card" style={{ borderTop: '4px solid var(--accent-cyan)', marginBottom: '24px' }}>
              <div className="section-header day-header">
                <div>
                  <h3 style={{ color: 'var(--accent-cyan)' }}>{day.label}</h3>
                  <p className="day-meta">
                    {day.exercises.length} exercises · {day.exercises.reduce((sum, ex) => sum + (Number(ex.sets) || 0), 0)} sets
                  </p>
                </div>
                <button
                  type="button"
                  className="session-start-btn"
                  onClick={() => startSession(day)}
                  aria-label={`Start guided workout for ${day.label}`}
                  data-testid={`start-session-${day.id}`}
                >
                  <Icon name="play" /> Start
                </button>
              </div>

              <div className="phase warmup-phase">
                <h5>Warm-Up</h5>
                <ul>
                  {day.warmup.map((w, i) => (
                    <li key={i}>
                      <strong>{w.name}</strong> • {w.duration}
                      <a href={getSafeYoutubeUrl(w.name)} target="_blank" rel="noreferrer" style={{ marginLeft: '8px', color: 'var(--accent-cyan)', fontSize: '0.75rem', textDecoration: 'none' }}>▶ Watch</a>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="table-responsive">
                <table className="data-table exercise-table">
                  <thead>
                    <tr>
                      <th style={{ width: '40px' }}><Icon name="check" label="Done" /></th>
                      <th>Exercise</th>
                      <th>Sets × Reps</th>
                      <th>Rest</th>
                      <th>Weight</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {day.exercises.map((ex, exIdx) => {
                      const key = `w${selectedWeek}_${day.id}_${exIdx}`;
                      const oldKey = selectedWeek === 1 ? `${day.id}_${exIdx}` : null;
                      const isDone = !!(completedExercises[key] || (oldKey && completedExercises[oldKey]));
                      return (
                        <ExerciseRow
                          key={exIdx}
                          ex={ex}
                          exIdx={exIdx}
                          dayIdx={dayIdx}
                          dayId={day.id}
                          isDone={isDone}
                          isSwapping={swapping === `${dayIdx}_${exIdx}`}
                          toggleExercise={toggleExercise}
                          handleSwap={handleSwap}
                          onStartTimer={(rest, name) => setActiveTimer({ rest, name })}
                          lastSet={getLastSessionSets(setLog, ex.name).slice(-1)[0] || null}
                          personalRecord={getPersonalRecord(setLog, ex.name)}
                          onLogSet={handleLogSet}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="phase cooldown-phase">
                <h5>Cool-Down</h5>
                <ul>
                  {day.cooldown.map((c, i) => (
                    <li key={i}>
                      <strong>{c.name}</strong> • {c.duration}
                      <a href={getSafeYoutubeUrl(c.name)} target="_blank" rel="noreferrer" style={{ marginLeft: '8px', color: 'var(--accent-cyan)', fontSize: '0.75rem', textDecoration: 'none' }}>▶ Watch</a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </>
      )}

      {/* Week Complete Check-in Modal — rendered via Portal to escape parent overflow/transform */}
      {showCheckin && createPortal(
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.85)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div className="section-card" role="dialog" aria-modal="true" aria-label={`Week ${selectedWeek} check-in`} onKeyDown={(e) => { if (e.key === 'Escape') setShowCheckin(false); }} style={{ width: '100%', maxWidth: '480px', borderRadius: 'var(--r-lg)', padding: '32px 24px', maxHeight: '85vh', overflowY: 'auto', position: 'relative' }}>
            <button onClick={() => setShowCheckin(false)} aria-label="Close check-in" style={{ position: 'absolute', top: '8px', right: '12px', width: '44px', height: '44px', background: 'none', border: 'none', color: 'var(--text-dim)', fontSize: '1.8rem', cursor: 'pointer', lineHeight: 1 }}>×</button>

            <div style={{ textAlign: 'center', marginBottom: '24px' }}>
              <Icon name="sparkles" className="ui-icon-lg" />
              <h2 style={{ margin: 0 }}>Week {selectedWeek} Complete!</h2>
              <p style={{ color: 'var(--text-secondary)', marginTop: '8px' }}>Tell me how it went so I can personalize Week {selectedWeek + 1} for you.</p>
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>Current Weight (kg)</label>
              <input type="number" className="input-field" value={checkinData.currentWeight} onChange={e => setCheckinData({ ...checkinData, currentWeight: e.target.value })} />
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>How did this week feel?</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                {[
                  { id: 'too_easy', label: 'Too Easy', icon: 'moon' },
                  { id: 'perfect', label: 'Perfect', icon: 'zap' },
                  { id: 'too_hard', label: 'Too Hard', icon: 'flame' }
                ].map(opt => (
                  <button key={opt.id} onClick={() => setCheckinData({ ...checkinData, weekRating: opt.id })} style={{ padding: '14px 8px', borderRadius: 'var(--r-md)', border: `2px solid ${checkinData.weekRating === opt.id ? 'var(--accent-cyan)' : 'var(--border)'}`, background: checkinData.weekRating === opt.id ? 'rgba(0,229,255,0.1)' : 'var(--bg-card)', cursor: 'pointer', textAlign: 'center', color: 'var(--text-primary)' }}>
                    <Icon name={opt.icon} className="ui-icon-lg" />
                    <div style={{ fontSize: '0.72rem', marginTop: '4px', color: 'var(--text-secondary)' }}>{opt.label}</div>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>Energy level this week</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                {[1, 2, 3, 4, 5].map(n => (
                  <button key={n} onClick={() => setCheckinData({ ...checkinData, energyLevel: n })} style={{ flex: 1, height: '44px', borderRadius: 'var(--r-md)', border: 'none', background: checkinData.energyLevel >= n ? 'var(--accent-cyan)' : 'var(--bg-card)', color: checkinData.energyLevel >= n ? '#000' : 'var(--text-dim)', cursor: 'pointer', fontWeight: 'bold', fontSize: '1rem' }}>{n}</button>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>New pain or injuries? <span style={{ color: 'var(--text-dim)' }}>(optional)</span></label>
              <textarea className="input-field" rows="2" placeholder="e.g. Left shoulder twinge on bench press..." value={checkinData.newPain} onChange={e => setCheckinData({ ...checkinData, newPain: e.target.value })} style={{ resize: 'none' }} />
            </div>

            <div style={{ marginBottom: '28px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>Anything else? <span style={{ color: 'var(--text-dim)' }}>(optional)</span></label>
              <textarea className="input-field" rows="2" placeholder="Sleep quality, diet, motivation..." value={checkinData.notes} onChange={e => setCheckinData({ ...checkinData, notes: e.target.value })} style={{ resize: 'none' }} />
            </div>

            <button className="btn-primary" style={{ width: '100%', padding: '16px', fontSize: '1rem' }} onClick={generateNextWeek} disabled={isGenerating}>
              {isGenerating ? <><Icon name="loader" className="spin" /> Generating Week {selectedWeek + 1}...</> : <>Generate Week {selectedWeek + 1} <Icon name="arrowRight" /></>}
            </button>
          </div>
        </div>
      , document.body)}
    </div>
  );
};

export default MyPlan;
