// The outfit engine: a pure function. Items, their computed state, settings, occasion, weather and
// today go in; up to 9 ranked, varied outfits come out, each with the facts that made it win.
// It makes no network calls, so it is instant and gives the same answer on phone and laptop.

import { CATEGORIES } from '../vocab.js';
import { daysBetween, localDate } from '../dates.js';
import { STATUS } from '../state.js';
import { describe } from '../items.js';
import {
  occasionProblem, colourCheck, patternCheck, shoeCheck, beltFor,
} from './rules.js';
import { scoreOutfit } from './score.js';

export const BATCH_SIZES = [3, 2, 2, 2];
const MIN_OUTFITS = 3;
const NOUNS = { Top: ['top', 'tops'], Bottom: ['bottom', 'bottoms'], Shoes: ['pair of shoes', 'shoes'] };

/**
 * Builds the pool for one category, recording how many items survive each filter
 * so an empty result can say exactly why.
 */
function buildPool(category, ctx, windows) {
  const { items, states, occasion, weather, now } = ctx;
  const stages = [];
  let pool = items.filter((item) => item.category === category);
  const keep = (label, test) => {
    pool = pool.filter(test);
    stages.push({ label, count: pool.length });
  };
  keep('available', (item) => {
    const s = states.get(String(item.id));
    return s && (s.status === STATUS.clean || s.status === STATUS.rotation);
  });
  const beforeOccasion = pool;
  keep('occasion', (item) => occasionProblem(item, occasion) === '');
  const blocked = beforeOccasion
    .map((item) => ({ item, problem: occasionProblem(item, occasion) }))
    .filter(({ problem }) => problem && problem !== 'not tagged for this occasion');
  if (category === 'Top') keep('sweater', (item) => item.sub_type !== 'sweater' || weather.cold);
  if (weather.rainy) keep('rain', (item) => item.tone !== 'light');
  keep('window', (item) => {
    const s = states.get(String(item.id));
    if (category === 'Top') return !s.lastWorn || daysBetween(s.lastWorn, now) >= windows.top;
    if (category === 'Bottom') {
      if (s.status === STATUS.rotation) return true;
      return !s.lastWashed || daysBetween(s.lastWashed, now) >= windows.bottom;
    }
    return true;
  });
  return { pool, stages, blocked };
}

function diagnose(category, stages, ctx, windows, blocked = []) {
  const [one, many] = NOUNS[category];
  const empty = stages.find((stage) => stage.count === 0);
  switch (empty && empty.label) {
    case 'available': return `No clean ${many}: everything is in the laundry or retired.`;
    case 'occasion': return blocked.length
      ? `Your ${ctx.occasion} ${many} are blocked by a rule: ${blocked.map(({ item, problem }) => `${describe(item)} (${problem})`).join('; ')}.`
      : `No clean ${many} are tagged for ${ctx.occasion}. Add the occasion to the right items in Items.`;
    case 'sweater': return `Only sweaters are left for ${ctx.occasion}, and it is too warm for one.`;
    case 'rain': return `Rain is likely, and every ${ctx.occasion} ${one} that is clean is light-toned.`;
    case 'window': return category === 'Top'
      ? `Every ${ctx.occasion} top was worn in the last ${windows.top} days.`
      : `Every ${ctx.occasion} bottom was washed in the last ${windows.bottom} days and is resting.`;
    default: return `No ${many} available.`;
  }
}

function buildCandidates(ctx, windows) {
  const pools = {};
  for (const category of CATEGORIES) {
    const { pool, stages, blocked } = buildPool(category, ctx, windows);
    if (!pool.length) return { candidates: [], diagnosis: diagnose(category, stages, ctx, windows, blocked) };
    pools[category] = pool;
  }

  const failures = new Map();
  const fail = (reason) => failures.set(reason, (failures.get(reason) || 0) + 1);
  const candidates = [];
  for (const top of pools.Top) {
    for (const bottom of pools.Bottom) {
      const colourPair = colourCheck(top, bottom, { primary_colour: 'none', secondary_colour: 'none' });
      if (!colourPair.ok) { fail('colours'); continue; }
      for (const shoes of pools.Shoes) {
        const colours = colourCheck(top, bottom, shoes);
        if (!colours.ok) { fail('colours'); continue; }
        if (!patternCheck(top, bottom, shoes).ok) { fail('patterns'); continue; }
        if (!shoeCheck(bottom, shoes, ctx.occasion).ok) { fail('shoes'); continue; }
        const { score, parts } = scoreOutfit(top, bottom, shoes, ctx);
        candidates.push({ top, bottom, shoes, score, parts, colours });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);

  let diagnosis = '';
  if (!candidates.length) {
    const most = [...failures.entries()].sort((a, b) => b[1] - a[1])[0];
    const why = { colours: 'the colours clash', patterns: 'there are too many patterns', shoes: "the shoes don't suit the bottoms" }[most && most[0]];
    diagnosis = `Clean items exist, but no combination passes the outfit rules (most often ${why || 'the rules'}).`;
  }
  return { candidates, diagnosis };
}

/**
 * Walks the ranked list into batches: a top appears once in all 9; within a batch a bottom appears
 * at most twice and each pair of shoes once (relaxed only when the wardrobe cannot fill the batch).
 */
export function pickDiverse(candidates, sizes = BATCH_SIZES) {
  const usedTops = new Set();
  const picked = [];
  sizes.forEach((size, batchIndex) => {
    const batch = [];
    const bottoms = new Map();
    const shoes = new Set();
    for (const strict of [true, false]) {
      for (const c of candidates) {
        if (batch.length >= size) break;
        if (usedTops.has(c.top.id) || batch.includes(c)) continue;
        if (strict && ((bottoms.get(c.bottom.id) || 0) >= 2 || shoes.has(c.shoes.id))) continue;
        batch.push(c);
        usedTops.add(c.top.id);
        bottoms.set(c.bottom.id, (bottoms.get(c.bottom.id) || 0) + 1);
        shoes.add(c.shoes.id);
      }
    }
    batch.forEach((c) => picked.push({ ...c, batch: batchIndex }));
  });
  return picked;
}

const capitalise = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text);

/** The facts that made an outfit win (also what Gemini will turn into a sentence in Milestone 7). */
export function outfitFacts(outfit, ctx) {
  const { top, bottom, shoes, colours } = outfit;
  const st = (item) => ctx.states.get(String(item.id));
  const facts = [];
  facts.push(colours.accents.length
    ? `${colours.accents.join(' and ')} accent on ${colours.anchor}`
    : `all-neutral ${top.primary_colour} and ${bottom.primary_colour}`);
  const topState = st(top);
  facts.push(topState.lastWorn
    ? `${top.sub_type} last worn ${daysBetween(topState.lastWorn, ctx.now)} days ago`
    : `${top.sub_type} not worn yet`);
  const bottomState = st(bottom);
  if (bottomState.status === STATUS.rotation) {
    facts.push(`${bottom.sub_type} already in rotation, ${bottomState.wearsLeft} wear${bottomState.wearsLeft === 1 ? '' : 's'} left`);
  }
  if (ctx.weather.known && ctx.weather.cold && top.sub_type === 'sweater') facts.push(`${ctx.weather.temp7}°C at 7 AM`);
  if (ctx.weather.known && ctx.weather.rainy) facts.push('rain likely, so dark tones only');
  return facts;
}

/** The outfit in plain words, e.g. "Navy checks shirt, beige trousers & brown loafers". */
export function plainLine(top, bottom, shoes) {
  return capitalise(`${describe(top)}, ${describe(bottom)} & ${describe(shoes)}`);
}

/** Plain sentence from the facts: shown when Gemini's line is unavailable (and until Milestone 7). */
export function templateReason(facts) {
  return `${capitalise(facts.join('; '))}.`;
}

/**
 * Main entry. ctx: { items, states, pairDislikes, settings, occasion, weather, now }
 * Returns { outfits, fallback, emptyReason, candidateCount }.
 */
export function generateOutfits(input) {
  const { settings } = input;
  const ctx = {
    ...input,
    dislikeLimit: settings.declutter_dislikes,
    dateKey: localDate(input.now),
    cold: input.weather.cold,
  };
  const normal = { top: settings.top_repeat_days, bottom: settings.bottom_rest_days };
  let result = buildCandidates(ctx, normal);
  let fallback = false;
  const distinctTops = (list) => new Set(list.map((c) => c.top.id)).size;

  if (distinctTops(result.candidates) < MIN_OUTFITS) {
    const shorter = {
      top: Math.max(0, normal.top - settings.fallback_shorten_days),
      bottom: Math.max(0, normal.bottom - settings.fallback_shorten_days),
    };
    const relaxed = buildCandidates(ctx, shorter);
    if (distinctTops(relaxed.candidates) > distinctTops(result.candidates)) {
      result = relaxed;
      fallback = true;
    } else if (!result.candidates.length) {
      result = relaxed;
    }
  }

  const outfits = pickDiverse(result.candidates).map((outfit) => {
    const facts = outfitFacts(outfit, ctx);
    return {
      key: `${outfit.top.id}|${outfit.bottom.id}|${outfit.shoes.id}`,
      top: outfit.top,
      bottom: outfit.bottom,
      shoes: outfit.shoes,
      belt: beltFor(outfit.shoes),
      score: outfit.score,
      parts: outfit.parts,
      batch: outfit.batch,
      facts,
      reason: templateReason(facts),
      summary: plainLine(outfit.top, outfit.bottom, outfit.shoes),
    };
  });

  return {
    outfits,
    fallback,
    emptyReason: outfits.length ? '' : result.diagnosis,
    candidateCount: result.candidates.length,
  };
}
