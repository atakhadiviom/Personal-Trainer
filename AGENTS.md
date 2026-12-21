# AGENTS.md — NovaFit AI

NovaFit AI: 12-week gym trainer web app with DeepSeek AI workout/nutrition generation, Firebase Auth + Firestore, and analytics.

## Commands
- `npm run dev`: local dev server (port 5173).
- `npm test`: run Vitest suite.
- `npm run lint`: ESLint check (0 errors, 0 warnings).
- `npm run build`: Vite production build.

## Architecture
- **Frontend**: React 19 + Vite + PWA (`vite-plugin-pwa`). Recharts for visual progress.
- **Backend / Auth**: Firebase Auth + Firestore (client SDK v12).
- **AI Proxy**: Cloudflare Worker at `https://ai.novafitai.tech` calling DeepSeek API with Firebase JWT verification.
- **Hosting**: Firebase Hosting at `https://novafit-ai-5be0c.web.app` (custom domain `novafitai.tech`).

## Deployment & Git Rules
- `origin/staging` triggers automated live Firebase deployment.
- Autonomous improvements push directly to `staging` after 100% test pass and clean lint.
- Commit messages: concise, conventional style.

## Startup Roadmap & Daily Schedule
1. [x] **Toast Notifications**: Replaced blocking browser `alert()` with inline accessible Toast alerts.
2. [x] **In-Gym Interactive Rest Timer**: Countdown timer with +30s/-15s, pause/resume, audio beep, haptics, and rest chips.
3. [x] **Offline Resilience**: Instant local state hydration and caching via `localStorage` for gym basements.
4. [x] **Viral Transformation Cards**: 1-click social share cards with WhatsApp and native share integration.
5. [x] **Multi-Modal Meal Logging**: Browser-native voice dictation button (`🎙️`) + quick meal staple chips.
6. [x] **NovaFit Pro Tier ($9.99/mo)**: Upgrade flow and gating for advanced biometric readiness and unlimited plan adaptations.
7. [x] **AI Coach Voice Check-in**: Spoken feedback and weekly debrief from Coach Leo using browser speech synthesis.
8. [x] **Workout Streaks & Recovery Advice**: Consistency streak (2 rest days allowed), 7-day strip, milestones, and rest-day recovery tips driven by sleep and training load.
9. [x] **Bundle Optimization**: Code-split Recharts and Firebase chunks below 500kB.
10. [x] **Personal Records & Progressive Overload**: Inline set logging (kg × reps), estimated 1RM PR badges, 7-day tonnage, and next-session load targets (increase/hold/reduce/deload).
11. [x] **Workout History & Analytics**: 8-week tonnage trend, Monday-start training calendar heatmap, recent session cards, per-exercise breakdown with 14-day volume trend, and CSV export.
12. [x] **Load & Recovery Advisor**: acute:chronic workload ratio (7-day vs 4-week average), zone gauge, week-over-week ramp, monotony, and deload/caution/rest coaching derived from the set log — no new storage.
13. [x] **Guided Workout Session Player**: full-screen set-by-set mode from any training day — coach-prefilled load/reps, set dots, rest countdown with +30s/skip, undo and skip exercise, live PR detection, session summary, and 12-hour resume after an interruption.
14. [x] **Body Progress & Photo Timeline**: weight/waist/chest/arm/hips/thigh check-ins with per-metric trends, same-day merge, goal-aware coaching insight, private on-device photo gallery with before/after compare slider, and a month-grouped timeline.
15. [x] **Weekly Adherence Scorecard**: one 7-day execution score joining training days (60%), meal logging/calorie accuracy/protein (40%) and the body-weight trend, with grade, highlight chips and a single next-week focus action.
16. [x] **Auto-Regulated Deload Week**: compares each lift's best estimated 1RM across the two latest completed weeks, recommends a deload when half or more are flat or the acute:chronic ratio is overreaching, previews rewritten loads and one fewer set per lift, applies the change to the saved week plan, and can be undone.
17. [x] **Intra-Session Autoregulation**: optional RPE (6–10) on each logged set plus a next-set engine that adds, holds or drops plates from reps hit and reps in reserve, previews the adjusted load and rep target in the guided player, and survives a session restore.
18. [x] **Gym Load Steps**: one Profile setting for the smallest jump in the athlete's gym (1.25 kg fractional plates, 2 kg dumbbells, 2.5 kg standard bar, 5 kg machine stack) that rounds every next-set, next-session and deload target to a buildable weight — applied live inside an open session.
19. [x] **Warm-Up Ramp**: every exercise's first work set is preceded by a coached ramp (50 % × 5, 70 % × 3, 85 % × 2) derived from the weight in the box, rounded down to the athlete's own jump, tickable set by set, persisted with the active session, and skippable in one tap.
20. [x] **Plate Math**: the guided session turns the load in the kg box into the exact plates per side on the athlete's own bar (20/15/10/7 kg or plate-loaded with no bar), flags weights that are not buildable and offers the two nearest buildable loads, and hides entirely on cable, dumbbell, machine and bodyweight work.
21. [x] **Per-Exercise Warm-Up Volume**: a warm-up switch in the guided session offers a full three-rung ramp, a single heavy double at 85 % for isolation work and short sessions, or off — applied live to the rungs, remembered per exercise on the device, and restorable in one tap after a skip.
22. [x] **Busy-Rack Substitution**: the guided session matches the current lift to its movement pattern and offers up to three same-pattern alternatives on different kit (dumbbell, cable, machine, bodyweight, band), keeping sets, reps and rest, estimating a starting load from the plan weight and the athlete's gym jump, rebuilding the warm-up ramp for it, and restoring the original lift in one tap — unavailable once a set is logged, and kept across a session restore.
23. [x] **Weekly Muscle Volume Map**: files each logged hard set once under the lift's primary muscle for the current Monday–Sunday week, compares ten groups against a 10–20 set hypertrophy guardrail (arms, calves and core a little lower), names the biggest under-trained gap with one concrete action, flags a muscle over the ceiling, and reports lifts it cannot classify instead of guessing.
24. [x] **Strength Standards Ladder**: estimates a one-rep max for back squat, bench press, deadlift and overhead press, divides it by the latest bodyweight, places each lift on a base → novice → intermediate → advanced → elite ladder with sex-specific coaching ratios, shows the kilograms to the next rung, calls out the closest milestone first, and leaves dumbbell, machine and specialty-bar variations unranked instead of skewing the ladder.

25. [x] **Session Time Budget**: prices every training day in real clock minutes — work at ~4 s a rep, rest only between sets, one station change per lift, plus warm-up and cool-down — compares it with the athlete's own session length from the wizard, marks each day fits / tight / over, and names one honest fix in order of cost: cap rest on the longest-resting lifts, drop the lowest-set accessories after the first two lifts, or split the day when even the main lifts overflow. Unreadable durations are reported as untimed, never counted as zero.
26. [x] **Milestone Log**: replays the whole set log date by date and emits a moment only when a real record falls — the first session on a lift, a rising estimated 1RM, a heavier top set, a bigger session tonnage — newest first across a 12-week window, filterable by record type, with standing bests flagged, the kilograms gained shown, six rows until expanded, and the nearest record still to be tied named first. Bodyweight work never produces a load or volume record, a repeat session that merely ties the last one counts nothing, and future-dated sets are ignored.

27. [x] **Daily Readiness Score**: grades the three signals the app can actually read — last night's sleep (50 points), the autonomic signal (30: HRV against the athlete's own baseline when the wearable shares it, otherwise resting heart rate against a dated device baseline), and the 7-day : 4-week load ratio (20, capped after six consecutive training days) — into one score out of 100 with a band and one action for today. A missing signal is shown as missing rather than scored as zero, a single signal can never claim "primed" or call for a rest day, and every score is saved once per day on the device with a seven-day strip and honest gaps.

28. [x] **Custom Macro Targets**: Pro advertised "Custom Macro Targets" from day one and the calorie tab still hardcoded every number, so this owns the question. A target card sits under the macro rings: today's logged total against calories, protein, carbs and fat, what is left or how far over, the gram split actually in force, the per-meal protein anchor, and the 30 g servings still owed. Pro can edit the four numbers directly or take one of four presets (balanced, high protein, lower carb, endurance fuel); the editor totals the macros live and says how far they sit from the calorie target. A save must parse, stay inside 800–6,000 kcal and 0–1,000 g, and keep protein and fat non-zero; unusual but coherent splits save with a warning (protein outside 1.2–3.0 g/kg, fat under 0.5 g/kg, carbs under 50 g, or a split more than 10 % off its own calorie number) instead of being blocked. The suggestion still leads with 2 g/kg protein and a quarter of the budget from fat, always adds up to its calorie target within rounding, and custom grams are read only for Pro, so a lapsed plan falls back to the suggestion without losing what was saved. The plan tab's adherence scorecard now reads the same resolver, so the two screens can no longer quote different daily budgets.

29. [x] **Weekly Nutrition Review**: the Nutrition tab only ever showed today, so every earlier day in the Firestore calorie log was invisible. A row inside Today's card opens a seven-day review: one column per day with a calorie bar scaled to 1.5x the target and a target line, protein grams coloured hit or miss, unlogged days left empty rather than zeroed, logged-day averages for calories and protein, counts of days on target (within 10%) and protein hit (at 90%), and one focus chosen in order: log more days (under four), protein fell short (under 60% of logged days), calories ran high or low beyond 10% of target, calories swung day to day (under 60% of days on target), or the week was dialled in. Today's live entries are overlaid on the loaded week so a meal logged or deleted in the chat updates the review immediately, and the rules match the weekly adherence scorecard so the two screens agree.

30. [x] **Training Calendar Export**: the plan gave a week of sessions but no weekdays and no dates, so nothing could reach the athlete's phone calendar. A card on the plan tab maps each training day to its own weekday (spaced defaults: Mon/Wed/Fri for three days, Mon/Tue/Thu/Sat for four, and so on), takes a start time and session length (defaulting to the wizard's session length), and downloads an RFC 5545 `.ics` file with one weekly recurring event per training day for every program week still ahead (weeks remaining = 13 minus the selected week) and a 30-minute reminder. Two days cannot share a weekday; a day whose time has already passed this week rolls to next week and drops one occurrence; the final week skips passed days and disables download if nothing future remains. Times are floating local time (never UTC) so the calendar rings at the athlete's chosen hour, lines fold at 75 UTF-8 octets without splitting multi-byte characters, text is RFC-escaped, UIDs are deterministic, and every event lists the session's numbered exercises with sets and reps.

## OpenBot Automated Schedule
- Scheduled Routine: `NovaFit Autonomous Startup Lead` runs daily at 09:00 (Asia/Muscat).
