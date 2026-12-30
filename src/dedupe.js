// A save whose reply is lost on a bad connection is retried, and can land in the sheet twice.
// These helpers drop the second copy when the sheet is read, so nothing is ever counted twice.

import { isActiveEvent } from './state.js';

/** Wear log: one row per event_id. If any copy was undone, the event counts as undone. */
export function dedupeEvents(events) {
  const seen = new Map();
  const out = [];
  for (const event of events) {
    const id = String(event.event_id ?? '').trim();
    const at = id ? seen.get(id) : undefined;
    if (at === undefined) {
      if (id) seen.set(id, out.length);
      out.push(event);
    } else if (isActiveEvent(out[at]) && !isActiveEvent(event)) {
      out[at] = { ...out[at], undone_at: event.undone_at };
    }
  }
  return out;
}

/** Feedback has no ID: the same pieces in the same second are one tap. */
export function dedupeFeedback(rows) {
  const seen = new Set();
  return rows.filter((row) => {
    const key = [row.at, row.top_id, row.bottom_id, row.shoes_id, row.signal].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Items: a second row with the same ID and photo is a repeated save (the first row is kept).
 * The same ID with a different photo is two garments: both stay, with a warning to renumber one.
 */
export function dedupeItems(items) {
  const byId = new Map();
  const clashes = new Set();
  const kept = items.filter((item) => {
    const id = String(item.id);
    const photos = byId.get(id);
    if (!photos) { byId.set(id, new Set([String(item.photo_id)])); return true; }
    if (photos.has(String(item.photo_id))) return false;
    photos.add(String(item.photo_id));
    clashes.add(id);
    return true;
  });
  const warnings = [...clashes].map((id) => `Two different items share the ID ${id}. Give one of them a new ID in the sheet's Items tab.`);
  return { items: kept, warnings };
}
