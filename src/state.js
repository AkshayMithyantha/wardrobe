// Item state is never stored: it is recomputed on every load by replaying the Wear log in time order.
// wear → top goes to laundry, bottom loses a wear (laundry at 0), every item records last worn.
// early_wash → that item goes to laundry. laundry_done → everything in laundry is clean again.
// Rows with undone_at set are skipped, which is what makes Undo exact.

import { WEARS_BEFORE_WASH } from './vocab.js';
import { isRetired } from './items.js';
import { parseDate, daysBetween } from './dates.js';

export const STATUS = { clean: 'clean', rotation: 'rotation', laundry: 'laundry', retired: 'retired' };
const SLOTS = ['top_id', 'bottom_id', 'shoes_id'];

export function isActiveEvent(event) {
  return String(event.undone_at ?? '').trim() === '';
}

/** Feedback key for a top–bottom pair. */
export const pairKey = (topId, bottomId) => `${topId}|${bottomId}`;

/**
 * Returns {
 *   items: Map<id, { maxWears, wearsLeft, status, lastWorn, lastWashed, wear90, wearTotal, dislikes }>,
 *   pairDislikes: Map<'top|bottom', count>,
 *   lastLaundryDone: Date | null,
 * }
 */
export function deriveItemState(items, wearLog, feedback, now = new Date()) {
  const states = new Map();
  for (const item of items) {
    const max = WEARS_BEFORE_WASH[item.sub_type] ?? 1;
    states.set(String(item.id), {
      maxWears: max,
      wearsLeft: max,
      inLaundry: false,
      retired: isRetired(item),
      lastWorn: null,
      lastWashed: null,
      wear90: 0,
      wearTotal: 0,
      dislikes: 0,
      status: STATUS.clean,
    });
  }

  const events = wearLog
    .filter(isActiveEvent)
    .map((event) => ({ event, date: parseDate(event.at) }))
    .filter(({ date }) => date && date <= now)
    .sort((a, b) => a.date - b.date);

  let lastLaundryDone = null;
  for (const { event, date } of events) {
    const type = String(event.type ?? '').trim();
    if (type === 'wear') {
      for (const slot of SLOTS) {
        const s = states.get(String(event[slot] ?? ''));
        if (!s) continue;
        s.lastWorn = date;
        s.wearTotal += 1;
        if (daysBetween(date, now) < 90) s.wear90 += 1;
        if (Number.isFinite(s.maxWears)) {
          s.wearsLeft = Math.max(0, s.wearsLeft - 1);
          if (s.wearsLeft === 0) s.inLaundry = true;
        }
      }
    } else if (type === 'early_wash') {
      for (const slot of ['top_id', 'bottom_id']) {
        const s = states.get(String(event[slot] ?? ''));
        if (s && Number.isFinite(s.maxWears)) s.inLaundry = true;
      }
    } else if (type === 'laundry_done') {
      lastLaundryDone = date;
      for (const s of states.values()) {
        if (!s.inLaundry) continue;
        s.inLaundry = false;
        s.wearsLeft = s.maxWears;
        s.lastWashed = date;
      }
    }
  }

  const pairDislikes = new Map();
  for (const row of feedback) {
    if (String(row.signal ?? '').trim() !== 'down') continue;
    for (const slot of SLOTS) {
      const s = states.get(String(row[slot] ?? ''));
      if (s) s.dislikes += 1;
    }
    const key = pairKey(row.top_id, row.bottom_id);
    pairDislikes.set(key, (pairDislikes.get(key) || 0) + 1);
  }

  for (const s of states.values()) {
    if (s.retired) s.status = STATUS.retired;
    else if (s.inLaundry) s.status = STATUS.laundry;
    else if (Number.isFinite(s.maxWears) && s.wearsLeft < s.maxWears) s.status = STATUS.rotation;
    else s.status = STATUS.clean;
  }

  return { items: states, pairDislikes, lastLaundryDone };
}
