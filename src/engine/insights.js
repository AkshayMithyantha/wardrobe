// Insights: what is being ignored, what could go, what never matches, and how well suggestions land.
// Everything is computed from the items, their replayed state and the Wear log; nothing is stored.

import { OCCASIONS } from '../vocab.js';
import { isRetired } from '../items.js';
import { isActiveEvent } from '../state.js';
import { daysBetween, parseDate } from '../dates.js';
import {
  occasionProblem, colourCheck, patternCheck, shoeCheck,
} from './rules.js';

const LIST_SIZE = 5;
const NEW_ITEM_GRACE_DAYS = 14;

/**
 * For every active item and every occasion it is tagged for: how many valid outfits it can be part of,
 * ignoring laundry, repeat windows and weather. Returns Map<id, { [occasion]: count }>.
 */
export function compatibility(items) {
  const active = items.filter((item) => !isRetired(item));
  const counts = new Map(active.map((item) => [String(item.id), {}]));
  for (const occasion of OCCASIONS) {
    const pool = (category) => active.filter((item) => item.category === category && occasionProblem(item, occasion) === '');
    const tops = pool('Top');
    const bottoms = pool('Bottom');
    const shoes = pool('Shoes');
    [...tops, ...bottoms, ...shoes].forEach((item) => { counts.get(String(item.id))[occasion] = 0; });
    for (const top of tops) {
      for (const bottom of bottoms) {
        for (const pair of shoes) {
          if (!colourCheck(top, bottom, pair).ok || !patternCheck(top, bottom, pair).ok || !shoeCheck(bottom, pair).ok) continue;
          [top, bottom, pair].forEach((item) => { counts.get(String(item.id))[occasion] += 1; });
        }
      }
    }
  }
  return counts;
}

/**
 * Returns {
 *   neglected:  [{ item, days, neverWorn }]   not worn (or, if never worn, not since added) for neglected_days
 *   declutter:  [{ item, days, dislikes, why }] not worn for declutter_days, or declutter_dislikes thumbs-down
 *   noGoodMatch:[{ item, occasions }]           tagged occasions where it can never form a valid outfit (or no tags)
 *   mostWorn, leastWorn: [{ item, wears, lastWorn }]
 *   picks: { wears, ranked, inFirstThree, thisMonth }
 *   historyStart: Date | null
 * }
 */
export function computeInsights({ items, derived, wearLog, settings, now = new Date() }) {
  const active = items.filter((item) => !isRetired(item));
  const state = (item) => derived.items.get(String(item.id));
  const sinceDays = (item) => {
    const s = state(item);
    const ref = (s && s.lastWorn) || parseDate(item.added_on);
    return ref ? daysBetween(ref, now) : null;
  };

  const neglected = active
    .map((item) => ({ item, days: sinceDays(item), neverWorn: !(state(item) && state(item).lastWorn) }))
    .filter(({ days }) => days !== null && days >= settings.neglected_days)
    .sort((a, b) => b.days - a.days);

  const declutter = active
    .map((item) => {
      const days = sinceDays(item);
      const dislikes = state(item) ? state(item).dislikes : 0;
      const why = [];
      if (days !== null && days >= settings.declutter_days) why.push(`not worn for ${days} days`);
      if (dislikes >= settings.declutter_dislikes) why.push(`${dislikes} thumbs-down`);
      return { item, days, dislikes, why };
    })
    .filter(({ why }) => why.length)
    .sort((a, b) => (b.dislikes - a.dislikes) || ((b.days || 0) - (a.days || 0)));

  const compat = compatibility(items);
  const noGoodMatch = active
    .map((item) => {
      const counts = compat.get(String(item.id)) || {};
      const tagged = Object.keys(counts);
      const dead = tagged.filter((occasion) => counts[occasion] === 0);
      return { item, occasions: tagged.length ? dead : ['no occasion tagged'] };
    })
    .filter(({ occasions }) => occasions.length);

  const withWears = active.map((item) => ({ item, wears: state(item) ? state(item).wearTotal : 0, lastWorn: state(item) ? state(item).lastWorn : null }));
  const anyWear = withWears.some((w) => w.wears > 0);
  const mostWorn = withWears.filter((w) => w.wears > 0).sort((a, b) => b.wears - a.wears || (b.lastWorn - a.lastWorn)).slice(0, LIST_SIZE);
  const leastWorn = anyWear
    ? withWears
      .filter(({ item }) => { const added = parseDate(item.added_on); return !added || daysBetween(added, now) >= NEW_ITEM_GRACE_DAYS; })
      .sort((a, b) => a.wears - b.wears || ((a.lastWorn ? a.lastWorn.getTime() : 0) - (b.lastWorn ? b.lastWorn.getTime() : 0)))
      .slice(0, LIST_SIZE)
    : [];

  const wears = wearLog.filter((e) => String(e.type).trim() === 'wear' && isActiveEvent(e));
  const ranked = wears.filter((e) => Number(e.batch_rank) >= 1);
  const picks = {
    wears: wears.length,
    ranked: ranked.length,
    inFirstThree: ranked.filter((e) => Number(e.batch_rank) <= 3).length,
    thisMonth: wears.filter((e) => {
      const d = parseDate(e.at);
      return d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    }).length,
  };

  const dates = [
    ...wearLog.map((e) => parseDate(e.at)),
    ...active.map((item) => parseDate(item.added_on)),
  ].filter(Boolean);
  const historyStart = dates.length ? new Date(Math.min(...dates)) : null;

  return { neglected, declutter, noGoodMatch, mostWorn, leastWorn, picks, historyStart };
}
