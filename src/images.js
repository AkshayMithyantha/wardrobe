// Shrinks a camera photo on the phone before it is uploaded: EXIF rotation applied,
// long edge scaled down, re-encoded as WebP (JPEG where WebP encoding is unavailable).

export const PHOTO_MAX_EDGE = 1000;
/** Gemini gets a smaller copy: enough to judge colour, pattern and type, and quicker to send. */
export const AI_MAX_EDGE = 512;
const WEBP_QUALITY = 0.8;
const JPEG_QUALITY = 0.85;

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Decodes an image file; returns { source, width, height, release } where source can be drawn on a canvas. */
async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // fall through to the <img> path (older browsers, unusual formats)
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  try {
    await img.decode();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw new Error('This file could not be read as a photo. Try JPEG or PNG.');
  }
  return {
    source: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    release: () => URL.revokeObjectURL(url),
  };
}

/** Returns { blob, width, height } with the long edge at most maxEdge pixels. */
export async function prepareImage(file, maxEdge = PHOTO_MAX_EDGE) {
  const decoded = await decode(file);
  try {
    const scale = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.source, 0, 0, width, height);
    let blob = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY);
    if (!blob || blob.type !== 'image/webp') blob = await canvasToBlob(canvas, 'image/jpeg', JPEG_QUALITY);
    if (!blob) throw new Error('The photo could not be compressed.');
    return { blob, width, height };
  } finally {
    decoded.release();
  }
}

export function extensionFor(blob) {
  return blob.type === 'image/webp' ? 'webp' : 'jpg';
}

/** A file name like photo-20261221-193005.webp */
export function photoFileName(blob, date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `photo-${stamp}.${extensionFor(blob)}`;
}
