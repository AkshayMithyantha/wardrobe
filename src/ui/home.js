import { html, useState, useEffect, useMemo, useRef } from '../../lib/preact-htm.js';
import { CATEGORIES, SUB_TYPES, WARDROBE_TARGETS, OCCASIONS } from '../vocab.js';
import { isRetired, describe } from '../items.js';
import { aiAccuracy } from '../ai/accuracy.js';
import {
  deriveItemState, laundryBasket, laundryReminder, todaysWear,
} from '../state.js';
import { getWeather, weatherRules } from '../weather.js';
import { generateOutfits, BATCH_SIZES, plainLine } from '../engine/generate.js';
import {
  appendEvent, undoEvent, canUndo, undoDeadline, appendFeedback, updateSetting,
} from '../events.js';
import { localDate } from '../dates.js';
import { Photo } from './components.js';
import { cachedReasons, writeReasons } from '../ai/reasons.js';
import { recordTiming, sinceLoad } from '../timings.js';
import { friendlyMessage } from './errors.js';

const FIELD_LABELS = {
  category: 'category', sub_type: 'type', primary_colour: 'main colour', secondary_colour: 'second colour',
  pattern: 'pattern', pattern_scale: 'pattern scale', fabric: 'fabric', formality: 'occasions',
  season: 'season', tone: 'tone', sleeve: 'sleeve',
};

const clock = (date) => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** The current time on every render, re-rendering every 30 s so Undo disappears on time. */
function useNow() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(timer);
  }, []);
  return new Date();
}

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

function LaundryPrompt({ reminder, busy, onYes, onNo }) {
  return html`
    <section class="card card-note" role="alertdialog" aria-label="Laundry reminder">
      <h2>Is the laundry done?</h2>
      <p class="muted">${reminder.days} days since the last wash, ${reminder.basket} item${reminder.basket === 1 ? '' : 's'} in the basket.</p>
      <div class="button-row">
        <button class="btn btn-primary" disabled=${busy} onClick=${onYes}>Yes, all clean</button>
        <button class="btn" disabled=${busy} onClick=${onNo}>Not yet</button>
      </div>
    </section>`;
}

function TodayCard({ event, itemsById, now, busy, inBasket, onUndo, onWash, onPickAnother }) {
  const top = itemsById.get(String(event.top_id));
  const bottom = itemsById.get(String(event.bottom_id));
  const shoes = itemsById.get(String(event.shoes_id));
  const washable = [top, bottom].filter((item) => item && !inBasket(item));
  const undoable = canUndo(event, now);
  const deadline = undoDeadline(event);
  const label = (item) => (item ? describe(item) : 'item no longer in the sheet');
  return html`
    <section class="card today">
      <h2>Wearing today${event.occasion ? ` · ${event.occasion}` : ''}</h2>
      <div class="outfit-photos">
        ${[top, bottom, shoes].map((item) => html`<${Photo} fileId=${item && item.photo_id} label=${label(item)} className="outfit-photo" />`)}
      </div>
      <p class="outfit-items">${top && bottom && shoes ? plainLine(top, bottom, shoes) : [top, bottom, shoes].map(label).join(' · ')}${event.belt ? html` <span class="belt">· ${event.belt} belt</span>` : ''}</p>
      ${undoable && html`
        <button class="btn" disabled=${busy} onClick=${onUndo}>Undo (until ${clock(deadline)})</button>`}
      <details class="details">
        <summary>Got dirty or wet?</summary>
        <p class="muted small">${washable.length
          ? `Sends it to the laundry basket now, even if it had wears left.${top && inBasket(top) ? ` The ${top.sub_type} is already there.` : ''}`
          : 'Both are already in the laundry basket.'}</p>
        <div class="button-row">
          ${washable.map((item) => html`<button class="btn" disabled=${busy} onClick=${() => onWash(item)}>Wash ${item.sub_type}</button>`)}
        </div>
      </details>
      <button class="inline-link small" onClick=${onPickAnother}>Pick another outfit for later today</button>
    </section>`;
}

function OutfitCard({ outfit, index, state, disabled, reason, onWear, onDislike }) {
  const disliked = state === 'disliked';
  return html`
    <article class=${`outfit ${disliked ? 'outfit-disliked' : ''}`} aria-label=${`Outfit ${index + 1}`}>
      <div class="outfit-photos">
        <${Photo} fileId=${outfit.top.photo_id} label=${describe(outfit.top)} className="outfit-photo" />
        <${Photo} fileId=${outfit.bottom.photo_id} label=${describe(outfit.bottom)} className="outfit-photo" />
        <${Photo} fileId=${outfit.shoes.photo_id} label=${describe(outfit.shoes)} className="outfit-photo" />
      </div>
      <p class="outfit-items">${outfit.summary} <span class="belt">· ${outfit.belt} belt</span></p>
      <p class=${`outfit-reason ${reason ? 'outfit-reason-ai' : ''}`}>${reason || outfit.reason}</p>
      <div class="outfit-actions">
        <button class="btn btn-primary" disabled=${disabled || disliked} onClick=${onWear}>
          ${state === 'wearing' ? 'Saving…' : 'Wear this'}
        </button>
        <button class="btn btn-quiet" disabled=${disabled || disliked} onClick=${onDislike} aria-label="Thumbs down: this pairing doesn't work">
          ${disliked ? 'Noted, shown less' : state === 'disliking' ? 'Saving…' : "👎 Doesn't work"}
        </button>
      </div>
    </article>
  `;
}

function LaundryCard({ basketItems, busy, onDone }) {
  if (!basketItems.length) return null;
  return html`
    <details class="card details-card">
      <summary>Laundry basket: ${basketItems.length} item${basketItems.length === 1 ? '' : 's'}</summary>
      <div class="basket">
        ${basketItems.map((item) => html`<${Photo} key=${item.id} fileId=${item.photo_id} label=${describe(item)} className="thumb" />`)}
      </div>
      <p class="muted small">Jeans and trousers with wears left stay in rotation and are not in the basket.</p>
      <button class="btn btn-primary" disabled=${busy} onClick=${onDone}>Laundry done</button>
    </details>`;
}

function CatalogueCard({ data, onNavigate }) {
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
      <button class="btn" onClick=${() => onNavigate('items')}>See items</button>
      <p class="muted small">Planned total about ${totalTarget}.</p>
    </details>
  `;
}

export function HomeScreen({ storage, data, onNavigate, onDataChange }) {
  const { settings } = data;
  const sheetId = storage.files.sheet.id;
  const now = useNow();
  const [weather, setWeather] = useState({ loading: true, rules: weatherRules(null, settings) });
  const [occasion, setOccasion] = useState('');
  const [shown, setShown] = useState(BATCH_SIZES[0]);
  const [frozenFeedback, setFrozenFeedback] = useState(data.feedback);
  const [cardStates, setCardStates] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pickAnother, setPickAnother] = useState(false);
  const [reasons, setReasons] = useState({});
  const [reasonNote, setReasonNote] = useState('');
  const requested = useRef(new Set());

  useEffect(() => {
    let alive = true;
    getWeather(settings).then((w) => { if (alive) setWeather({ loading: false, rules: weatherRules(w, settings) }); });
    return () => { alive = false; };
  }, [settings.lat, settings.lon, settings.sweater_below_c, settings.rain_prob_pct]);

  const itemsById = useMemo(() => new Map(data.items.map((item) => [String(item.id), item])), [data.items]);
  const live = useMemo(() => deriveItemState(data.items, data.wearLog, data.feedback, new Date()), [data.items, data.wearLog, data.feedback]);
  // Outfits are ranked with the feedback as it was when the occasion was picked, so a thumbs-down
  // marks the card instead of reshuffling the list under your finger.
  const forEngine = useMemo(() => deriveItemState(data.items, data.wearLog, frozenFeedback, new Date()), [data.items, data.wearLog, frozenFeedback]);

  const today = todaysWear(data.wearLog, now);
  const reminder = laundryReminder(live, data.wearLog, settings, now);
  const basketItems = laundryBasket(live).map((id) => itemsById.get(id)).filter(Boolean);
  const showPicker = !today || pickAnother;

  const result = useMemo(() => {
    if (!occasion || weather.loading || !showPicker) return null;
    return generateOutfits({
      items: data.items,
      states: forEngine.items,
      pairDislikes: forEngine.pairDislikes,
      settings,
      occasion,
      weather: weather.rules,
      now: new Date(),
    });
  }, [occasion, weather, forEngine, data.items, settings, showPicker]);

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(friendlyMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const choose = (next) => {
    setOccasion(next);
    setShown(BATCH_SIZES[0]);
    setFrozenFeedback(data.feedback);
    setCardStates({});
  };

  const wear = (outfit, index) => run(async () => {
    setCardStates((s) => ({ ...s, [outfit.key]: 'wearing' }));
    try {
      const event = await appendEvent(sheetId, {
        type: 'wear',
        occasion,
        top_id: outfit.top.id,
        bottom_id: outfit.bottom.id,
        shoes_id: outfit.shoes.id,
        belt: outfit.belt,
        fallback: result && result.fallback ? 'yes' : '',
        batch_rank: index + 1,
      });
      onDataChange((d) => ({ ...d, wearLog: [...d.wearLog, event] }));
      if (!today && sinceLoad() < 10 * 60 * 1000) recordTiming('wear', sinceLoad()); // a fresh morning open, not an app left open for hours
      setPickAnother(false);
      setOccasion('');
      window.scrollTo(0, 0);
    } finally {
      setCardStates((s) => ({ ...s, [outfit.key]: undefined }));
    }
  });

  const dislike = (outfit) => run(async () => {
    setCardStates((s) => ({ ...s, [outfit.key]: 'disliking' }));
    try {
      const row = await appendFeedback(sheetId, { top_id: outfit.top.id, bottom_id: outfit.bottom.id, shoes_id: outfit.shoes.id });
      onDataChange((d) => ({ ...d, feedback: [...d.feedback, row] }));
      setCardStates((s) => ({ ...s, [outfit.key]: 'disliked' }));
    } catch (err) {
      setCardStates((s) => ({ ...s, [outfit.key]: undefined }));
      throw err;
    }
  });

  const undo = () => run(async () => {
    const updated = await undoEvent(sheetId, today);
    onDataChange((d) => ({ ...d, wearLog: d.wearLog.map((e) => (e.event_id === updated.event_id ? updated : e)) }));
  });

  const wash = (item) => run(async () => {
    const field = item.category === 'Top' ? 'top_id' : 'bottom_id';
    const event = await appendEvent(sheetId, { type: 'early_wash', [field]: item.id });
    onDataChange((d) => ({ ...d, wearLog: [...d.wearLog, event] }));
  });

  const laundryDone = () => run(async () => {
    const event = await appendEvent(sheetId, { type: 'laundry_done' });
    onDataChange((d) => ({ ...d, wearLog: [...d.wearLog, event] }));
  });

  const snooze = () => run(async () => {
    const until = new Date(now);
    until.setDate(until.getDate() + settings.reminder_snooze_days);
    const value = await updateSetting(sheetId, 'reminder_snooze_until', localDate(until));
    onDataChange((d) => ({ ...d, settings: { ...d.settings, reminder_snooze_until: value } }));
  });

  const visible = result ? result.outfits.slice(0, shown) : [];
  const more = result && shown < result.outfits.length;
  const geminiKey = storage.config.geminiKey || '';
  const reasonId = (outfit) => `${occasion}|${outfit.key}`;

  // Gemini rewords each batch's facts into one sentence per card; plain sentences show until then
  // (and stay if Gemini is unavailable). Answers are cached for the day.
  useEffect(() => {
    if (!geminiKey || !visible.length || !occasion) return;
    const cached = cachedReasons(visible, occasion);
    if (Object.keys(cached).length) {
      setReasons((r) => ({ ...r, ...Object.fromEntries(Object.entries(cached).map(([k, v]) => [`${occasion}|${k}`, v])) }));
    }
    const missing = visible.filter((o) => !cached[o.key] && !requested.current.has(reasonId(o)));
    if (!missing.length) return;
    missing.forEach((o) => requested.current.add(reasonId(o)));
    const batches = new Map();
    missing.forEach((o) => batches.set(o.batch, [...(batches.get(o.batch) || []), o]));
    const w = weather.rules;
    const weatherText = w.known
      ? [w.temp7 !== null && w.temp7 !== undefined ? `${w.temp7}°C at 7 AM` : '', w.rainMax !== null && w.rainMax !== undefined ? `rain chance ${w.rainMax}%` : '', w.cold ? 'cold morning' : '', w.rainy ? 'rainy day' : ''].filter(Boolean).join(', ')
      : '';
    const forOccasion = occasion;
    batches.forEach((group) => {
      writeReasons(geminiKey, settings.gemini_model, group, { occasion: forOccasion, weatherText })
        .then((found) => {
          setReasons((r) => ({ ...r, ...Object.fromEntries(Object.entries(found).map(([k, v]) => [`${forOccasion}|${k}`, v])) }));
          setReasonNote('');
        })
        .catch((err) => {
          group.forEach((o) => requested.current.delete(`${forOccasion}|${o.key}`));
          setReasonNote(err.message || 'Gemini unavailable. Showing the plain reasons.');
        });
    });
    // runs when the visible cards change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, shown, occasion, geminiKey]);
  const notes = data.warnings || [];

  return html`
    ${notes.length > 0 && html`<section class="card card-note">${notes.map((note) => html`<p>${note}</p>`)}</section>`}
    ${error && html`<p class="status status-bad" role="alert">${error}</p>`}
    ${reminder.due && html`<${LaundryPrompt} reminder=${reminder} busy=${busy} onYes=${laundryDone} onNo=${snooze} />`}
    <${WeatherStrip} state=${weather} settings=${settings} />

    ${today && html`<${TodayCard}
      event=${today}
      itemsById=${itemsById}
      now=${now}
      busy=${busy}
      inBasket=${(item) => basketItems.some((b) => b.id === item.id)}
      onUndo=${undo}
      onWash=${wash}
      onPickAnother=${() => setPickAnother((v) => !v)}
    />`}

    ${showPicker && html`
      <section class="occasions" role="group" aria-label="Occasion">
        ${OCCASIONS.map((o) => html`
          <button class=${`occasion ${occasion === o ? 'on' : ''}`} aria-pressed=${occasion === o} onClick=${() => choose(o)}>${o}</button>
        `)}
      </section>
      ${!occasion && html`<p class="muted center-text">Pick ${today ? 'the occasion for later' : "today's occasion"}.</p>`}
      ${occasion && weather.loading && html`<p class="muted center-text">Checking the weather first…</p>`}
      ${result && result.fallback && result.outfits.length > 0 && html`
        <p class="status small">Fewer fresh options today, so recently worn items are allowed back sooner.</p>`}
      ${result && !result.outfits.length && html`
        <section class="card card-error"><h2>No outfit fits today</h2><p>${result.emptyReason}</p></section>`}
      ${reasonNote && visible.length > 0 && html`<p class="muted small">${reasonNote}</p>`}
      ${visible.map((outfit, i) => html`<${OutfitCard}
        key=${outfit.key}
        outfit=${outfit}
        index=${i}
        state=${cardStates[outfit.key]}
        reason=${reasons[reasonId(outfit)]}
        disabled=${busy}
        onWear=${() => wear(outfit, i)}
        onDislike=${() => dislike(outfit)}
      />`)}
      ${result && result.outfits.length > 0 && html`
        ${more
          ? html`<button class="btn" onClick=${() => setShown((n) => n + BATCH_SIZES[1])}>Show me others</button>`
          : html`<p class="muted small center-text">${result.outfits.length < 9
            ? `That is every good match for ${occasion} today (${result.outfits.length}).`
            : 'That is all 9 for today. Pick one of these.'}</p>`}
      `}
    `}

    <${LaundryCard} basketItems=${basketItems} busy=${busy} onDone=${laundryDone} />
    <${CatalogueCard} data=${data} onNavigate=${onNavigate} />
  `;
}

