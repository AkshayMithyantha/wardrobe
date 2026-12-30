import { html, useState, useEffect } from '../../lib/preact-htm.js';
import * as auth from '../auth.js';
import { checkKey } from '../ai/gemini.js';
import { saveConfig } from '../storage.js';
import { isStandalone } from '../sw-register.js';
import { APP_VERSION } from '../version.js';
import { ExternalLink } from './layout.js';
import { timingSummary } from '../timings.js';
import { listChildren, trashFile } from '../google/drive.js';
import { findUnusedPhotos } from '../photo-cleanup.js';
import { friendlyMessage } from './errors.js';

const seconds = (ms) => `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`;

function SpeedCard() {
  const t = timingSummary();
  return html`
    <section class="card">
      <h2>Speed</h2>
      ${t.open.count || t.wear.count
        ? html`<dl class="kv">
            <dt>Opening</dt><dd>${t.open.count ? `${seconds(t.open.median)} typical (last ${t.open.count})` : 'not measured yet'}</dd>
            <dt>Open → Wear this</dt><dd>${t.wear.count ? `${seconds(t.wear.median)} typical (last ${t.wear.count})` : 'not measured yet'}</dd>
          </dl>
          <p class=${`small ${t.wear.median && t.wear.median > 30000 ? 'status-bad' : 'muted'}`}>Target: the whole morning pick in under 30 seconds. Measured on this device from the final page load.</p>`
        : html`<p class="muted small">Measured on this device as you use the app. Target: the whole morning pick in under 30 seconds.</p>`}
    </section>`;
}

function PhotoCleanupCard({ storage, data }) {
  const [state, setState] = useState({ status: 'idle' });
  const scan = async () => {
    setState({ status: 'scanning' });
    try {
      const files = await listChildren(storage.files.photos.id);
      const unused = findUnusedPhotos(files, data.items);
      setState({ status: 'scanned', total: files.length, unused });
    } catch (error) {
      setState({ status: 'error', message: friendlyMessage(error) });
    }
  };
  const clean = async () => {
    const { unused } = state;
    setState({ ...state, status: 'cleaning', done: 0 });
    let done = 0;
    try {
      for (const file of unused) {
        await trashFile(file.id);
        done += 1;
        setState((s) => ({ ...s, done }));
      }
      setState({ status: 'cleaned', count: done });
    } catch (error) {
      setState({ status: 'error', message: `${done} moved to the trash, then: ${friendlyMessage(error)}` });
    }
  };
  return html`
    <section class="card">
      <h2>Unused photos</h2>
      <p class="muted small">Photos in Wardrobe/photos that no item uses, left behind by an interrupted add. Photos from the last hour are skipped. Cleaning moves them to the Drive trash (recoverable for 30 days).</p>
      ${state.status === 'idle' && html`<button class="btn" onClick=${scan}>Check for unused photos</button>`}
      ${state.status === 'scanning' && html`<p class="status">Checking…</p>`}
      ${state.status === 'scanned' && html`
        <p class="status">${state.total} photos in Drive, ${state.unused.length} unused.</p>
        ${state.unused.length > 0 && html`<button class="btn" onClick=${clean}>Move ${state.unused.length} to Drive trash</button>`}`}
      ${state.status === 'cleaning' && html`<p class="status">Moving… ${state.done} of ${state.unused.length}</p>`}
      ${state.status === 'cleaned' && html`<p class="status status-ok">Moved ${state.count} unused photo${state.count === 1 ? '' : 's'} to the Drive trash.</p>`}
      ${state.status === 'error' && html`<p class="status status-bad">${state.message}</p>`}
    </section>`;
}

function GeminiKeyCard({ storage, model, onConfigSaved }) {
  const [keyInput, setKeyInput] = useState('');
  const [status, setStatus] = useState(null); // { busy?, ok?, message }
  const saved = storage.config.geminiKey || '';

  const save = async (event) => {
    event.preventDefault();
    const key = keyInput.trim();
    if (!key) return;
    setStatus({ busy: true, message: 'Checking the key with Google…' });
    const result = await checkKey(key, model);
    if (!result.ok) {
      setStatus({ ok: false, message: `Not saved. ${result.message}` });
      return;
    }
    try {
      const config = await saveConfig(storage.configFileId, { ...storage.config, geminiKey: key });
      onConfigSaved(config);
      setKeyInput('');
      setStatus({ ok: result.modelFound, message: `Saved. ${result.message}` });
    } catch (error) {
      setStatus({ ok: false, message: `The key works but could not be saved: ${error.message}` });
    }
  };

  const testSaved = async () => {
    setStatus({ busy: true, message: 'Checking the saved key with Google…' });
    const result = await checkKey(saved, model);
    setStatus({ ok: result.ok && result.modelFound, message: result.message });
  };

  const remove = async () => {
    setStatus({ busy: true, message: 'Removing…' });
    try {
      const { geminiKey, ...rest } = storage.config;
      const config = await saveConfig(storage.configFileId, rest);
      onConfigSaved(config);
      setStatus({ ok: true, message: 'Key removed. Tagging falls back to the manual form.' });
    } catch (error) {
      setStatus({ ok: false, message: `Could not remove the key: ${error.message}` });
    }
  };

  return html`
    <section class="card">
      <h2>Gemini API key</h2>
      <p class="muted small">
        ${saved ? `Saved key ending in …${saved.slice(-4)}.` : 'No key yet.'}
        Stored only in a hidden file in your own Drive. Create one at <${ExternalLink} href="https://aistudio.google.com/apikey">AI Studio<//> (README, Milestone 2).
      </p>
      <form onSubmit=${save}>
        <label class="field">
          <span class="field-label">${saved ? 'Replace key' : 'Paste key'}</span>
          <input
            type="password"
            autocomplete="off"
            autocapitalize="off"
            spellcheck=${false}
            value=${keyInput}
            onInput=${(e) => setKeyInput(e.target.value)}
            placeholder="AQ.… or AIza…"
          />
        </label>
        <button type="submit" class="btn btn-primary" disabled=${!keyInput.trim() || (status && status.busy)}>Save and test</button>
      </form>
      ${saved && html`
        <div class="button-row">
          <button class="btn" onClick=${testSaved} disabled=${status && status.busy}>Test saved key</button>
          <button class="btn btn-quiet" onClick=${remove} disabled=${status && status.busy}>Remove key</button>
        </div>`}
      ${status && html`<p class=${`status ${status.busy ? '' : status.ok ? 'status-ok' : 'status-bad'}`} role="status">${status.message}</p>`}
    </section>
  `;
}

function SessionCard({ profile, token }) {
  const [minutes, setMinutes] = useState(auth.minutesLeft(token));
  useEffect(() => {
    const timer = setInterval(() => setMinutes(auth.minutesLeft(token)), 30000);
    return () => clearInterval(timer);
  }, [token]);

  return html`
    <section class="card">
      <h2>This device</h2>
      <dl class="kv">
        <dt>Signed in</dt><dd>${profile.email}</dd>
        <dt>Sign-in</dt><dd>${minutes} min left, renews on its own</dd>
        <dt>Mode</dt><dd>${isStandalone() ? 'Installed app' : 'Browser tab'}</dd>
        <dt>Version</dt><dd>${APP_VERSION}</dd>
      </dl>
      <button class="btn" onClick=${() => auth.testSilentSignIn()}>Test silent sign-in</button>
      <button class="btn btn-quiet" onClick=${() => { auth.signOut(); location.reload(); }}>Sign out on this device</button>
    </section>
  `;
}

export function SettingsScreen({ profile, token, storage, data, onConfigSaved }) {
  const { files } = storage;
  return html`
    <${GeminiKeyCard} storage=${storage} model=${data.settings.gemini_model} onConfigSaved=${onConfigSaved} />
    <section class="card">
      <h2>Your data</h2>
      <p class="muted small">Thresholds such as the sweater temperature and repeat windows live in the sheet's Settings tab. Edit them there; the app picks them up the next time it opens.</p>
      <div class="link-row">
        <${ExternalLink} href=${files.sheet.webViewLink}>Open data sheet<//>
        <${ExternalLink} href=${files.root.webViewLink}>Open Wardrobe folder<//>
      </div>
    </section>
    <${SpeedCard} />
    <${PhotoCleanupCard} storage=${storage} data=${data} />
    <${SessionCard} profile=${profile} token=${token} />
  `;
}
