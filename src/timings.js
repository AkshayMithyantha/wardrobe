// Speed check for the PRD target "daily use under 30 seconds". Times are measured on this device from
// the moment the page loads (after any sign-in bounce) and the last 20 of each kind are kept locally.

const KEY = 'wardrobe.timings';
const KEEP = 20;

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    return {};
  }
}

/** kind: 'open' (page load → Home ready) or 'wear' (page load → Wear this saved). */
export function recordTiming(kind, ms) {
  if (!Number.isFinite(ms) || ms < 0) return;
  const all = read();
  all[kind] = [...(all[kind] || []), Math.round(ms)].slice(-KEEP);
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // storage blocked: nothing to show later
  }
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/** { open: { count, median }, wear: { count, median } } in milliseconds. */
export function timingSummary() {
  const all = read();
  const sum = (kind) => ({ count: (all[kind] || []).length, median: median(all[kind] || []) });
  return { open: sum('open'), wear: sum('wear') };
}

/** Milliseconds since this page started loading. */
export function sinceLoad() {
  return typeof performance !== 'undefined' ? performance.now() : 0;
}
