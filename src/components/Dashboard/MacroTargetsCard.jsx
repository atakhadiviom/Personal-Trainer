import React, { useMemo, useState } from 'react';
import Icon from '../Layout/Icon';
import {
  MACRO_PRESETS,
  buildTargetRows,
  clearMacroTargets,
  formatMacroSplit,
  macroCalories,
  mealAnchors,
  parseMacroNumber,
  presetTargets,
  recommendCalories,
  saveMacroTargets,
  validateMacroTargets
} from '../../utils/macros';

const SOURCE_COPY = {
  custom: 'Custom split, saved on this device',
  recommended: 'Suggested from your weight and goal'
};

const ROW_COLORS = {
  kcal: 'var(--accent-orange)',
  protein: 'var(--accent-green)',
  carbs: 'var(--accent-cyan)',
  fat: 'var(--accent-purple)'
};

const toDraft = (targets) => ({
  calories: String(targets?.calories ?? ''),
  protein: String(targets?.protein ?? ''),
  carbs: String(targets?.carbs ?? ''),
  fat: String(targets?.fat ?? '')
});

const MacroTargetsCard = ({
  targets,
  totals,
  isPro = false,
  weightKg = 75,
  goal,
  onUpgrade,
  onChange
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => toDraft(targets));
  const [activePreset, setActivePreset] = useState(targets?.presetId || null);
  const [formError, setFormError] = useState('');
  const [savedNote, setSavedNote] = useState('');

  const rows = useMemo(() => buildTargetRows(totals || {}, targets || {}), [totals, targets]);
  const validation = useMemo(() => validateMacroTargets(draft, { weightKg }), [draft, weightKg]);

  const draftKcal = useMemo(() => macroCalories({
    protein: parseMacroNumber(draft.protein) || 0,
    carbs: parseMacroNumber(draft.carbs) || 0,
    fat: parseMacroNumber(draft.fat) || 0
  }), [draft]);

  const draftTargetKcal = parseMacroNumber(draft.calories);
  const driftKnown = Number.isFinite(draftTargetKcal);
  const draftDrift = driftKnown ? draftKcal - draftTargetKcal : 0;
  const driftWithinTolerance = driftKnown && Math.abs(draftDrift) <= draftTargetKcal * 0.1;

  const split = formatMacroSplit(targets || {});
  const anchor = mealAnchors(targets?.protein, 4);
  const proteinRow = rows.find(row => row.key === 'protein');
  const proteinLeft = proteinRow?.remaining || 0;
  const servingsLeft = proteinLeft > 0 ? Math.ceil(proteinLeft / 30) : 0;

  const openEditor = () => {
    if (!isPro) {
      onUpgrade?.();
      return;
    }
    setDraft(toDraft(targets));
    setActivePreset(targets?.presetId || null);
    setFormError('');
    setSavedNote('');
    setEditing(true);
  };

  const closeEditor = () => {
    setEditing(false);
    setFormError('');
  };

  const applyPreset = (presetId) => {
    const calories = parseMacroNumber(draft.calories);
    const base = Number.isFinite(calories) ? calories : recommendCalories({ weightKg, goal });
    const next = presetTargets(presetId, base);
    if (!next) return;
    setDraft(toDraft(next));
    setActivePreset(presetId);
    setFormError('');
  };

  const updateField = (field, value) => {
    setDraft(prev => ({ ...prev, [field]: value }));
    setActivePreset(null);
    setFormError('');
  };

  const handleSave = (event) => {
    event.preventDefault();
    if (!validation.valid) {
      setFormError('Fix the highlighted numbers before saving.');
      return;
    }
    const saved = saveMacroTargets({ ...validation.values, presetId: activePreset });
    if (!saved) {
      setFormError('Could not save these targets on this device.');
      return;
    }
    setEditing(false);
    setSavedNote('Custom targets saved.');
    onChange?.(saved);
  };

  const handleReset = () => {
    if (!clearMacroTargets()) return;
    setEditing(false);
    setSavedNote('Back to the suggested targets.');
    onChange?.(null);
  };

  const fieldError = (field) => validation.errors.find(error => error.field === field);

  return (
    <div className="mt-card" data-testid="macro-targets-card" data-source={targets?.source}>
      <div className="mt-head">
        <div className="mt-heading">
          <h4 className="mt-title">
            <Icon name="utensils" /> Macro targets
          </h4>
          <p className="mt-sub" data-testid="mt-source" data-custom={targets?.source === 'custom' ? 'true' : 'false'}>
            {targets?.source === 'custom' && targets?.presetLabel
              ? `Custom · ${targets.presetLabel}`
              : SOURCE_COPY[targets?.source] || SOURCE_COPY.recommended}
          </p>
        </div>
        <div className="mt-head-actions">
          {targets?.source === 'custom' && !editing && (
            <button type="button" className="mt-ghost-btn" onClick={handleReset} data-testid="mt-reset">
              <Icon name="rotate" /> Use suggested
            </button>
          )}
          {!editing && (
            <button
              type="button"
              className="mt-edit-btn"
              onClick={openEditor}
              data-testid={isPro ? 'mt-edit' : 'mt-lock'}
              aria-label={isPro ? 'Adjust macro targets' : 'Custom macro targets are a Pro feature'}
            >
              <Icon name={isPro ? 'utensils' : 'lock'} /> {isPro ? 'Adjust' : 'Pro'}
            </button>
          )}
        </div>
      </div>

      <ul className="mt-rows" aria-label="Today against your macro targets">
        {rows.map(row => (
          <li
            key={row.key}
            className={`mt-row${row.over ? ' over' : ''}`}
            data-testid={`mt-row-${row.key}`}
            data-over={row.over ? 'true' : 'false'}
          >
            <span className="mt-row-label">{row.label}</span>
            <span className="mt-row-bar" aria-hidden="true">
              <span style={{ width: `${row.pct}%`, background: ROW_COLORS[row.key] }} />
            </span>
            <span className="mt-row-numbers">
              <strong>{row.current.toLocaleString('en-US')}</strong>
              <span className="mt-row-target"> / {row.target.toLocaleString('en-US')} {row.unit}</span>
            </span>
            <span className="mt-row-left" data-testid={`mt-left-${row.key}`}>
              {row.over
                ? `${Math.abs(row.remaining).toLocaleString('en-US')} over`
                : `${row.remaining.toLocaleString('en-US')} left`}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-foot">
        <span data-testid="mt-split">
          {macroCalories(targets || {}).toLocaleString('en-US')} kcal across a {split} protein/carb/fat split
        </span>
        {anchor && <span data-testid="mt-anchor">{anchor.note}</span>}
        {proteinLeft > 0 && (
          <span data-testid="mt-protein-left">
            {proteinLeft} g of protein left, about {servingsLeft} × 30 g serving{servingsLeft === 1 ? '' : 's'}.
          </span>
        )}
      </div>

      {!isPro && !editing && (
        <p className="mt-lock-note" data-testid="mt-lock-note">
          <Icon name="lock" /> Exact grams are part of Pro. The suggestion stays free.
          {onUpgrade && (
            <button type="button" className="mt-inline-link" onClick={() => onUpgrade()}>See Pro</button>
          )}
        </p>
      )}

      {savedNote && !editing && (
        <p className="mt-saved" role="status" data-testid="mt-saved">{savedNote}</p>
      )}

      {editing && (
        <form className="mt-form" onSubmit={handleSave} data-testid="mt-form">
          <div className="mt-presets" role="group" aria-label="Macro split presets">
            {MACRO_PRESETS.map(preset => (
              <button
                key={preset.id}
                type="button"
                className={`mt-preset${activePreset === preset.id ? ' active' : ''}`}
                aria-pressed={activePreset === preset.id}
                onClick={() => applyPreset(preset.id)}
                data-testid={`mt-preset-${preset.id}`}
                title={preset.blurb}
              >
                {preset.label}
                <span>{preset.shares.protein}/{preset.shares.carbs}/{preset.shares.fat}</span>
              </button>
            ))}
          </div>

          <div className="mt-fields">
            {[
              { field: 'calories', label: 'Calories', unit: 'kcal' },
              { field: 'protein', label: 'Protein', unit: 'g' },
              { field: 'carbs', label: 'Carbs', unit: 'g' },
              { field: 'fat', label: 'Fat', unit: 'g' }
            ].map(({ field, label, unit }) => (
              <label className="mt-field" key={field}>
                <span className="mt-field-label">{label}</span>
                <span className="mt-input-wrap">
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    value={draft[field]}
                    onChange={(event) => updateField(field, event.target.value)}
                    aria-label={`${label} target in ${unit}`}
                    aria-invalid={fieldError(field) ? 'true' : 'false'}
                    data-testid={`mt-input-${field}`}
                  />
                  <span className="mt-unit">{unit}</span>
                </span>
                {fieldError(field) && (
                  <span className="mt-field-error" data-testid={`mt-error-${field}`}>{fieldError(field).message}</span>
                )}
              </label>
            ))}
          </div>

          <p className="mt-draft-kcal" data-testid="mt-draft-kcal" data-state={driftWithinTolerance ? 'on' : 'off'}>
            Macros total <strong>{draftKcal.toLocaleString('en-US')} kcal</strong>
            {driftKnown && draftDrift !== 0 && (
              <span> ({draftDrift > 0 ? '+' : '−'}{Math.abs(draftDrift).toLocaleString('en-US')} vs the {draftTargetKcal.toLocaleString('en-US')} kcal target)</span>
            )}
            {driftKnown && draftDrift === 0 && <span> — exactly on target</span>}
          </p>

          {validation.warnings.length > 0 && (
            <ul className="mt-warnings" data-testid="mt-warnings">
              {validation.warnings.map(warning => (
                <li key={warning.id} data-testid={`mt-warning-${warning.id}`}>
                  <Icon name="alert" /> {warning.message}
                </li>
              ))}
            </ul>
          )}

          {formError && <p className="mt-form-error" role="alert" data-testid="mt-form-error">{formError}</p>}

          <div className="mt-form-actions">
            <button type="submit" className="btn-primary mt-save" data-testid="mt-save" disabled={!validation.valid}>
              <Icon name="check" /> Save targets
            </button>
            <button type="button" className="mt-ghost-btn" onClick={closeEditor} data-testid="mt-cancel">Cancel</button>
          </div>
          <p className="mt-device-note">Saved on this device, like your gym load steps.</p>
        </form>
      )}
    </div>
  );
};

export default MacroTargetsCard;
