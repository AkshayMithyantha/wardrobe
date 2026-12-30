// Hard rules. An outfit that fails any of these is never shown, whatever its score.
// Every table here is meant to be tuned: change a line, commit, and the next app open uses it.

import { colour } from './colours.js';

export const CASUAL_OCCASIONS = new Set(['Business Casual', 'Pub Dinner', 'Weekend Casual']);

/** Top colour + bottom colour pairs that are blocked even though both are neutrals. */
export const CLASHES = [
  ['black', 'navy'],
  ['navy', 'black'],
  ['brown', 'black'],
  ['black', 'brown'],
];

/**
 * Bottom colour → shoe colours that always work, and whether clean casual sneakers
 * (white, cream, grey, beige, light blue, navy) also work on casual occasions.
 */
export const SHOE_RULES = {
  black: { shoes: ['black'], casualSneakers: false },
  charcoal: { shoes: ['black'], casualSneakers: false },
  grey: { shoes: ['black', 'brown'], casualSneakers: true },
  navy: { shoes: ['brown', 'tan', 'black'], casualSneakers: true },
  beige: { shoes: ['brown', 'tan'], casualSneakers: true },
  khaki: { shoes: ['brown', 'tan'], casualSneakers: true },
  olive: { shoes: ['brown', 'tan'], casualSneakers: true },
  'light denim': { shoes: ['brown', 'tan', 'black'], casualSneakers: true },
  'mid denim': { shoes: ['brown', 'tan', 'black'], casualSneakers: true },
  'dark denim': { shoes: ['brown', 'tan', 'black'], casualSneakers: true },
};
const DEFAULT_SHOE_RULE = { shoes: ['brown', 'tan'], casualSneakers: true };
const CASUAL_SNEAKER_COLOURS = new Set(['white', 'cream', 'grey', 'beige', 'light blue', 'navy']);
const BROWN_SHOES = new Set(['brown', 'tan']);

const MAX_ANALOGOUS_DEGREES = 45;

const isPatterned = (item) => Boolean(item.pattern) && item.pattern !== 'solid';
const occasionsOf = (item) => String(item.formality || '').split(',').map((o) => o.trim()).filter(Boolean);

/**
 * Does this item suit the occasion? The owner's occasion tags decide; a few guards stop
 * clear mismatches that a mis-tag would otherwise let through. Returns '' when it fits, else a reason.
 */
export function occasionProblem(item, occasion) {
  if (!occasionsOf(item).includes(occasion)) return 'not tagged for this occasion';
  if (occasion === 'Business Formal') {
    if (item.category === 'Top') {
      if (!['shirt', 'sweater'].includes(item.sub_type)) return 'only shirts or sweaters for Business Formal';
      if (['graphic', 'print'].includes(item.pattern) || item.pattern_scale === 'bold') return 'Business Formal tops are solid or subtly patterned';
    }
    if (item.category === 'Bottom' && item.sub_type !== 'trousers') return 'only formal trousers for Business Formal';
    if (item.category === 'Shoes' && !['derbies', 'oxfords'].includes(item.sub_type)) return 'only derbies or oxfords for Business Formal';
  }
  if (occasion === 'Business Casual') {
    if (item.category === 'Top' && item.pattern === 'graphic') return 'no graphic tops at the office';
    if (item.sub_type === 't-shirt' && isPatterned(item)) return 'only plain tees for Business Casual';
    if (item.sub_type === 'jeans' && item.primary_colour !== 'dark denim') return 'only dark jeans for Business Casual';
  }
  return '';
}

function hueGap(a, b) {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

/**
 * Colour rule: a neutral anchor (top or bottom), at most one accent family
 * (two accents only when tonal/analogous), and no blocked neutral pairs.
 * Returns { ok, reason, anchor, accents }.
 */
export function colourCheck(top, bottom, shoes) {
  const topColour = colour(top.primary_colour);
  const bottomColour = colour(bottom.primary_colour);
  if (!topColour || !bottomColour) return { ok: false, reason: 'unknown colour' };

  const anchor = bottomColour.family === 'neutral' ? bottomColour.name : topColour.family === 'neutral' ? topColour.name : null;
  if (!anchor) return { ok: false, reason: 'no neutral anchor' };

  if (CLASHES.some(([t, b]) => t === topColour.name && b === bottomColour.name)) {
    return { ok: false, reason: `${topColour.name} with ${bottomColour.name} clashes` };
  }

  const names = [top.primary_colour, top.secondary_colour, bottom.primary_colour, bottom.secondary_colour, shoes.primary_colour, shoes.secondary_colour];
  const accents = [...new Set(names.map(colour).filter((c) => c && c.family === 'accent').map((c) => c.name))];
  if (accents.length > 2) return { ok: false, reason: 'too many accent colours' };
  if (accents.length === 2) {
    const [a, b] = accents.map(colour);
    if (hueGap(a.hue, b.hue) > MAX_ANALOGOUS_DEGREES) return { ok: false, reason: `${a.name} and ${b.name} clash` };
  }
  return { ok: true, reason: '', anchor, accents };
}

/** Pattern rule: at most one patterned piece, or two subtle ones; a bold pattern sits with solids. */
export function patternCheck(top, bottom, shoes) {
  const patterned = [top, bottom, shoes].filter(isPatterned);
  if (patterned.length <= 1) return { ok: true, reason: '' };
  if (patterned.length === 2 && patterned.every((item) => item.pattern_scale === 'subtle')) return { ok: true, reason: '' };
  return { ok: false, reason: 'too many patterns' };
}

/** Shoe rule: shoe colour must suit the bottom colour (casual sneakers on casual days). */
export function shoeCheck(bottom, shoes, occasion) {
  const rule = SHOE_RULES[bottom.primary_colour] || DEFAULT_SHOE_RULE;
  if (rule.shoes.includes(shoes.primary_colour)) return { ok: true, reason: '' };
  if (rule.casualSneakers && CASUAL_OCCASIONS.has(occasion) && shoes.sub_type === 'sneakers' && CASUAL_SNEAKER_COLOURS.has(shoes.primary_colour)) {
    return { ok: true, reason: '' };
  }
  return { ok: false, reason: `${shoes.primary_colour} ${shoes.sub_type} with ${bottom.primary_colour} ${bottom.sub_type}` };
}

/** Belt is a result, not a rule: brown with brown or tan shoes, black otherwise. */
export function beltFor(shoes) {
  return BROWN_SHOES.has(shoes.primary_colour) ? 'brown' : 'black';
}
