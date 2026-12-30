// Every action is one appended row: wear, laundry_done and early_wash go to the Wear log,
// thumbs-down goes to Feedback. Undo writes one cell (undone_at). Item state is recomputed from these.

import { TABS, HEADERS } from './schema.js';
import * as sheets from './google/sheets.js';
import { isoWithOffset, localDate, parseDate } from './dates.js';

const WEAR_HEADERS = HEADERS[TABS.wear];
const FEEDBACK_HEADERS = HEADERS[TABS.feedback];
const UNDO_COLUMN = sheets.columnLetter(WEAR_HEADERS.indexOf('undone_at'));
export const UNDO_WINDOW_MS = 3 * 60 * 60 * 1000;

const pad = (n) => String(n).padStart(2, '0');

/** Unique, readable ID, e.g. E-20261231-081502-k3f. */
export function newEventId(date = new Date()) {
  const stamp = `${localDate(date).replace(/-/g, '')}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `E-${stamp}-${Math.random().toString(36).slice(2, 5)}`;
}

function rowFromAppend(result) {
  const range = (result && result.updates && result.updates.updatedRange) || '';
  const match = /![A-Z]+(\d+)/.exec(range);
  return match ? Number(match[1]) : null;
}

/** Row number holding `id` in column A, checking the remembered row first (rows move if the sheet is edited). */
export async function locateRow(sheetId, tab, rememberedRow, id) {
  if (rememberedRow) {
    const cell = await sheets.readRange(sheetId, sheets.tabRange(tab, `A${rememberedRow}`));
    if (String((cell[0] || [])[0] ?? '') === String(id)) return rememberedRow;
  }
  const column = await sheets.readRange(sheetId, sheets.tabRange(tab, 'A:A'));
  const index = column.findIndex((row) => String((row || [])[0] ?? '') === String(id));
  if (index < 1) throw new Error(`${id} is no longer in the ${tab} tab. Reload the app.`);
  return index + 1;
}

/** Appends one Wear log event. fields: type plus any of occasion, top_id, bottom_id, shoes_id, belt, fallback, batch_rank. */
export async function appendEvent(sheetId, fields, now = new Date()) {
  const event = {
    event_id: newEventId(now),
    at: isoWithOffset(now),
    type: '',
    occasion: '',
    top_id: '',
    bottom_id: '',
    shoes_id: '',
    belt: '',
    fallback: '',
    batch_rank: '',
    undone_at: '',
    ...fields,
  };
  const result = await sheets.appendRows(sheetId, TABS.wear, [WEAR_HEADERS.map((h) => event[h] ?? '')]);
  return { ...event, _row: rowFromAppend(result) };
}

export function canUndo(event, now = new Date()) {
  if (!event || event.type !== 'wear' || String(event.undone_at ?? '').trim()) return false;
  const at = parseDate(event.at);
  return Boolean(at) && now - at >= 0 && now - at < UNDO_WINDOW_MS;
}

export function undoDeadline(event) {
  const at = parseDate(event.at);
  return at ? new Date(at.getTime() + UNDO_WINDOW_MS) : null;
}

/** Marks a wear as undone. Replaying the log then skips it, so every count goes back exactly. */
export async function undoEvent(sheetId, event, now = new Date()) {
  if (!canUndo(event, now)) throw new Error('Undo is only possible within 3 hours of Wear this.');
  const row = await locateRow(sheetId, TABS.wear, event._row, event.event_id);
  const undoneAt = isoWithOffset(now);
  await sheets.writeRanges(sheetId, [{ range: sheets.tabRange(TABS.wear, `${UNDO_COLUMN}${row}`), values: [[undoneAt]] }]);
  return { ...event, _row: row, undone_at: undoneAt };
}

/** Records a thumbs-down on a pairing. */
export async function appendFeedback(sheetId, { top_id, bottom_id, shoes_id }, now = new Date()) {
  const row = { at: isoWithOffset(now), top_id, bottom_id, shoes_id, signal: 'down' };
  const result = await sheets.appendRows(sheetId, TABS.feedback, [FEEDBACK_HEADERS.map((h) => row[h] ?? '')]);
  return { ...row, _row: rowFromAppend(result) };
}

/** Writes one value in the Settings tab (adds the row if it is missing). */
export async function updateSetting(sheetId, key, value) {
  const column = await sheets.readRange(sheetId, sheets.tabRange(TABS.settings, 'A:A'));
  const index = column.findIndex((row) => String((row || [])[0] ?? '').trim() === key);
  if (index >= 1) {
    await sheets.writeRanges(sheetId, [{ range: sheets.tabRange(TABS.settings, `B${index + 1}`), values: [[value]] }]);
  } else {
    await sheets.appendRows(sheetId, TABS.settings, [[key, value, '']]);
  }
  return value;
}
