// Shape of the Google Sheet. The app creates and repairs it from these definitions.
// Adding a column: append it to the END of a header list; existing sheets get it added automatically.
// Adding a setting: append it to SETTINGS; existing sheets get the row added with its default.

import { OWNER_EMAIL } from './config.js';

export const SCHEMA_VERSION = 1;

export const TABS = {
  items: 'Items',
  wear: 'Wear log',
  feedback: 'Feedback',
  settings: 'Settings',
};

export const TAB_ORDER = [TABS.items, TABS.wear, TABS.feedback, TABS.settings];

export const HEADERS = {
  [TABS.items]: [
    'id', 'photo_id', 'category', 'sub_type', 'primary_colour', 'secondary_colour',
    'pattern', 'pattern_scale', 'fabric', 'formality', 'season', 'tone',
    'fit', 'sleeve', 'notes', 'added_on', 'retired_on', 'ai_tags_json',
  ],
  [TABS.wear]: [
    'event_id', 'at', 'type', 'occasion', 'top_id', 'bottom_id', 'shoes_id',
    'belt', 'fallback', 'batch_rank', 'undone_at',
  ],
  [TABS.feedback]: ['at', 'top_id', 'bottom_id', 'shoes_id', 'signal'],
  [TABS.settings]: ['key', 'value', 'about'],
};

// type: number | text | date. Numbers that fail to parse fall back to the default (with a warning).
export const SETTINGS = [
  { key: 'owner_email', value: OWNER_EMAIL, type: 'text', about: 'Google account allowed to use the app (the lock itself is in src/config.js and Google Cloud)' },
  { key: 'city', value: 'Bengaluru', type: 'text', about: 'Weather location name' },
  { key: 'lat', value: 12.9716, type: 'number', about: 'Weather latitude' },
  { key: 'lon', value: 77.5946, type: 'number', about: 'Weather longitude' },
  { key: 'sweater_below_c', value: 20, type: 'number', about: 'Suggest a sweater when the 7 AM forecast is below this (°C)' },
  { key: 'rain_prob_pct', value: 60, type: 'number', about: 'Rainy day when the highest rain chance 8 AM–9 PM reaches this (%): no light-tone items' },
  { key: 'top_repeat_days', value: 14, type: 'number', about: 'A top is not suggested again within this many days' },
  { key: 'bottom_rest_days', value: 7, type: 'number', about: 'A washed bottom rests this many days before it is suggested again' },
  { key: 'fallback_shorten_days', value: 7, type: 'number', about: 'When too few outfits fit, both windows shrink by this many days' },
  { key: 'neglected_days', value: 45, type: 'number', about: 'Insights: Neglected when not worn for this many days' },
  { key: 'declutter_days', value: 180, type: 'number', about: 'Insights: Declutter when not worn for this many days' },
  { key: 'declutter_dislikes', value: 3, type: 'number', about: 'Insights: Declutter when an item has this many thumbs-down' },
  { key: 'reminder_after_days', value: 3, type: 'number', about: 'Laundry reminder this many days after the last Laundry done' },
  { key: 'reminder_snooze_days', value: 2, type: 'number', about: 'Answering No to the reminder asks again after this many days' },
  { key: 'reminder_snooze_until', value: '', type: 'date', about: 'Set by the app when the reminder is snoozed' },
  { key: 'gemini_model', value: 'gemini-3.5-flash-lite', type: 'text', about: 'Gemini model used for tagging and reasons; change here if Google retires it' },
  { key: 'schema_version', value: SCHEMA_VERSION, type: 'number', about: 'Used by the app for upgrades. Do not edit' },
];

/** Turns sheet rows into objects keyed by header, dropping fully empty rows. */
export function rowsToObjects(headers, rows) {
  const out = [];
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r] || [];
    if (row.every((cell) => cell === '' || cell === null || cell === undefined)) continue;
    const obj = { _row: r + 2 }; // sheet row number (row 1 is the header)
    headers.forEach((header, i) => {
      const cell = row[i];
      obj[header] = cell === undefined || cell === null ? '' : cell;
    });
    out.push(obj);
  }
  return out;
}

/** Reads the Settings tab rows into a typed object; returns { settings, warnings }. */
export function parseSettings(rows) {
  const raw = {};
  for (const row of rows) {
    const key = String(row[0] ?? '').trim();
    if (key) raw[key] = row[1] ?? '';
  }
  const settings = {};
  const warnings = [];
  for (const def of SETTINGS) {
    const value = raw[def.key];
    if (value === undefined) {
      settings[def.key] = def.value;
      continue;
    }
    if (def.type === 'number') {
      const n = typeof value === 'number' ? value : Number(String(value).trim());
      if (String(value).trim() === '' || Number.isNaN(n)) {
        settings[def.key] = def.value;
        warnings.push(`Settings: "${def.key}" is not a number, so the default ${def.value} is used.`);
      } else {
        settings[def.key] = n;
      }
    } else {
      settings[def.key] = String(value).trim();
    }
  }
  return { settings, warnings };
}
