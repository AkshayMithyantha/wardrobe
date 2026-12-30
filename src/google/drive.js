// Google Drive calls. With the drive.file scope the app only ever sees files it created.
// Every file the app creates carries appProperties.wardrobeRole so it can be found again.

import { googleFetch, ApiError } from './api.js';

const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const FILE_FIELDS = 'id,name,mimeType,trashed,webViewLink,appProperties';
const CONFIG_NAME = 'config.json';

export const ROLES = { root: 'root', photos: 'photos', sheet: 'sheet' };

/** First non-trashed file the app created with this role, or null. */
export async function findByRole(role) {
  const params = new URLSearchParams({
    q: `appProperties has { key='wardrobeRole' and value='${role}' } and trashed = false`,
    spaces: 'drive',
    fields: `files(${FILE_FIELDS})`,
    orderBy: 'createdTime',
    pageSize: '10',
  });
  const data = await googleFetch(`${DRIVE}/files?${params}`);
  return (data && data.files && data.files[0]) || null;
}

/** File metadata, or null if it no longer exists (or the app can no longer see it). */
export async function getFile(id) {
  try {
    return await googleFetch(`${DRIVE}/files/${encodeURIComponent(id)}?fields=${FILE_FIELDS}`);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
    throw error;
  }
}

function createFile(metadata) {
  return googleFetch(`${DRIVE}/files?fields=${FILE_FIELDS}`, { method: 'POST', json: metadata });
}

export function createFolder(name, role, parentId) {
  return createFile({
    name,
    mimeType: FOLDER_MIME,
    parents: parentId ? [parentId] : undefined,
    appProperties: { wardrobeRole: role },
  });
}

/** Creates an empty Google Sheet inside a folder (it starts with one tab called "Sheet1"). */
export function createSpreadsheet(name, role, parentId) {
  return createFile({
    name,
    mimeType: SHEET_MIME,
    parents: parentId ? [parentId] : undefined,
    appProperties: { wardrobeRole: role },
  });
}

// ---- Photos -----------------------------------------------------------------------------

/** Uploads an image Blob into a folder; returns { id, name }. */
export function uploadPhoto(blob, name, parentId) {
  const boundary = `wardrobe-${Math.random().toString(36).slice(2)}`;
  const metadata = {
    name,
    parents: [parentId],
    mimeType: blob.type || 'image/jpeg',
    appProperties: { wardrobeRole: 'photo' },
  };
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\nContent-Type: ${metadata.mimeType}\r\n\r\n`,
    blob,
    `\r\n--${boundary}--\r\n`,
  ]);
  return googleFetch(`${UPLOAD}/files?uploadType=multipart&fields=id,name`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
}

/** Every non-trashed file directly inside a folder: [{ id, name, size, createdTime }]. */
export async function listChildren(folderId) {
  const files = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      spaces: 'drive',
      fields: 'nextPageToken,files(id,name,size,createdTime)',
      pageSize: '1000',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await googleFetch(`${DRIVE}/files?${params}`);
    files.push(...((data && data.files) || []));
    pageToken = (data && data.nextPageToken) || '';
  } while (pageToken);
  return files;
}

/** Downloads a file's bytes as a Blob. */
export async function downloadFile(id) {
  const response = await googleFetch(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`, { raw: true });
  return response.blob();
}

/** Moves a file the app created to the Drive trash (recoverable for 30 days). */
export async function trashFile(id) {
  await googleFetch(`${DRIVE}/files/${encodeURIComponent(id)}?fields=id`, { method: 'PATCH', json: { trashed: true } });
}

// ---- Hidden app-data file (appDataFolder/config.json) -----------------------------------

/** Returns { fileId, data } — both null when the file does not exist yet. */
export async function readAppConfig() {
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q: `name = '${CONFIG_NAME}'`,
    fields: 'files(id,name,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '10',
  });
  const list = await googleFetch(`${DRIVE}/files?${params}`);
  const file = list && list.files && list.files[0];
  if (!file) return { fileId: null, data: null };
  const content = await googleFetch(`${DRIVE}/files/${encodeURIComponent(file.id)}?alt=media`);
  let data = content;
  if (typeof content === 'string') {
    try {
      data = content.trim() ? JSON.parse(content) : {};
    } catch {
      data = {};
    }
  }
  return { fileId: file.id, data: data || {} };
}

/** Creates or replaces config.json; returns its file ID. */
export async function writeAppConfig(fileId, data) {
  const content = JSON.stringify(data, null, 2);
  if (fileId) {
    await googleFetch(`${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: content,
    });
    return fileId;
  }
  const boundary = `wardrobe-${Math.random().toString(36).slice(2)}`;
  const metadata = { name: CONFIG_NAME, parents: ['appDataFolder'], mimeType: 'application/json' };
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    content,
    `--${boundary}--`,
    '',
  ].join('\r\n');
  const created = await googleFetch(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return created.id;
}
