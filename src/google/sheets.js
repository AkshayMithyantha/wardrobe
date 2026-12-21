// Google Sheets calls. Values are written RAW so Sheets never reinterprets IDs or dates.

import { googleFetch } from './api.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

/** A tab name as an A1 range, quoted so names with spaces ("Wear log") work. */
export function tabRange(name, cells = '') {
  const quoted = `'${String(name).replace(/'/g, "''")}'`;
  return cells ? `${quoted}!${cells}` : quoted;
}

/** Tabs in the spreadsheet: [{ sheetId, title, index }]. */
export async function listTabs(spreadsheetId) {
  const data = await googleFetch(
    `${SHEETS}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title,index)`,
  );
  return ((data && data.sheets) || []).map((sheet) => sheet.properties);
}

export function batchUpdate(spreadsheetId, requests) {
  if (!requests.length) return Promise.resolve(null);
  return googleFetch(`${SHEETS}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
    method: 'POST',
    json: { requests },
  });
}

/** Writes several ranges at once. data: [{ range, values: [[...], ...] }] */
export function writeRanges(spreadsheetId, data) {
  if (!data.length) return Promise.resolve(null);
  return googleFetch(`${SHEETS}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
    method: 'POST',
    json: { valueInputOption: 'RAW', data },
  });
}

/** Reads whole tabs in one call. Returns { [tabName]: rows[][] } including the header row. */
export async function readTabs(spreadsheetId, tabNames) {
  const params = new URLSearchParams({
    majorDimension: 'ROWS',
    valueRenderOption: 'UNFORMATTED_VALUE',
    dateTimeRenderOption: 'FORMATTED_STRING',
  });
  tabNames.forEach((name) => params.append('ranges', tabRange(name)));
  const data = await googleFetch(`${SHEETS}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${params}`);
  const out = {};
  tabNames.forEach((name, i) => {
    const range = data && data.valueRanges && data.valueRanges[i];
    out[name] = (range && range.values) || [];
  });
  return out;
}

/** Reads one A1 range (already built with tabRange). Returns rows[][] (empty when blank). */
export async function readRange(spreadsheetId, range) {
  const params = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'FORMATTED_STRING' });
  const data = await googleFetch(
    `${SHEETS}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?${params}`,
  );
  return (data && data.values) || [];
}

/** Appends rows after the last row of a tab. */
export function appendRows(spreadsheetId, tabName, rows) {
  const range = encodeURIComponent(tabRange(tabName, 'A1'));
  return googleFetch(
    `${SHEETS}/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    { method: 'POST', json: { values: rows } },
  );
}

/** Column letter for a 0-based index (0 → A, 26 → AA). */
export function columnLetter(index) {
  let n = index + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}
