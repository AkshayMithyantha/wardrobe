import { html, useState, useEffect, useMemo } from '../../lib/preact-htm.js';
import { CATEGORIES, SUB_TYPES, WARDROBE_TARGETS, OCCASIONS } from '../vocab.js';
import { isRetired, describe } from '../items.js';
import { TAB_ORDER, SETTINGS } from '../schema.js';
import { aiAccuracy } from '../ai/accuracy.js';
import { deriveItemState } from '../state.js';
import { getWeather, weatherRules } from '../weather.js';
import { generateOutfits, BATCH_SIZES } from '../engine/generate.js';
import { Photo } from './components.js';

const FIELD_LABELS = {
  category: 'category', sub_type: 'type', primary_colour: 'main colour', secondary_colour: 'second colour',
  pattern: 'pattern', pattern_scale: 'pattern scale', fabric: 'fabric', formality: 'occasions',
  season: 'season', tone: 'tone', sleeve: 'sleeve',
};

function WeatherStrip({ state, settings }) {
  if (state.loading) return html`<p class="weather muted small">Checking ${settings.city} weather…</p>`;
  const w = state.rules;
  if (!w.known) return html`<p class="weather muted small">Weather unavailable, so sweater and rain rules are off today.</p>`;
  const bits = [];
  if (w.temp7 !== null && w.temp7 !== undefined) bits.push(`${w.temp7}°C at 7 AM`);
  if (w.rainMax !== null && w.rainMax !== undefined) bits.push(`rain ${w.rainMax}%`);
  const effects = [];
  if (w.cold) effects.push('sweater weather');
  if (w.rainy) effects.push('no light tones');
  return html`
    <p class="weather small">
      <span>${settings.city} · ${bits.join(' · ')}</span>
      ${effects.length > 0 && html`<span class="weather-effect">${effects.join(' · ')}</span>`}
      ${w.stale && html`<span class="muted"> (from ${w.date}, today's forecast unavailable)</span>`}
    </p>`;
}

function OutfitCard({ outfit, index }) {
  return html`
    <article class="outfit" aria-label=${`Outfit ${index + 1}`}>
      <div class="outfit-photos">
        <${Photo} fileId=${outfit.top.photo_id} label=${describe(outfit.top)} className="outfit-photo" />
        <${Photo} fileId=${outfit.bottom.photo_id} label=${describe(outfit.bottom)} className="outfit-photo" />
        <${Photo} fileId=${outfit.shoes.photo_id} label=${describe(outfit.shoes)} className="outfit-photo" />
      </div>
      <p class="outfit-items">${outfit.summary} · <span class="belt">${outfit.belt} belt</span></p>
      <p class="outfit-reason">${outfit.reason}</p>
    </article>
  `;
}

function CatalogueCard({ storage, data, onNavigate }) {
  const active = data.items.filter((item) => !isRetired(item));
  const totalTarget = Object.values(WARDROBE_TARGETS).reduce((a, b) => a + b, 0);
  const acc = aiAccuracy(active);
  const worst = acc.worstField && acc.perField[acc.worstField];
  return html`
    <details class="card details-card">
      <summary>Wardrobe: ${active.length} active items</summary>
      <ul class="checks">
        ${CATEGORIES.map((category) => {
          const inCategory = active.filter((item) => item.category === category);
          const breakdown = SUB_TYPES[category]
            .map((sub) => [sub, inCategory.filter((item) => item.sub_type === sub).length])
            .filter(([, n]) => n > 0)
            .map(([sub, n]) => `${n} ${sub}`)
            .join(' · ');
          return html`
            <li>
              <span class="check-mark ok" aria-hidden="true">${inCategory.length}</span>
              <span>${category}s (planned ${WARDROBE_TARGETS[category]})</span>
              <span class="check-detail">${breakdown || 'none yet'}</span>
            </li>`;
        })}
      </ul>
      ${acc.rate !== null && html`
        <p class="muted small">Gemini tags kept as suggested: ${Math.round(acc.rate * 100)}% of ${acc.suggested}.
          ${worst && worst.kept < worst.suggested ? ` Most corrected: ${FIELD_LABELS[acc.worstField]}.` : ''}</p>`}
      ${storage.created && html`<p class="muted small">Created your Wardrobe folder and data sheet (${TAB_ORDER.length} tabs, ${SETTINGS.length} settings).</p>`}
      <button class="btn" onClick=${() => onNavigate('items')}>See items</button>
      <p class="muted small">Planned total about ${totalTarget}.</p>
    </details>
  `;
}

export function HomeScreen({ storage, data, onNavigate }) {
  const { settings } = data;
  const [weather, setWeather] = useState({ loading: true, rules: weatherRules(null, settings) });
  const [occasion, setOccasion] = useState('');
  const [shown, setShown] = useState(BATCH_SIZES[0]);

  useEffect(() => {
    let alive = true;
    getWeather(settings).then((w) => { if (alive) setWeather({ loading: false, rules: weatherRules(w, settings) }); });
    return () => { alive = false; };
  }, [settings.lat, settings.lon, settings.sweater_below_c, settings.rain_prob_pct]);

  const derived = useMemo(
    () => deriveItemState(data.items, data.wearLog, data.feedback),
    [data.items, data.wearLog, data.feedback],
  );

  const result = useMemo(() => {
    if (!occasion || weather.loading) return null;
    return generateOutfits({
      items: data.items,
      states: derived.items,
      pairDislikes: derived.pairDislikes,
      settings,
      occasion,
      weather: weather.rules,
      now: new Date(),
    });
  }, [occasion, weather, derived, data.items, settings]);

  const choose = (next) => {
    setOccasion(next);
    setShown(BATCH_SIZES[0]);
  };

  const visible = result ? result.outfits.slice(0, shown) : [];
  const more = result && shown < result.outfits.length;
  const step = BATCH_SIZES[1];

  const notes = data.warnings || [];

  return html`
    ${notes.length > 0 && html`<section class="card card-note">${notes.map((note) => html`<p>${note}</p>`)}</section>`}
    <${WeatherStrip} state=${weather} settings=${settings} />
    <section class="occasions" role="group" aria-label="Occasion">
      ${OCCASIONS.map((o) => html`
        <button class=${`occasion ${occasion === o ? 'on' : ''}`} aria-pressed=${occasion === o} onClick=${() => choose(o)}>${o}</button>
      `)}
    </section>

    ${!occasion && html`<p class="muted center-text">Pick today's occasion.</p>`}
    ${occasion && weather.loading && html`<p class="muted center-text">Checking the weather first…</p>`}

    ${result && result.fallback && result.outfits.length > 0 && html`
      <p class="status small">Fewer fresh options today, so recently worn items are allowed back sooner.</p>`}
    ${result && !result.outfits.length && html`
      <section class="card card-error"><h2>No outfit fits today</h2><p>${result.emptyReason}</p></section>`}

    ${visible.map((outfit, i) => html`<${OutfitCard} key=${outfit.key} outfit=${outfit} index=${i} />`)}

    ${result && result.outfits.length > 0 && html`
      ${more
        ? html`<button class="btn" onClick=${() => setShown((n) => n + step)}>Show me others</button>`
        : html`<p class="muted small center-text">${result.outfits.length < 9
          ? `That is every good match for ${occasion} today (${result.outfits.length}).`
          : 'That is all 9 for today. Pick one of these.'}</p>`}
      <p class="muted small center-text">Wear this, Undo and laundry tracking arrive in Milestone 6.</p>
    `}

    <${CatalogueCard} storage=${storage} data=${data} onNavigate=${onNavigate} />
  `;
}
