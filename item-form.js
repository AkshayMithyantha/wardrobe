import { html, useState, useRef, useEffect } from '../../lib/preact-htm.js';
import { COLOURS } from '../engine/colours.js';
import {
  CATEGORIES, SUB_TYPES, OCCASIONS, PATTERNS, PATTERN_SCALES, FABRICS, SEASONS, TONES, FITS, SLEEVES,
} from '../vocab.js';
import { applyChange, validateDraft, mergeSuggestion } from '../items.js';
import { Chips } from './components.js';

const COLOUR_OPTIONS = COLOURS.map((c) => ({ value: c.name, label: c.name, swatch: c.hex }));
const SECOND_COLOUR_OPTIONS = [{ value: 'none', label: 'none' }, ...COLOUR_OPTIONS];

/** Status line for Gemini tagging. ai: null | { status, error } ; hasKey: whether a key is saved. */
function AiBanner({ ai, hasKey, filledCount, uncertainCount, onRetry }) {
  if (hasKey === false) {
    return html`<p class="ai-banner muted small">Tip: add a Gemini key in Settings and the tags are filled in from the photo.</p>`;
  }
  if (!ai) return null;
  if (ai.status === 'running') {
    return html`<p class="ai-banner" role="status"><span class="spinner spinner-small" aria-hidden="true"></span> Gemini is reading the photo… You can start tapping; it will not overwrite your choices.</p>`;
  }
  if (ai.status === 'failed') {
    return html`<p class="ai-banner status-bad" role="status">${ai.error} ${onRetry && html`<button type="button" class="inline-link" onClick=${onRetry}>Try again</button>`}</p>`;
  }
  if (ai.status === 'done') {
    return html`
      <p class="ai-banner status-ok" role="status">
        Gemini filled ${filledCount} field${filledCount === 1 ? '' : 's'}. Check them${uncertainCount ? ', especially the ones marked "check"' : ''}, then save.
      </p>`;
  }
  return null;
}

/**
 * The tagging form. Owns its draft. onSubmit(draft) may throw; the message is shown.
 * Fields the owner taps are never overwritten, neither by sub-type defaults nor by Gemini.
 * ai: optional Gemini tagging state { status: 'running' | 'done' | 'failed', tags, uncertain, model, at, error }.
 */
export function ItemForm({
  initial, onSubmit, onCancel, submitLabel = 'Save', photoReady = true, ai = null, hasAiKey, onRetryAi,
}) {
  const [draft, setDraft] = useState(initial);
  const touched = useRef(new Set(
    Object.entries(initial)
      .filter(([, v]) => (Array.isArray(v) ? v.length : v && v !== 'none'))
      .map(([k]) => k),
  ));
  const [aiFilled, setAiFilled] = useState([]);
  const [problems, setProblems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ai || ai.status !== 'done') return;
    const { draft: merged, filled } = mergeSuggestion(draft, ai.tags, touched.current);
    const filledTags = Object.fromEntries(filled.map((field) => [field, ai.tags[field]]));
    setDraft({
      ...merged,
      ai_tags_json: JSON.stringify({ model: ai.model, at: ai.at, tags: filledTags, uncertain: ai.uncertain || [] }),
    });
    setAiFilled(filled);
    // draft is read once, when Gemini's answer arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ai]);

  const set = (field) => (value) => {
    touched.current.add(field);
    setDraft((current) => applyChange(current, field, value, touched.current));
    setProblems([]);
  };

  // "check" marks fields Gemini filled but was unsure about, until the owner taps them.
  const uncertain = ai && ai.status === 'done' ? (ai.uncertain || []) : [];
  const flag = (field) => (uncertain.includes(field) && aiFilled.includes(field) && !touched.current.has(field) ? 'check' : '');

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
  const flaggedCount = uncertain.filter((f) => aiFilled.includes(f)).length;

  return html`
    <form class="item-form" onSubmit=${submit}>
      ${(ai || hasAiKey === false) && html`
        <${AiBanner} ai=${ai} hasKey=${hasAiKey} filledCount=${aiFilled.length} uncertainCount=${flaggedCount} onRetry=${onRetryAi} />`}
      <${Chips} label="Category" options=${CATEGORIES} value=${draft.category} onChange=${set('category')} flag=${flag('category')} />
      ${draft.category && html`<${Chips} label="Type" options=${SUB_TYPES[draft.category]} value=${draft.sub_type} onChange=${set('sub_type')} flag=${flag('sub_type')} />`}
      <${Chips} label="Main colour" options=${COLOUR_OPTIONS} value=${draft.primary_colour} onChange=${set('primary_colour')} flag=${flag('primary_colour')} />
      <${Chips} label="Second colour" hint="stripes, checks or print" options=${SECOND_COLOUR_OPTIONS} value=${draft.secondary_colour} onChange=${set('secondary_colour')} flag=${flag('secondary_colour')} />
      <${Chips} label="Pattern" options=${PATTERNS} value=${draft.pattern} onChange=${set('pattern')} flag=${flag('pattern')} />
      ${patterned && html`<${Chips} label="Pattern scale" options=${PATTERN_SCALES} value=${draft.pattern_scale} onChange=${set('pattern_scale')} flag=${flag('pattern_scale')} />`}
      <${Chips} label="Fabric" options=${FABRICS} value=${draft.fabric} onChange=${set('fabric')} flag=${flag('fabric')} />
      <${Chips} label="Occasions it suits" hint="pick all that fit" options=${OCCASIONS} value=${draft.formality} multiple=${true} onChange=${set('formality')} flag=${flag('formality')} />
      <${Chips} label="Season" options=${SEASONS} value=${draft.season} onChange=${set('season')} flag=${flag('season')} />
      <${Chips} label="Tone" hint="light items are skipped on rainy days" options=${TONES} value=${draft.tone} onChange=${set('tone')} flag=${flag('tone')} />
      <${Chips} label="Fit" hint="optional" options=${FITS} value=${draft.fit} allowClear=${true} onChange=${set('fit')} />
      ${draft.category === 'Top' && html`<${Chips} label="Sleeve" hint="optional" options=${SLEEVES} value=${draft.sleeve} allowClear=${true} onChange=${set('sleeve')} flag=${flag('sleeve')} />`}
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
