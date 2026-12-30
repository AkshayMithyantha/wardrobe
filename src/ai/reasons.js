// One-line outfit reasons written by Gemini: one call per batch of cards (3, then 2 at a time).
// Gemini only rewords the engine's facts; it never chooses outfits. Answers are kept for the day,
// so reopening the app or flipping occasions does not spend free-tier calls again.
// When Gemini is unavailable the card keeps the plain sentence built from the same facts.

import { generateJson, GeminiError } from './gemini.js';
import { localDate } from '../dates.js';

const CACHE_KEY = 'wardrobe.reasons';
const REASON_TIMEOUT_MS = 15000;
const MAX_LENGTH = 160;

export const REASON_PROMPT = [
  'You write the one-line reason shown under each outfit suggestion in a private wardrobe app.',
  'The owner is a 33-year-old Indian man in Bengaluru who prefers classic, well-matched outfits.',
  'For each outfit write one specific, friendly sentence of at most 18 words saying why it works today:',
  'the colour pairing, the pattern balance, how it suits the occasion, the weather, or that a rarely worn piece gets its turn.',
  'Use only the facts given. Do not invent items, colours, brands, plans or events.',
  'No emojis, no exclamation marks, no second-person compliments such as "you will look".',
  'Return exactly one reason per outfit, in the same order as given.',
].join('\n');

function itemText(item) {
  const pattern = item.pattern && item.pattern !== 'solid'
    ? `${item.pattern_scale ? `${item.pattern_scale} ` : ''}${item.pattern}${item.secondary_colour && item.secondary_colour !== 'none' ? ` with ${item.secondary_colour}` : ''} `
    : '';
  return `${item.primary_colour} ${pattern}${item.fabric ? `${item.fabric} ` : ''}${item.sub_type}`.replace(/\s+/g, ' ').trim();
}

/** The text Gemini receives for a batch: the occasion, the weather and each outfit's pieces and facts. */
export function reasonRequestText(outfits, { occasion, weatherText }) {
  const lines = outfits.map((o, i) => [
    `Outfit ${i + 1}:`,
    `  top: ${itemText(o.top)}`,
    `  bottom: ${itemText(o.bottom)}`,
    `  shoes: ${itemText(o.shoes)}, ${o.belt} belt`,
    `  facts: ${o.facts.join('; ')}`,
  ].join('\n'));
  return [`Occasion: ${occasion}`, `Weather: ${weatherText || 'not known'}`, '', ...lines].join('\n');
}

export function reasonSchema(count) {
  return {
    type: 'object',
    properties: {
      reasons: { type: 'array', items: { type: 'string' }, minItems: count, maxItems: count },
    },
    required: ['reasons'],
  };
}

/** Cleans one sentence: trims, drops wrapping quotes, caps the length, ends with a full stop. */
export function cleanReason(text) {
  let s = String(text ?? '').replace(/\s+/g, ' ').trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
  s = s.replace(/!+/g, '.').replace(/\.{2,}$/, '.');
  if (!s) return '';
  if (s.length > MAX_LENGTH) s = `${s.slice(0, MAX_LENGTH - 1).replace(/\s+\S*$/, '')}…`;
  if (!/[.…?]$/.test(s)) s += '.';
  return s;
}

const cacheId = (occasion, outfitKey) => `${occasion}|${outfitKey}`;

function readCache(date) {
  try {
    const cache = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    return cache && cache.date === date ? cache : { date, reasons: {} };
  } catch {
    return { date, reasons: {} };
  }
}

function writeCache(cache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // storage blocked: reasons are simply requested again next time
  }
}

/** Reasons already written today for these outfits: { [outfitKey]: sentence }. */
export function cachedReasons(outfits, occasion, now = new Date()) {
  const cache = readCache(localDate(now));
  const found = {};
  outfits.forEach((o) => {
    const text = cache.reasons[cacheId(occasion, o.key)];
    if (text) found[o.key] = text;
  });
  return found;
}

/**
 * Asks Gemini for one sentence per outfit. Returns { [outfitKey]: sentence } for the usable answers
 * and stores them for the day. Throws GeminiError when the call fails.
 */
export async function writeReasons(key, model, outfits, { occasion, weatherText }, now = new Date()) {
  if (!outfits.length) return {};
  const raw = await generateJson(key, model, {
    parts: [{ text: REASON_PROMPT }, { text: reasonRequestText(outfits, { occasion, weatherText }) }],
    schema: reasonSchema(outfits.length),
    timeoutMs: REASON_TIMEOUT_MS,
    what: 'reasons',
    hint: 'Showing the plain reasons.',
  });
  const list = raw && Array.isArray(raw.reasons) ? raw.reasons : [];
  const result = {};
  outfits.forEach((o, i) => {
    const text = cleanReason(list[i]);
    if (text) result[o.key] = text;
  });
  if (!Object.keys(result).length) throw new GeminiError('Gemini replied without usable reasons. Showing the plain reasons.');
  const cache = readCache(localDate(now));
  Object.entries(result).forEach(([outfitKey, text]) => { cache.reasons[cacheId(occasion, outfitKey)] = text; });
  writeCache(cache);
  return result;
}
