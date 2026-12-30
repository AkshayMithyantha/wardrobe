// Hard rules. An outfit that fails any of these is never shown, whatever its score.
// Every table here is meant to be tuned: change a line, commit, and the next app open uses it.

import { colour } from './colours.js';

/**
 * Colour pairs that are never shown, even when the owner's tags allow both items.
 * Kept deliberately short: the owner's occasion tags decide what is formal or casual,
 * and a thumbs-down on a pairing pushes it down. Add a pair here only for a clash to block everywhere.
 *   TOP_BOTTOM_CLASHES: [top colour, bottom colour]
 *   SHOE_CLASHES:       [bottom colour, shoe colour]
 */
export const TOP_BOTTOM_CLASHES = [];
export const SHOE_CLASHES = [
  ['black', 'tan'],
];

const BROWN_SHOES = new Set(['brown', 'tan']);

const MAX_ANALOGOUS_DEGREES = 60; // two accent colours pass when this close on the colour wheel

const isPatterned = (item) => Boolean(item.pattern) && item.pattern !== 'solid';
const occasionsOf = (item) => String(item.formality || '').split(',').map((o) => o.trim().toLowerCase()).filter(Boolean);

/** The owner's occasion tags decide. Returns '' when the item is tagged for the occasion, else a reason. */
export function occasionProblem(item, occasion) {
  return occasionsOf(item).includes(String(occasion).toLowerCase()) ? '' : 'not tagged for this occasion';
}

function hueGap(a, b) {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

/**
 * Colour rule (relaxed): the top or the bottom must be a neutral, and the main colours of the three
 * pieces may hold at most two accent colours, close on the colour wheel. Stripe, check and print
 * colours are ignored. Returns { ok, reason, anchor, accents }.
 */
export function colourCheck(top, bottom, shoes) {
  const topColour = colour(top.primary_colour);
  const bottomColour = colour(bottom.primary_colour);
  if (!topColour || !bottomColour) return { ok: false, reason: 'unknown colour' };

  const anchor = bottomColour.family === 'neutral' ? bottomColour.name : topColour.family === 'neutral' ? topColour.name : null;
  if (!anchor) return { ok: false, reason: 'no neutral anchor' };

  if (TOP_BOTTOM_CLASHES.some(([t, b]) => t === topColour.name && b === bottomColour.name)) {
    return { ok: false, reason: `${topColour.name} with ${bottomColour.name} clashes` };
  }

  const mains = [top.primary_colour, bottom.primary_colour, shoes.primary_colour];
  const accents = [...new Set(mains.map(colour).filter((c) => c && c.family === 'accent').map((c) => c.name))];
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

/** Shoe rule (relaxed): any shoes tagged for the occasion, except the pairs in SHOE_CLASHES. */
export function shoeCheck(bottom, shoes) {
  if (SHOE_CLASHES.some(([b, sh]) => b === bottom.primary_colour && sh === shoes.primary_colour)) {
    return { ok: false, reason: `${shoes.primary_colour} shoes with ${bottom.primary_colour} ${bottom.sub_type}` };
  }
  return { ok: true, reason: '' };
}

/** Belt is a result, not a rule: brown with brown or tan shoes, black otherwise. */
export function beltFor(shoes) {
  return BROWN_SHOES.has(shoes.primary_colour) ? 'brown' : 'black';
}
