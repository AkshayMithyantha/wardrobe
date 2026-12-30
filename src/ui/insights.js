import { html, useMemo } from '../../lib/preact-htm.js';
import { describe } from '../items.js';
import { deriveItemState } from '../state.js';
import { computeInsights } from '../engine/insights.js';
import { localDate } from '../dates.js';
import { Photo } from './components.js';

function ItemRows({ rows, detail, onOpenItem }) {
  return html`
    <ul class="item-list">
      ${rows.map((row) => html`
        <li key=${row.item.id}>
          <button class="item-row" onClick=${() => onOpenItem(row.item.id)}>
            <${Photo} fileId=${row.item.photo_id} label=${describe(row.item)} className="thumb" />
            <span class="item-text">
              <span class="item-title">${describe(row.item)}</span>
              <span class="muted small">${row.item.id} · ${detail(row)}</span>
            </span>
          </button>
        </li>`)}
    </ul>`;
}

function Section({ title, count, children, empty }) {
  return html`
    <section class="card card-tight">
      <h2>${title}${count !== undefined ? html` <span class="muted">${count}</span>` : ''}</h2>
      ${count === 0 ? html`<p class="muted small">${empty}</p>` : children}
    </section>`;
}

const ago = (date, now) => {
  if (!date) return 'never';
  const days = Math.round((now - date) / 86400000);
  return days <= 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`;
};

export function InsightsScreen({ data, onOpenItem }) {
  const now = new Date();
  const { settings } = data;
  const insights = useMemo(() => {
    const derived = deriveItemState(data.items, data.wearLog, data.feedback, now);
    return computeInsights({ items: data.items, derived, wearLog: data.wearLog, settings, now });
    // recomputed when the data changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.items, data.wearLog, data.feedback, settings]);
  const { neglected, declutter, noGoodMatch, mostWorn, leastWorn, picks, historyStart } = insights;
  const startText = historyStart ? localDate(historyStart) : 'today';
  const neglectFrom = historyStart ? new Date(historyStart.getTime() + settings.neglected_days * 86400000) : null;

  return html`
    <section class="card">
      <h1>Insights</h1>
      ${picks.wears
        ? html`<p>${picks.thisMonth} outfit${picks.thisMonth === 1 ? '' : 's'} worn this month, ${picks.wears} in all.
            ${picks.ranked ? html` Picked from the first 3 suggestions: <strong>${picks.inFirstThree} of ${picks.ranked}</strong>.` : ''}</p>`
        : html`<p class="muted">No outfits worn yet. These lists fill in as you use Wear this.</p>`}
      <p class="muted small">Tracking since ${startText}. Tap any item to open it, then edit, retire or send it to wash.</p>
    </section>

    <${Section} title="No good match" count=${noGoodMatch.length}
      empty="Every item can form at least one valid outfit for each occasion it is tagged for.">
      <p class="muted small">Tagged for an occasion but never part of a valid outfit there (colour, pattern or shoe rules). Retag it, or it simply never appears.</p>
      <${ItemRows} rows=${noGoodMatch} onOpenItem=${onOpenItem} detail=${(r) => r.occasions.join(', ')} />
    <//>

    <${Section} title=${`Neglected (${settings.neglected_days}+ days)`} count=${neglected.length}
      empty=${neglectFrom && neglectFrom > now
        ? `Nothing yet: an item counts once it has gone ${settings.neglected_days} days unworn, so the first ones can appear from ${localDate(neglectFrom)}.`
        : 'Everything has been worn recently.'}>
      <${ItemRows} rows=${neglected} onOpenItem=${onOpenItem} detail=${(r) => (r.neverWorn ? `never worn, added ${r.days} days ago` : `last worn ${r.days} days ago`)} />
    <//>

    <${Section} title="Declutter" count=${declutter.length}
      empty=${`Nothing to let go: no item is unworn for ${settings.declutter_days} days or has ${settings.declutter_dislikes} thumbs-down.`}>
      <p class="muted small">Candidates to give away or retire. Your call: retiring keeps the history.</p>
      <${ItemRows} rows=${declutter} onOpenItem=${onOpenItem} detail=${(r) => r.why.join(', ')} />
    <//>

    <${Section} title="Most worn" count=${mostWorn.length} empty="Nothing worn yet.">
      <${ItemRows} rows=${mostWorn} onOpenItem=${onOpenItem} detail=${(r) => `${r.wears} wear${r.wears === 1 ? '' : 's'}, last ${ago(r.lastWorn, now)}`} />
    <//>

    <${Section} title="Least worn" count=${leastWorn.length} empty="Appears once you have worn a few outfits (items added in the last 2 weeks are left out).">
      <${ItemRows} rows=${leastWorn} onOpenItem=${onOpenItem} detail=${(r) => (r.wears ? `${r.wears} wear${r.wears === 1 ? '' : 's'}, last ${ago(r.lastWorn, now)}` : 'not worn yet')} />
    <//>
  `;
}
