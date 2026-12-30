import { html, useState, useMemo } from '../../lib/preact-htm.js';
import { CATEGORIES } from '../vocab.js';
import {
  isRetired, describe, itemToDraft, draftToItem, updateItem, today,
} from '../items.js';
import { trashFile } from '../google/drive.js';
import { deriveItemState, STATUS } from '../state.js';
import { appendEvent } from '../events.js';
import { daysBetween } from '../dates.js';

/** Short status label for an item, or '' when it is simply clean. */
function statusLabel(state) {
  if (!state) return '';
  if (state.status === STATUS.laundry) return 'in laundry';
  if (state.status === STATUS.rotation) return `in rotation · ${state.wearsLeft} wear${state.wearsLeft === 1 ? '' : 's'} left`;
  return '';
}

function wearSummary(state, now = new Date()) {
  if (!state || !state.wearTotal) return 'Not worn yet.';
  const days = daysBetween(state.lastWorn, now);
  return `Worn ${state.wearTotal} time${state.wearTotal === 1 ? '' : 's'}; last ${days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`}.`;
}
import { ItemForm } from './item-form.js';
import { Photo, PhotoButtons, UploadPreview, usePhotoUpload } from './components.js';

function shortOccasions(item) {
  const map = { 'Business Formal': 'Formal', 'Business Casual': 'Biz casual', 'Pub Dinner': 'Pub', 'Weekend Casual': 'Weekend' };
  return String(item.formality || '').split(',').map((o) => map[o.trim()] || o.trim()).filter(Boolean).join(' · ');
}

/** All items, active or retired, grouped by category. Tap one to edit, retire or restore it. */
export function ItemsScreen({ data, onEdit, onNavigate }) {
  const [show, setShow] = useState('active');
  const retiredCount = data.items.filter(isRetired).length;
  const list = data.items.filter((item) => (show === 'active' ? !isRetired(item) : isRetired(item)));
  const derived = useMemo(() => deriveItemState(data.items, data.wearLog, data.feedback), [data.items, data.wearLog, data.feedback]);

  return html`
    <section class="card">
      <div class="row-between">
        <h1>Items</h1>
        <div class="nav" role="group" aria-label="Show">
          <button class=${`nav-btn ${show === 'active' ? 'active' : ''}`} aria-pressed=${show === 'active'} onClick=${() => setShow('active')}>Active</button>
          <button class=${`nav-btn ${show === 'retired' ? 'active' : ''}`} aria-pressed=${show === 'retired'} onClick=${() => setShow('retired')}>Retired ${retiredCount || ''}</button>
        </div>
      </div>
      ${list.length === 0 && html`
        <p class="muted">${show === 'active' ? 'Nothing here yet.' : 'No retired items.'}</p>
        ${show === 'active' && html`<button class="btn btn-primary" onClick=${() => onNavigate('add')}>Add your first item</button>`}
      `}
    </section>
    ${CATEGORIES.map((category) => {
      const group = list.filter((item) => item.category === category);
      if (!group.length) return null;
      return html`
        <section class="card card-tight">
          <h2>${category} <span class="muted">${group.length}</span></h2>
          <ul class="item-list">
            ${group.map((item) => html`
              <li key=${item.id}>
                <button class="item-row" onClick=${() => onEdit(item.id)}>
                  <${Photo} fileId=${item.photo_id} label=${describe(item)} className="thumb" />
                  <span class="item-text">
                    <span class="item-title">${describe(item)}</span>
                    <span class="muted small">${item.id} · ${shortOccasions(item)}</span>
                    ${statusLabel(derived.items.get(String(item.id))) && html`<span class="status-chip">${statusLabel(derived.items.get(String(item.id)))}</span>`}
                  </span>
                </button>
              </li>
            `)}
          </ul>
        </section>
      `;
    })}
  `;
}

/** Edit one item, change its photo, retire or restore it. */
export function EditItemScreen({ item, data, storage, onItemUpdated, onDataChange, onBack }) {
  const upload = usePhotoUpload(storage.files.photos.id);
  const [retireState, setRetireState] = useState({ busy: false, error: '' });
  const [washState, setWashState] = useState({ busy: false, error: '' });
  const derived = useMemo(() => deriveItemState(data.items, data.wearLog, data.feedback), [data.items, data.wearLog, data.feedback]);
  const itemState = derived.items.get(String(item.id));
  const washable = item.category !== 'Shoes' && itemState && (itemState.status === STATUS.clean || itemState.status === STATUS.rotation);

  const sendToWash = async () => {
    setWashState({ busy: true, error: '' });
    try {
      const field = item.category === 'Top' ? 'top_id' : 'bottom_id';
      const event = await appendEvent(storage.files.sheet.id, { type: 'early_wash', [field]: item.id });
      onDataChange((d) => ({ ...d, wearLog: [...d.wearLog, event] }));
      setWashState({ busy: false, error: '' });
    } catch (error) {
      setWashState({ busy: false, error: error.message });
    }
  };
  const sheetId = storage.files.sheet.id;
  const retired = isRetired(item);

  const submit = async (draft) => {
    let photoId = item.photo_id;
    if (upload.photo) photoId = await upload.fileId();
    // retired_on and added_on come from the saved item, never from the form (Retire may have run meanwhile).
    const updated = await updateItem(sheetId, {
      ...item,
      ...draftToItem({ ...draft, photo_id: photoId }),
      retired_on: item.retired_on,
      added_on: item.added_on,
    });
    if (photoId !== item.photo_id && item.photo_id) trashFile(item.photo_id).catch(() => {});
    upload.commit();
    onItemUpdated(updated);
    onBack();
  };

  const cancel = () => {
    upload.discard();
    onBack();
  };

  const toggleRetired = async () => {
    setRetireState({ busy: true, error: '' });
    try {
      const updated = await updateItem(sheetId, { ...item, retired_on: retired ? '' : today() });
      onItemUpdated(updated);
      setRetireState({ busy: false, error: '' });
    } catch (error) {
      setRetireState({ busy: false, error: error.message });
    }
  };

  return html`
    <section class="card">
      <div class="row-between">
        <h1>${item.id}</h1>
        <button class="inline-link" onClick=${cancel}>Back</button>
      </div>
      ${retired && html`<p class="status status-bad">Retired on ${item.retired_on}. It is left out of suggestions, laundry and insights; its history is kept.</p>`}
      <p class="muted small">${wearSummary(itemState)}${statusLabel(itemState) ? ` Now ${statusLabel(itemState)}.` : ''}${itemState && itemState.dislikes ? ` ${itemState.dislikes} thumbs-down.` : ''}</p>
      ${upload.photo
        ? html`<${UploadPreview} photo=${upload.photo} onRetry=${upload.retry} />`
        : html`<${Photo} fileId=${item.photo_id} label=${describe(item)} className="upload-img" />`}
      <details class="details">
        <summary>Change photo</summary>
        <${PhotoButtons} onFile=${upload.pick} takeLabel="Take new photo" chooseLabel="Choose from gallery" />
      </details>
      <${ItemForm}
        key=${item.id}
        initial=${itemToDraft(item)}
        photoReady=${!upload.photo || upload.photo.status === 'done'}
        submitLabel="Save changes"
        onSubmit=${submit}
        onCancel=${cancel}
      />
    </section>
    ${washable && html`
      <section class="card">
        <h2>Got dirty or wet?</h2>
        <p class="muted small">Sends it to the laundry basket now${itemState.status === STATUS.rotation ? ', even with wears left' : ''}. Laundry done brings it back.</p>
        <button class="btn" onClick=${sendToWash} disabled=${washState.busy}>${washState.busy ? 'Saving…' : 'Send to wash now'}</button>
        ${washState.error && html`<p class="status status-bad">${washState.error}</p>`}
      </section>`}
    <section class="card">
      <h2>${retired ? 'Restore' : 'Retire'}</h2>
      <p class="muted small">${retired
        ? 'Brings it back into suggestions, laundry and insights.'
        : "For clothes you no longer own. It leaves suggestions, laundry and insights; its wear history stays and you can restore it."}</p>
      <button class="btn" onClick=${toggleRetired} disabled=${retireState.busy}>
        ${retireState.busy ? 'Saving…' : retired ? 'Restore item' : 'Retire item'}
      </button>
      ${retireState.error && html`<p class="status status-bad">${retireState.error}</p>`}
    </section>
  `;
}
