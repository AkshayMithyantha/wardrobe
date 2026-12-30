// Finds (or on first run creates) the Wardrobe folder, photos folder and data Sheet,
// remembers their IDs in the hidden appData config.json, and loads + self-repairs the Sheet.

import * as drive from './google/drive.js';
import * as sheets from './google/sheets.js';
import {
  TABS, TAB_ORDER, HEADERS, SETTINGS, SCHEMA_VERSION, rowsToObjects, parseSettings,
} from './schema.js';
import { dedupeEvents, dedupeFeedback, dedupeItems } from './dedupe.js';

const NAMES = { root: 'Wardrobe', photos: 'photos', sheet: 'Wardrobe data' };
const LABELS = { root: 'Wardrobe folder', photos: 'photos folder', sheet: 'Wardrobe data sheet' };

export class StorageMissingError extends Error {
  constructor(missing, configFileId, config) {
    super(`Missing in Google Drive: ${missing.map((m) => m.label).join(', ')}`);
    this.name = 'StorageMissingError';
    this.missing = missing; // [{ role, label, trashed }]
    this.configFileId = configFileId;
    this.config = config;
  }
}

export class SchemaError extends Error {
  constructor(problems, sheetUrl) {
    super('The data sheet has columns the app does not recognise.');
    this.name = 'SchemaError';
    this.problems = problems; // [{ tab, mismatches: [{ col, found, expected }] }]
    this.sheetUrl = sheetUrl;
  }
}

/**
 * Returns { configFileId, config, files: { root, photos, sheet }, created }.
 * Throws StorageMissingError if remembered files were deleted or trashed (never silently recreates them).
 */
export async function connectStorage() {
  const { fileId, data } = await drive.readAppConfig();
  const config = data || {};

  if (config.sheetId) {
    const [root, photos, sheet] = await Promise.all(
      [config.rootFolderId, config.photosFolderId, config.sheetId].map((id) => (id ? drive.getFile(id) : null)),
    );
    const files = { root, photos, sheet };
    const missing = Object.entries(files)
      .filter(([, file]) => !file || file.trashed)
      .map(([role, file]) => ({ role, label: LABELS[role], trashed: Boolean(file && file.trashed) }));
    if (missing.length) throw new StorageMissingError(missing, fileId, config);
    return { configFileId: fileId, config, files, created: false };
  }

  // First run for this Google account, or after "Start fresh": reuse what the app made before, create the rest.
  let created = false;
  let root = await drive.findByRole(drive.ROLES.root);
  if (!root) {
    root = await drive.createFolder(NAMES.root, drive.ROLES.root);
    created = true;
  }
  let photos = await drive.findByRole(drive.ROLES.photos);
  if (!photos) {
    photos = await drive.createFolder(NAMES.photos, drive.ROLES.photos, root.id);
    created = true;
  }
  let sheet = await drive.findByRole(drive.ROLES.sheet);
  if (!sheet) {
    sheet = await drive.createSpreadsheet(NAMES.sheet, drive.ROLES.sheet, root.id);
    created = true;
  }

  const nextConfig = {
    ...config,
    version: 1,
    rootFolderId: root.id,
    photosFolderId: photos.id,
    sheetId: sheet.id,
    createdAt: config.createdAt || new Date().toISOString(),
  };
  const configFileId = await drive.writeAppConfig(fileId, nextConfig);
  return { configFileId, config: nextConfig, files: { root, photos, sheet }, created };
}

/** Forgets the remembered folder and sheet IDs (keeps the Gemini key) so the next start creates new ones. */
export async function startFresh(configFileId, config) {
  const { rootFolderId, photosFolderId, sheetId, ...rest } = config || {};
  await drive.writeAppConfig(configFileId, rest);
}

/** Saves the config (e.g. a new Gemini key) and returns it. */
export async function saveConfig(configFileId, config) {
  await drive.writeAppConfig(configFileId, config);
  return config;
}

/**
 * Loads every tab. On the way it adds missing tabs, writes missing header cells and appends
 * missing settings with their defaults. It never overwrites a header cell that holds different text.
 */
export async function loadData(sheetId, sheetUrl) {
  const repaired = { tabsAdded: [], headerCellsWritten: 0, settingsAdded: [] };

  // 1. Make sure the four tabs exist.
  const tabs = await sheets.listTabs(sheetId);
  const titles = new Set(tabs.map((tab) => tab.title));
  const missingTabs = TAB_ORDER.filter((title) => !titles.has(title));
  if (missingTabs.length) {
    const requests = [];
    let toAdd = missingTabs;
    const lone = tabs.length === 1 && !TAB_ORDER.includes(tabs[0].title) ? tabs[0] : null;
    if (lone && missingTabs.includes(TABS.items)) {
      // A brand-new sheet has one empty default tab: rename it instead of leaving it behind.
      requests.push({
        updateSheetProperties: {
          properties: { sheetId: lone.sheetId, title: TABS.items, gridProperties: { frozenRowCount: 1 } },
          fields: 'title,gridProperties.frozenRowCount',
        },
      });
      toAdd = missingTabs.filter((title) => title !== TABS.items);
    }
    toAdd.forEach((title) => {
      requests.push({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } });
    });
    const result = await sheets.batchUpdate(sheetId, requests);
    const newIds = [];
    if (lone && missingTabs.includes(TABS.items)) newIds.push(lone.sheetId);
    ((result && result.replies) || []).forEach((reply) => {
      if (reply && reply.addSheet) newIds.push(reply.addSheet.properties.sheetId);
    });
    if (newIds.length) {
      await sheets.batchUpdate(sheetId, newIds.map((id) => ({
        repeatCell: {
          range: { sheetId: id, startRowIndex: 0, endRowIndex: 1 },
          cell: { userEnteredFormat: { textFormat: { bold: true } } },
          fields: 'userEnteredFormat.textFormat.bold',
        },
      })));
    }
    repaired.tabsAdded = missingTabs;
  }

  // 2. Read everything in one call and check the header rows.
  const values = await sheets.readTabs(sheetId, TAB_ORDER);
  const writes = [];
  const problems = [];
  for (const tab of TAB_ORDER) {
    const expected = HEADERS[tab];
    const rows = values[tab];
    const header = (rows[0] || []).map((cell) => String(cell ?? '').trim());

    if (header.every((cell) => cell === '')) {
      writes.push({ range: sheets.tabRange(tab, 'A1'), values: [expected] });
      values[tab] = [expected.slice(), ...rows.slice(1)];
      repaired.headerCellsWritten += expected.length;
      continue;
    }

    const mismatches = [];
    expected.forEach((name, i) => {
      if (i < header.length && header[i] !== name) {
        mismatches.push({ col: sheets.columnLetter(i), found: header[i] || '(blank)', expected: name });
      }
    });
    if (mismatches.length) {
      problems.push({ tab, mismatches });
      continue;
    }

    if (header.length < expected.length) {
      // Newer app version added columns: write just the new header cells.
      const start = header.length;
      writes.push({ range: sheets.tabRange(tab, `${sheets.columnLetter(start)}1`), values: [expected.slice(start)] });
      values[tab] = [expected.slice(), ...rows.slice(1)];
      repaired.headerCellsWritten += expected.length - start;
    }
  }
  if (problems.length) throw new SchemaError(problems, sheetUrl);
  await sheets.writeRanges(sheetId, writes);

  // 3. Add any settings the sheet does not have yet, with their defaults.
  const settingsRows = values[TABS.settings].slice(1);
  const existingKeys = new Set(settingsRows.map((row) => String(row[0] ?? '').trim()).filter(Boolean));
  const newSettings = SETTINGS.filter((def) => !existingKeys.has(def.key)).map((def) => [def.key, def.value, def.about]);
  if (newSettings.length) {
    await sheets.appendRows(sheetId, TABS.settings, newSettings);
    repaired.settingsAdded = newSettings.map((row) => row[0]);
  }

  const { settings, warnings } = parseSettings([...settingsRows, ...newSettings]);
  if (settings.schema_version > SCHEMA_VERSION) {
    warnings.push(`The sheet was last used by a newer app version (schema ${settings.schema_version}). Reload to get the latest app.`);
  }

  const unique = dedupeItems(rowsToObjects(HEADERS[TABS.items], values[TABS.items].slice(1)));
  warnings.push(...unique.warnings);

  return {
    items: unique.items,
    wearLog: dedupeEvents(rowsToObjects(HEADERS[TABS.wear], values[TABS.wear].slice(1))),
    feedback: dedupeFeedback(rowsToObjects(HEADERS[TABS.feedback], values[TABS.feedback].slice(1))),
    settings,
    warnings,
    repaired,
  };
}
