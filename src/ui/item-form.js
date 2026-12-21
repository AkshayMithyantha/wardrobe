import { html, useState, useRef } from '../../lib/preact-htm.js';
import { COLOURS } from '../engine/colours.js';
import {
  CATEGORIES, SUB_TYPES, OCCASIONS, PATTERNS, PATTERN_SCALES, FABRICS, SEASONS, TONES, FITS, SLEEVES,
} from '../vocab.js';
import { applyChange, validateDraft } from '../items.js';
import { Chips } from './components.js';

const COLOUR_OPTIONS = COLOURS.map((c) => ({ value: c.name, label: c.name, swatch: c.hex }));
const SECOND_COLOUR_OPTIONS = [{ value: 'none', label: 'none' }, ...COLOUR_OPTIONS];

/**
 * The tagging form. Owns its draft. onSubmit(draft) may throw; the message is shown.
 * Fields the owner taps are never overwritten by automatic defaults.
 */
export function ItemForm({ initial, onSubmit, onCancel, submitLabel = 'Save', photoReady = true }) {
  const [draft, setDraft] = useState(initial);
  const touched = useRef(new Set(
    Object.entries(initial)
      .filter(([, v]) => (Array.isArray(v) ? v.length : v && v !== 'none'))
      .map(([k]) => k),
  ));
  const [problems, setProblems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (field) => (value) => {
    touched.current.add(field);
    setDraft((current) => applyChange(current, field, value, touched.current));
    setProblems([]);
  };

  const submit = async (event) => {
    event.preventDefault();
    const found = validateDraft({ ...draft, photo_id: draft.photo_id || 'pending' });
    setProblems(found);
    if (found.length) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(draft);
    } catch (err) {
      setError(err.message || String(err));
      setBusy(false);
    }
  };

  const patterned = draft.pattern && draft.pattern !== 'solid';

  return html`
    <form class="item-form" onSubmit=${submit}>
      <${Chips} label="Category" options=${CATEGORIES} value=${draft.category} onChange=${set('category')} />
      ${draft.category && html`<${Chips} label="Type" options=${SUB_TYPES[draft.category]} value=${draft.sub_type} onChange=${set('sub_type')} />`}
      <${Chips} label="Main colour" options=${COLOUR_OPTIONS} value=${draft.primary_colour} onChange=${set('primary_colour')} />
      <${Chips} label="Second colour" hint="stripes, checks or print" options=${SECOND_COLOUR_OPTIONS} value=${draft.secondary_colour} onChange=${set('secondary_colour')} />
      <${Chips} label="Pattern" options=${PATTERNS} value=${draft.pattern} onChange=${set('pattern')} />
      ${patterned && html`<${Chips} label="Pattern scale" options=${PATTERN_SCALES} value=${draft.pattern_scale} onChange=${set('pattern_scale')} />`}
      <${Chips} label="Fabric" options=${FABRICS} value=${draft.fabric} onChange=${set('fabric')} />
      <${Chips} label="Occasions it suits" hint="pick all that fit" options=${OCCASIONS} value=${draft.formality} multiple=${true} onChange=${set('formality')} />
      <${Chips} label="Season" options=${SEASONS} value=${draft.season} onChange=${set('season')} />
      <${Chips} label="Tone" hint="light items are skipped on rainy days" options=${TONES} value=${draft.tone} onChange=${set('tone')} />
      <${Chips} label="Fit" hint="optional" options=${FITS} value=${draft.fit} allowClear=${true} onChange=${set('fit')} />
      ${draft.category === 'Top' && html`<${Chips} label="Sleeve" hint="optional" options=${SLEEVES} value=${draft.sleeve} allowClear=${true} onChange=${set('sleeve')} />`}
      <label class="field">
        <span class="field-label">Notes <span class="muted">· optional</span></span>
        <input type="text" value=${draft.notes} maxlength="200" onInput=${(e) => set('notes')(e.target.value)} />
      </label>

      ${problems.length > 0 && html`
        <div class="status status-bad" role="alert">
          <p>Still needed:</p>
          <ul>${problems.map((p) => html`<li>${p}</li>`)}</ul>
        </div>`}
      ${error && html`<p class="status status-bad" role="alert">${error}</p>`}

      <div class="form-actions">
        <button type="submit" class="btn btn-primary" disabled=${busy}>
          ${busy ? (photoReady ? 'Saving…' : 'Waiting for photo upload…') : submitLabel}
        </button>
        ${onCancel && html`<button type="button" class="btn btn-quiet" onClick=${onCancel} disabled=${busy}>Cancel</button>`}
      </div>
    </form>
  `;
}
