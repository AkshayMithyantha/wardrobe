// Items: IDs, validation, conversion to and from sheet rows, and saving.

import { HEADERS, TABS } from './schema.js';
import * as sheets from './google/sheets.js';
import { COLOUR_NAMES, colour } from './engine/colours.js';
import {
  CATEGORIES, SUB_TYPES, OCCASIONS, PATTERNS, PATTERN_SCALES, FABRICS, SEASONS, TONES, FITS, SLEEVES,
  SUB_TYPE_DEFAULTS,
} from './vocab.js';

const ITEM_HEADERS = HEADERS[TABS.items];
const LAST_COLUMN = sheets.columnLetter(ITEM_HEADERS.length - 1);
export const PREFIX = { Top: 'TOP', Bottom: 'BOT', Shoes: 'SHO' };

/** Today's date in the device's time zone as YYYY-MM-DD. */
export function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isRetired(item) {
  return String(item.retired_on ?? '').trim() !== '';
}

/** Next readable ID for a category: TOP-001, TOP-002 … (never reuses a number, even of retired items). */
export function nextItemId(items, category) {
  const prefix = PREFIX[category];
  const max = items.reduce((highest, item) => {
    const match = new RegExp(`^${prefix}-(\\d+)$`).exec(String(item.id || ''));
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 0);
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

/** A sheet row (item object) → the editable draft used by the form. */
export function itemToDraft(item) {
  return {
    id: item.id,
    photo_id: item.photo_id || '',
    category: item.category || '',
    sub_type: item.sub_type || '',
    primary_colour: item.primary_colour || '',
    secondary_colour: item.secondary_colour || 'none',
    pattern: item.pattern || '',
    pattern_scale: item.pattern_scale || '',
    fabric: item.fabric || '',
    formality: String(item.formality || '').split(',').map((s) => s.trim()).filter(Boolean),
    season: item.season || '',
    tone: item.tone || '',
    fit: item.fit || '',
    sleeve: item.sleeve || '',
    notes: item.notes || '',
    added_on: item.added_on || '',
    retired_on: item.retired_on || '',
    ai_tags_json: item.ai_tags_json || '',
  };
}

export function emptyDraft() {
  return itemToDraft({});
}

/** Returns a list of human-readable problems; empty when the draft can be saved. */
export function validateDraft(draft) {
  const problems = [];
  const oneOf = (value, list, label) => {
    if (!value) problems.push(`${label} is missing`);
    else if (!list.includes(value)) problems.push(`${label} "${value}" is not a known value`);
  };
  if (!draft.photo_id) problems.push('Photo is missing');
  oneOf(draft.category, CATEGORIES, 'Category');
  if (draft.category) oneOf(draft.sub_type, SUB_TYPES[draft.category] || [], 'Type');
  oneOf(draft.primary_colour, COLOUR_NAMES, 'Main colour');
  if (draft.secondary_colour !== 'none') oneOf(draft.secondary_colour, COLOUR_NAMES, 'Second colour');
  oneOf(draft.pattern, PATTERNS, 'Pattern');
  if (draft.pattern && draft.pattern !== 'solid') oneOf(draft.pattern_scale, PATTERN_SCALES, 'Pattern scale');
  oneOf(draft.fabric, FABRICS, 'Fabric');
  if (!draft.formality.length) problems.push('Pick at least one occasion');
  draft.formality.forEach((o) => { if (!OCCASIONS.includes(o)) problems.push(`Occasion "${o}" is not known`); });
  oneOf(draft.season, SEASONS, 'Season');
  oneOf(draft.tone, TONES, 'Tone');
  if (draft.fit && !FITS.includes(draft.fit)) problems.push(`Fit "${draft.fit}" is not known`);
  if (draft.sleeve && !SLEEVES.includes(draft.sleeve)) problems.push(`Sleeve "${draft.sleeve}" is not known`);
  return problems;
}

/** Cleans a draft into the values stored in the sheet. */
export function draftToItem(draft) {
  const patterned = draft.pattern && draft.pattern !== 'solid';
  return {
    ...draft,
    pattern_scale: patterned ? draft.pattern_scale : '',
    sleeve: draft.category === 'Top' ? draft.sleeve : '',
    formality: OCCASIONS.filter((o) => draft.formality.includes(o)).join(','),
    notes: String(draft.notes || '').trim(),
  };
}

export function itemToRow(item) {
  return ITEM_HEADERS.map((header) => {
    const value = item[header];
    return value === undefined || value === null ? '' : value;
  });
}

/** The tone a colour suggests (light/dark), or '' for unknown colours. */
export function toneFor(colourName) {
  const c = colour(colourName);
  return c ? c.tone : '';
}

/** Appends a new item. Returns the saved item (with id and _row). */
export async function addItem(sheetId, items, draft) {
  // IDs come from the sheet as it is now, so an item added on another device meanwhile keeps its number.
  const column = await sheets.readRange(sheetId, sheets.tabRange(TABS.items, 'A:A'));
  const taken = [...items, ...column.map((row) => ({ id: (row || [])[0] }))];
  const item = draftToItem({ ...draft, id: nextItemId(taken, draft.category), added_on: today(), retired_on: '' });
  const result = await sheets.appendRows(sheetId, TABS.items, [itemToRow(item)]);
  const range = (result && result.updates && result.updates.updatedRange) || '';
  const match = /![A-Z]+(\d+)/.exec(range);
  return { ...item, _row: match ? Number(match[1]) : null };
}

/**
 * Rewrites an existing item's row. Before writing it checks that the row still holds this item's ID
 * (rows move if someone deletes or sorts rows in the sheet) and finds the right row if not.
 */
export async function updateItem(sheetId, item) {
  let row = item._row;
  const atRow = row ? await sheets.readRange(sheetId, sheets.tabRange(TABS.items, `A${row}`)) : [];
  if (!row || String((atRow[0] || [])[0] ?? '') !== String(item.id)) {
    const column = await sheets.readRange(sheetId, sheets.tabRange(TABS.items, 'A:A'));
    const index = column.findIndex((r) => String((r || [])[0] ?? '') === String(item.id));
    if (index < 1) throw new Error(`Item ${item.id} is no longer in the sheet. Reload the app.`);
    row = index + 1;
  }
  await sheets.writeRanges(sheetId, [{
    range: sheets.tabRange(TABS.items, `A${row}:${LAST_COLUMN}${row}`),
    values: [itemToRow(item)],
  }]);
  return { ...item, _row: row };
}

function seasonFor(fabric, subType) {
  if (fabric === 'linen') return 'warm';
  if (fabric === 'wool' || fabric === 'knit') return 'cool';
  return (SUB_TYPE_DEFAULTS[subType] && SUB_TYPE_DEFAULTS[subType].season) || 'all-season';
}

/**
 * Applies one form change and fills dependent fields the owner has not set by hand.
 * touched: Set of field names the owner changed (those are never overwritten).
 */
export function applyChange(draft, field, value, touched) {
  const next = { ...draft, [field]: value };
  const free = (name) => !touched.has(name);

  if (field === 'category' && value !== draft.category) {
    next.sub_type = '';
    if (value !== 'Top') next.sleeve = '';
  }
  if (field === 'sub_type' && SUB_TYPE_DEFAULTS[value]) {
    const defaults = SUB_TYPE_DEFAULTS[value];
    Object.entries(defaults).forEach(([key, defaultValue]) => {
      if (free(key)) next[key] = Array.isArray(defaultValue) ? defaultValue.slice() : defaultValue;
    });
    if (free('season')) next.season = seasonFor(next.fabric, value);
  }
  if (field === 'fabric' && free('season')) next.season = seasonFor(value, next.sub_type);
  if (field === 'primary_colour' && free('tone')) next.tone = toneFor(value) || next.tone;
  if (field === 'pattern' && value === 'solid') next.pattern_scale = '';
  return next;
}

const SUGGESTION_ORDER = [
  'category', 'sub_type', 'primary_colour', 'secondary_colour', 'pattern', 'pattern_scale',
  'fabric', 'formality', 'season', 'tone', 'sleeve',
];

/**
 * Fills Gemini's suggested tags into the fields the owner has not touched.
 * Returns { draft, filled } where filled lists the fields that took Gemini's value.
 */
export function mergeSuggestion(draft, tags, touched) {
  const next = { ...draft };
  const filled = [];
  for (const field of SUGGESTION_ORDER) {
    if (!(field in tags) || touched.has(field)) continue;
    const value = tags[field];
    if (field === 'sub_type' && !(SUB_TYPES[next.category] || []).includes(value)) continue;
    if (field === 'sleeve' && next.category !== 'Top') continue;
    if (field === 'pattern_scale' && (!next.pattern || next.pattern === 'solid')) continue;
    next[field] = Array.isArray(value) ? value.slice() : value;
    filled.push(field);
  }
  if (next.pattern === 'solid') next.pattern_scale = '';
  if (next.category !== 'Top') next.sleeve = '';
  if (next.sub_type && !(SUB_TYPES[next.category] || []).includes(next.sub_type)) next.sub_type = '';
  return { draft: next, filled };
}

/** One-line description, e.g. "navy checks shirt". */
export function describe(item) {
  const pattern = item.pattern && item.pattern !== 'solid' ? `${item.pattern} ` : '';
  return `${item.primary_colour || ''} ${pattern}${item.sub_type || ''}`.replace(/\s+/g, ' ').trim();
}
