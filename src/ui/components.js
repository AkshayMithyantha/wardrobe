import { html, useState, useEffect, useRef } from '../../lib/preact-htm.js';
import { cachedPhotoUrl, photoUrl, cachePhoto } from '../photos.js';
import { prepareImage, photoFileName } from '../images.js';
import { uploadPhoto, trashFile } from '../google/drive.js';

/**
 * A row of tappable chips. options: strings or { value, label, swatch }.
 * multiple: value is an array. allowClear: tapping the selected chip clears a single value.
 */
export function Chips({ label, options, value, onChange, multiple = false, allowClear = false, hint, flag }) {
  const items = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  const isOn = (v) => (multiple ? value.includes(v) : value === v);
  const toggle = (v) => {
    if (multiple) onChange(isOn(v) ? value.filter((x) => x !== v) : [...value, v]);
    else if (isOn(v)) { if (allowClear) onChange(''); }
    else onChange(v);
  };
  return html`
    <fieldset class="chips-field">
      <legend class="field-label">
        ${label}${hint ? html` <span class="muted">· ${hint}</span>` : ''}${flag ? html` <span class="flag">${flag}</span>` : ''}
      </legend>
      <div class="chips">
        ${items.map((item) => html`
          <button
            type="button"
            class=${`chip ${isOn(item.value) ? 'on' : ''}`}
            aria-pressed=${isOn(item.value)}
            onClick=${() => toggle(item.value)}
          >
            ${item.swatch && html`<span class="swatch" style=${`background:${item.swatch}`} aria-hidden="true"></span>`}
            ${item.label}
          </button>
        `)}
      </div>
    </fieldset>
  `;
}

/** A Drive photo that downloads only when scrolled into view, then comes from the on-device cache. */
export function Photo({ fileId, label, className = '' }) {
  const ref = useRef(null);
  const [url, setUrl] = useState(() => cachedPhotoUrl(fileId));
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setUrl(cachedPhotoUrl(fileId));
    setFailed(false);
  }, [fileId]);

  useEffect(() => {
    if (visible || !ref.current) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '300px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || url || !fileId) return undefined;
    let alive = true;
    photoUrl(fileId)
      .then((u) => { if (alive) setUrl(u); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [visible, fileId, url]);

  return html`
    <div ref=${ref} class=${`photo ${className}`}>
      ${url
        ? html`<img src=${url} alt=${label} />`
        : html`<span class="photo-fallback">${failed || !fileId ? label : ''}</span>`}
    </div>
  `;
}

/**
 * Handles one new photo: shrink → preview → upload in the background → cache.
 * photo: null | { status: 'preparing' | 'uploading' | 'done' | 'failed', previewUrl, fileId, error }
 */
export function usePhotoUpload(folderId) {
  const [photo, setPhoto] = useState(null);
  const blobRef = useRef(null);
  const uploadRef = useRef(null);

  const startUpload = (blob) => {
    setPhoto((p) => ({ ...p, status: 'uploading', error: null }));
    const promise = uploadPhoto(blob, photoFileName(blob), folderId)
      .then(async (meta) => {
        await cachePhoto(meta.id, blob);
        setPhoto((p) => (p ? { ...p, status: 'done', fileId: meta.id } : p));
        return meta.id;
      })
      .catch((error) => {
        setPhoto((p) => (p ? { ...p, status: 'failed', error: error.message } : p));
        throw error;
      });
    promise.catch(() => {});
    uploadRef.current = promise;
    return promise;
  };

  const trashUncommitted = () => {
    const previous = uploadRef.current;
    uploadRef.current = null;
    if (previous) previous.then((id) => trashFile(id)).catch(() => {});
  };

  // Leaving the screen without saving: the uploaded photo is not needed.
  useEffect(() => () => trashUncommitted(), []);

  const pick = async (file) => {
    trashUncommitted();
    blobRef.current = null;
    setPhoto({ status: 'preparing', previewUrl: null, fileId: null, error: null });
    try {
      const { blob } = await prepareImage(file);
      blobRef.current = blob;
      setPhoto({ status: 'uploading', previewUrl: URL.createObjectURL(blob), fileId: null, error: null, blob });
      startUpload(blob);
    } catch (error) {
      setPhoto({ status: 'failed', previewUrl: null, fileId: null, error: error.message, unreadable: true });
    }
  };

  return {
    photo,
    pick,
    retry: () => { if (blobRef.current) startUpload(blobRef.current); },
    /** Resolves to the Drive file ID once the upload has finished. */
    fileId: () => (uploadRef.current ? uploadRef.current : Promise.reject(new Error('Take or choose a photo first.'))),
    /** The photo was saved with an item: keep it. */
    commit: () => { uploadRef.current = null; blobRef.current = null; setPhoto(null); },
    /** The form was cancelled: move the uploaded photo to the Drive trash. */
    discard: () => { trashUncommitted(); blobRef.current = null; setPhoto(null); },
  };
}

/** Two buttons (camera / gallery) wired to hidden file inputs. */
export function PhotoButtons({ onFile, takeLabel = 'Take photo', chooseLabel = 'Choose from gallery' }) {
  const takeRef = useRef(null);
  const chooseRef = useRef(null);
  const handle = (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (file) onFile(file);
  };
  return html`
    <input ref=${takeRef} type="file" accept="image/*" capture="environment" class="visually-hidden" tabindex="-1" aria-label=${takeLabel} onChange=${handle} />
    <input ref=${chooseRef} type="file" accept="image/*" class="visually-hidden" tabindex="-1" aria-label=${chooseLabel} onChange=${handle} />
    <div class="button-row">
      <button type="button" class="btn btn-primary" onClick=${() => takeRef.current.click()}>${takeLabel}</button>
      <button type="button" class="btn" onClick=${() => chooseRef.current.click()}>${chooseLabel}</button>
    </div>
  `;
}

/** Preview + status line for a photo being uploaded. */
export function UploadPreview({ photo, onRetry }) {
  if (!photo) return null;
  const text = {
    preparing: 'Shrinking photo…',
    uploading: 'Uploading to Drive…',
    done: 'Saved to Drive',
    failed: photo.unreadable ? photo.error : `Upload failed: ${photo.error}`,
  }[photo.status];
  return html`
    <div class="upload">
      ${photo.previewUrl
        ? html`<img class="upload-img" src=${photo.previewUrl} alt="New photo" />`
        : html`<div class="upload-img photo-fallback"></div>`}
      <p class=${`status ${photo.status === 'done' ? 'status-ok' : photo.status === 'failed' ? 'status-bad' : ''}`} role="status">
        ${text}
        ${photo.status === 'failed' && !photo.unreadable && html` <button type="button" class="inline-link" onClick=${onRetry}>Retry</button>`}
      </p>
    </div>
  `;
}
