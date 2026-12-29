import { html, useState, useEffect, useRef } from '../../lib/preact-htm.js';
import { addItem, emptyDraft, describe } from '../items.js';
import { prepareImage, AI_MAX_EDGE } from '../images.js';
import { tagItem } from '../ai/gemini.js';
import { ItemForm } from './item-form.js';
import { PhotoButtons, UploadPreview, usePhotoUpload } from './components.js';

/**
 * Add an item: photo first. While it uploads, a small copy goes to Gemini, whose tags fill the form.
 * After saving, the screen is ready for the next item straight away.
 */
export function AddScreen({ storage, data, onItemAdded }) {
  const upload = usePhotoUpload(storage.files.photos.id);
  const [formKey, setFormKey] = useState(0);
  const [lastSaved, setLastSaved] = useState(null);
  const [ai, setAi] = useState(null);
  const runRef = useRef(0);
  const key = storage.config.geminiKey || '';
  const model = data.settings.gemini_model;
  const blob = upload.photo && upload.photo.blob;

  const runTagging = async (photoBlob) => {
    runRef.current += 1;
    const run = runRef.current;
    if (!key || !photoBlob) {
      setAi(null);
      return;
    }
    setAi({ status: 'running' });
    try {
      const { blob: small } = await prepareImage(photoBlob, AI_MAX_EDGE);
      const result = await tagItem(key, model, small);
      if (run === runRef.current) setAi({ status: 'done', ...result, model, at: new Date().toISOString() });
    } catch (error) {
      if (run === runRef.current) setAi({ status: 'failed', error: error.message || String(error) });
    }
  };

  useEffect(() => {
    if (blob) runTagging(blob);
    else {
      runRef.current += 1;
      setAi(null);
    }
    // runs once per new photo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blob]);

  const submit = async (draft) => {
    const photoId = await upload.fileId();
    const item = await addItem(storage.files.sheet.id, data.items, { ...draft, photo_id: photoId });
    upload.commit();
    onItemAdded(item);
    setLastSaved(item);
    setFormKey((k) => k + 1);
  };

  const cancel = () => {
    upload.discard();
    setFormKey((k) => k + 1);
  };

  if (!upload.photo) {
    return html`
      ${lastSaved && html`
        <section class="card card-note" role="status">
          <p><strong>Saved ${lastSaved.id}</strong>: ${describe(lastSaved)}. Next one?</p>
        </section>`}
      <section class="card">
        <h1>Add an item</h1>
        <p class="muted">Lay it flat on the bed, fill the frame, good light. The photo is shrunk to about 100 KB on the phone before upload${key ? ', and Gemini suggests the tags' : ''}.</p>
        <${PhotoButtons} onFile=${(file) => { setLastSaved(null); upload.pick(file); }} />
      </section>
    `;
  }

  const photoReady = upload.photo.status === 'done';
  return html`
    <section class="card">
      <${UploadPreview} photo=${upload.photo} onRetry=${upload.retry} />
      ${upload.photo.unreadable
        ? html`<${PhotoButtons} onFile=${upload.pick} takeLabel="Take again" chooseLabel="Choose another" />`
        : html`<${ItemForm}
            key=${formKey}
            initial=${emptyDraft()}
            photoReady=${photoReady}
            submitLabel="Save item"
            ai=${ai}
            hasAiKey=${Boolean(key)}
            onRetryAi=${() => runTagging(blob)}
            onSubmit=${submit}
            onCancel=${cancel}
          />`}
    </section>
  `;
}
