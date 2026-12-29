// Photo cache: each Drive photo is downloaded once (with the sign-in token) and kept in IndexedDB.
// Photos never change (a new photo gets a new file ID), so cached copies never go stale.

import { downloadFile } from './google/drive.js';

const DB_NAME = 'wardrobe';
const STORE = 'photos';
const MAX_PARALLEL_DOWNLOADS = 4;

let dbPromise = null;
const urls = new Map(); // fileId -> object URL
const pending = new Map(); // fileId -> Promise<url>
const queue = [];
let active = 0;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

async function idb(mode, action) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = action(tx.objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const idbGet = (key) => idb('readonly', (store) => store.get(key)).catch(() => undefined);
const idbPut = (key, blob) => idb('readwrite', (store) => store.put(blob, key)).catch(() => undefined);

function runQueued(task) {
  return new Promise((resolve, reject) => {
    queue.push({ task, resolve, reject });
    pump();
  });
}

function pump() {
  while (active < MAX_PARALLEL_DOWNLOADS && queue.length) {
    const { task, resolve, reject } = queue.shift();
    active += 1;
    task().then(resolve, reject).finally(() => {
      active -= 1;
      pump();
    });
  }
}

/** Object URL already in memory, or null. */
export function cachedPhotoUrl(fileId) {
  return urls.get(fileId) || null;
}

/** Resolves to an object URL for the photo: memory → IndexedDB → Drive download. */
export function photoUrl(fileId) {
  if (!fileId) return Promise.reject(new Error('No photo'));
  if (urls.has(fileId)) return Promise.resolve(urls.get(fileId));
  if (pending.has(fileId)) return pending.get(fileId);
  const promise = (async () => {
    let blob = await idbGet(fileId);
    if (!blob) {
      blob = await runQueued(() => downloadFile(fileId));
      await idbPut(fileId, blob);
    }
    const url = URL.createObjectURL(blob);
    urls.set(fileId, url);
    return url;
  })().finally(() => pending.delete(fileId));
  pending.set(fileId, promise);
  return promise;
}

/** Puts a just-uploaded photo straight into the cache, so it is never downloaded. */
export async function cachePhoto(fileId, blob) {
  if (!urls.has(fileId)) urls.set(fileId, URL.createObjectURL(blob));
  await idbPut(fileId, blob);
}
