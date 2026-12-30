// Finds photos in Wardrobe/photos that no item uses (left behind by an interrupted add, for example).
// Photos uploaded in the last hour are left alone: another device may still be saving that item.

const RECENT_MS = 60 * 60 * 1000;

/** files: [{ id, name, createdTime }] in the photos folder; items: every item row, retired included. */
export function findUnusedPhotos(files, items, now = new Date()) {
  const used = new Set(items.map((item) => String(item.photo_id || '')).filter(Boolean));
  return files.filter((file) => {
    if (used.has(String(file.id))) return false;
    const created = file.createdTime ? new Date(file.createdTime) : null;
    return !(created && now - created < RECENT_MS);
  });
}
