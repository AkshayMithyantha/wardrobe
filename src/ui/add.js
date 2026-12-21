import { html, useState } from '../../lib/preact-htm.js';
import { addItem, emptyDraft, describe } from '../items.js';
import { ItemForm } from './item-form.js';
import { PhotoButtons, UploadPreview, usePhotoUpload } from './components.js';

/**
 * Add an item: photo first (it uploads while you tag), then the form.
 * After saving, the screen is ready for the next item straight away.
 */
export function AddScreen({ storage, data, onItemAdded }) {
  const upload = usePhotoUpload(storage.files.photos.id);
  const [formKey, setFormKey] = useState(0);
  const [lastSaved, setLastSaved] = useState(null);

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
        <p class="muted">Lay it flat on the bed, fill the frame, good light. The photo is shrunk to about 100 KB on the phone before upload.</p>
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
            onSubmit=${submit}
            onCancel=${cancel}
          />`}
    </section>
  `;
}
