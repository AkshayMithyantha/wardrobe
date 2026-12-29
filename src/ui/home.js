import { html } from '../../lib/preact-htm.js';
import { CATEGORIES, SUB_TYPES, WARDROBE_TARGETS } from '../vocab.js';
import { isRetired } from '../items.js';
import { TAB_ORDER, SETTINGS } from '../schema.js';
import { aiAccuracy } from '../ai/accuracy.js';

const FIELD_LABELS = {
  category: 'category', sub_type: 'type', primary_colour: 'main colour', secondary_colour: 'second colour',
  pattern: 'pattern', pattern_scale: 'pattern scale', fabric: 'fabric', formality: 'occasions',
  season: 'season', tone: 'tone', sleeve: 'sleeve',
};

function AiAccuracyLine({ items }) {
  const acc = aiAccuracy(items);
  if (acc.rate === null) return null;
  const worst = acc.worstField && acc.perField[acc.worstField];
  const worstText = worst && worst.kept < worst.suggested
    ? ` Most often corrected: ${FIELD_LABELS[acc.worstField] || acc.worstField} (${worst.suggested - worst.kept} of ${worst.suggested}).`
    : '';
  return html`<p class="muted small">Gemini tags kept as suggested: ${Math.round(acc.rate * 100)}% of ${acc.suggested} across ${acc.items} item${acc.items === 1 ? '' : 's'}.${worstText}</p>`;
}

/** Until outfits arrive (Milestone 5), Home tracks cataloguing progress. */
export function HomeScreen({ storage, data, onNavigate }) {
  const active = data.items.filter((item) => !isRetired(item));
  const totalTarget = Object.values(WARDROBE_TARGETS).reduce((a, b) => a + b, 0);

  const notes = [];
  if (storage.created) {
    notes.push(`Created your Wardrobe folder and data sheet (${TAB_ORDER.length} tabs, ${SETTINGS.length} settings) in Google Drive.`);
  } else {
    if (data.repaired.tabsAdded.length) notes.push(`Added missing tabs: ${data.repaired.tabsAdded.join(', ')}.`);
    if (data.repaired.settingsAdded.length) notes.push(`Added new settings with defaults: ${data.repaired.settingsAdded.join(', ')}.`);
  }
  data.warnings.forEach((w) => notes.push(w));

  return html`
    ${notes.length > 0 && html`<section class="card card-note">${notes.map((note) => html`<p>${note}</p>`)}</section>`}
    <section class="card">
      <h1>Catalogue: ${active.length} of about ${totalTarget}</h1>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax=${totalTarget} aria-valuenow=${active.length}>
        <span style=${`width:${Math.min(100, Math.round((active.length / totalTarget) * 100))}%`}></span>
      </div>
      <ul class="checks">
        ${CATEGORIES.map((category) => {
          const inCategory = active.filter((item) => item.category === category);
          const breakdown = SUB_TYPES[category]
            .map((sub) => [sub, inCategory.filter((item) => item.sub_type === sub).length])
            .filter(([, n]) => n > 0)
            .map(([sub, n]) => `${n} ${sub}`)
            .join(' · ');
          const done = inCategory.length >= WARDROBE_TARGETS[category];
          return html`
            <li>
              <span class=${`check-mark ${done ? 'ok' : 'todo'}`} aria-hidden="true">${done ? '✓' : '•'}</span>
              <span>${category}s: ${inCategory.length} of ${WARDROBE_TARGETS[category]}</span>
              <span class="check-detail">${breakdown || 'none yet'}</span>
            </li>`;
        })}
      </ul>
      <${AiAccuracyLine} items=${active} />
      <div class="button-row">
        <button class="btn btn-primary" onClick=${() => onNavigate('add')}>Add item</button>
        <button class="btn" onClick=${() => onNavigate('items')}>See items</button>
      </div>
    </section>
    <p class="muted small">Outfits arrive in Milestone 5, once the wardrobe is catalogued.</p>
  `;
}
