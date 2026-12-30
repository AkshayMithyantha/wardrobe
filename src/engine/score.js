// Ranking. Higher scores show first. Weights are meant to be tuned after a couple of weeks of use.

import { daysBetween } from '../dates.js';
import { pairKey, STATUS } from '../state.js';

export const WEIGHTS = {
  top: 40, // tops rotate most, so their freshness counts most
  bottom: 25,
  shoes: 10,
  rotation: 20, // bottom already in rotation (worn, wears left): use it up
  sweater: 15, // cold morning and the top is a sweater
  pairDislike: 30, // per thumbs-down on this top–bottom pair
  itemDislike: 15, // per item in the outfit with too many thumbs-down
  jitter: 3, // date-seeded tie-breaker, same on every device that day
};

const FRESH_DAYS_CAP = 60;
const WEAR90_CAP = 6;

/** 0–1: 60% days since last worn (capped at 60), 40% how rarely it was worn in the last 90 days. */
export function freshness(state, now) {
  const days = state.lastWorn ? Math.min(FRESH_DAYS_CAP, Math.max(0, daysBetween(state.lastWorn, now))) : FRESH_DAYS_CAP;
  return 0.6 * (days / FRESH_DAYS_CAP) + 0.4 * (1 - Math.min(state.wear90, WEAR90_CAP) / WEAR90_CAP);
}

/** Deterministic 0–1 value from a string (FNV-1a). */
export function seeded(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}

/**
 * ctx: { states, pairDislikes, cold, dislikeLimit, dateKey, now }
 * Returns { score, parts } where parts explains the number.
 */
export function scoreOutfit(top, bottom, shoes, ctx) {
  const st = (item) => ctx.states.get(String(item.id));
  const parts = {
    top: WEIGHTS.top * freshness(st(top), ctx.now),
    bottom: WEIGHTS.bottom * freshness(st(bottom), ctx.now),
    shoes: WEIGHTS.shoes * freshness(st(shoes), ctx.now),
    rotation: st(bottom).status === STATUS.rotation ? WEIGHTS.rotation : 0,
    sweater: ctx.cold && top.sub_type === 'sweater' ? WEIGHTS.sweater : 0,
    pairDislike: -WEIGHTS.pairDislike * (ctx.pairDislikes.get(pairKey(top.id, bottom.id)) || 0),
    itemDislike: -WEIGHTS.itemDislike * [top, bottom, shoes].filter((item) => st(item).dislikes >= ctx.dislikeLimit).length,
    jitter: WEIGHTS.jitter * seeded(`${ctx.dateKey}|${top.id}|${bottom.id}|${shoes.id}`),
  };
  const score = Object.values(parts).reduce((sum, value) => sum + value, 0);
  return { score, parts };
}
