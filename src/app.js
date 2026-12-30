import { html, render, useState, useEffect, useCallback, useRef } from '../lib/preact-htm.js';
import { configProblems } from './config.js';
import * as auth from './auth.js';
import { registerServiceWorker } from './sw-register.js';
import {
  connectStorage, loadData, startFresh, StorageMissingError, SchemaError,
} from './storage.js';
import {
  LoadingScreen, ConfigScreen, SignInScreen, ScopeScreen, NoAccessScreen,
  ErrorScreen, StorageMissingScreen, SchemaScreen,
} from './ui/screens.js';
import { Header } from './ui/layout.js';
import { HomeScreen } from './ui/home.js';
import { SettingsScreen } from './ui/settings.js';
import { friendlyMessage } from './ui/errors.js';
import { recordTiming, sinceLoad } from './timings.js';
import { APP_VERSION, WHATS_NEW } from './version.js';
import { localDate } from './dates.js';
import { UNSAVED_KEY } from './google/api.js';

const RETURN_REFRESH_MS = 30 * 60 * 1000;
const SEEN_VERSION_KEY = 'wardrobe.seenVersion';

/** True while the device says it is offline. */
function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return online;
}

/** Shown once after an expired sign-in interrupted a save. */
function UnsavedNote() {
  const [show, setShow] = useState(() => sessionStorage.getItem(UNSAVED_KEY) === '1');
  useEffect(() => { sessionStorage.removeItem(UNSAVED_KEY); }, []);
  if (!show) return null;
  return html`
    <section class="card card-note whats-new" role="alert">
      <p><strong>Your last tap was not saved.</strong> Google sign-in had expired and has now been renewed. Please do it again.</p>
      <button class="inline-link" onClick=${() => setShow(false)}>OK</button>
    </section>`;
}

function WhatsNew() {
  const note = WHATS_NEW[APP_VERSION];
  const [seen, setSeen] = useState(() => {
    try {
      return localStorage.getItem(SEEN_VERSION_KEY) === APP_VERSION;
    } catch {
      return true;
    }
  });
  if (!note || seen) return null;
  const dismiss = () => {
    try { localStorage.setItem(SEEN_VERSION_KEY, APP_VERSION); } catch { /* ignore */ }
    setSeen(true);
  };
  return html`
    <section class="card card-note whats-new" role="status">
      <p><strong>Updated to ${APP_VERSION}.</strong> ${note}</p>
      <button class="inline-link" onClick=${dismiss}>OK</button>
    </section>`;
}
import { AddScreen } from './ui/add.js';
import { ItemsScreen, EditItemScreen } from './ui/item-list.js';
import { InsightsScreen } from './ui/insights.js';

/**
 * Sign-in part of startup. Order: config → Google's redirect answer → stored token →
 * silent sign-in → Drive scopes → owner check. Returns a screen state, or { view: 'signed-in', ... }.
 */
async function signIn() {
  const problems = configProblems();
  if (problems.length) return { view: 'config', problems };

  const redirect = auth.consumeRedirect();
  const token = auth.currentToken();

  if (!token) {
    if (redirect && redirect.error) return { view: 'signin', reason: redirect.error };
    if (auth.canTrySilent()) {
      auth.startSignIn({ silent: true });
      return { view: 'loading', message: 'Signing in…' };
    }
    return { view: 'signin', reason: null };
  }

  if (auth.missingScopes(token).length) return { view: 'scopes' };

  const profile = await auth.fetchProfile(token);
  if (!auth.isOwner(profile)) {
    auth.signOut();
    return { view: 'noaccess', email: profile.email };
  }
  return { view: 'signed-in', profile, token };
}

function errorState(error) {
  if (error instanceof auth.AuthExpiredError) {
    if (auth.isRedirecting()) return { view: 'loading', message: 'Refreshing sign-in…' };
    return { view: 'signin', reason: 'expired' };
  }
  if (error instanceof StorageMissingError) return { view: 'storage-missing', error };
  if (error instanceof SchemaError) return { view: 'schema', error };
  return { view: 'error', message: friendlyMessage(error) };
}

function App() {
  const [state, setState] = useState({ view: 'loading', message: 'Starting…' });
  const [page, setPage] = useState('home');
  const [editId, setEditId] = useState(null);
  const online = useOnline();
  const placeRef = useRef({ page: 'home', editId: null });
  placeRef.current = { page, editId };

  // Coming back to the app after a while (or on a new day) reloads it: fresh data, weather, sign-in and code.
  // Not while adding or editing an item, so a half-filled form is never lost.
  useEffect(() => {
    let hiddenAt = null;
    let hiddenDay = localDate();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        hiddenDay = localDate();
        return;
      }
      if (!hiddenAt) return;
      const { page: where, editId: editing } = placeRef.current;
      const safe = where !== 'add' && !editing;
      if (safe && (Date.now() - hiddenAt > RETURN_REFRESH_MS || localDate() !== hiddenDay)) location.reload();
      hiddenAt = null;
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const navigate = useCallback((next) => {
    setEditId(null);
    setPage(next);
    window.scrollTo(0, 0);
  }, []);

  const updateItems = useCallback((change) => {
    setState((current) => ({ ...current, data: { ...current.data, items: change(current.data.items) } }));
  }, []);
  const onDataChange = useCallback((change) => {
    setState((current) => ({ ...current, data: change(current.data) }));
  }, []);
  const onItemAdded = useCallback((item) => updateItems((items) => [...items, item]), [updateItems]);
  const onItemUpdated = useCallback(
    (item) => updateItems((items) => items.map((existing) => (existing.id === item.id ? item : existing))),
    [updateItems],
  );

  const start = useCallback(async () => {
    setState({ view: 'loading', message: 'Starting…' });
    try {
      const signedIn = await signIn();
      if (signedIn.view !== 'signed-in') {
        setState(signedIn);
        return;
      }
      setState({ view: 'loading', message: 'Opening your wardrobe…' });
      const storage = await connectStorage();
      const data = await loadData(storage.files.sheet.id, storage.files.sheet.webViewLink);
      setState({ view: 'ready', profile: signedIn.profile, token: signedIn.token, storage, data });
      recordTiming('open', sinceLoad());
    } catch (error) {
      console.error(error);
      setState(errorState(error));
    }
  }, []);

  useEffect(() => { start(); }, [start]);

  const onConfigSaved = useCallback((config) => {
    setState((current) => ({ ...current, storage: { ...current.storage, config } }));
  }, []);

  switch (state.view) {
    case 'config':
      return html`<${ConfigScreen} problems=${state.problems} />`;
    case 'signin':
      return html`<${SignInScreen} reason=${state.reason} />`;
    case 'scopes':
      return html`<${ScopeScreen} />`;
    case 'noaccess':
      return html`<${NoAccessScreen} email=${state.email} />`;
    case 'error':
      return html`<${ErrorScreen} message=${state.message} onRetry=${start} />`;
    case 'storage-missing':
      return html`<${StorageMissingScreen}
        missing=${state.error.missing}
        onRetry=${start}
        onStartFresh=${async () => {
          try {
            await startFresh(state.error.configFileId, state.error.config);
            await start();
          } catch (error) {
            setState(errorState(error));
          }
        }}
      />`;
    case 'schema':
      return html`<${SchemaScreen} problems=${state.error.problems} sheetUrl=${state.error.sheetUrl} onRetry=${start} />`;
    case 'ready': {
      const { storage, data } = state;
      const editing = editId ? data.items.find((item) => item.id === editId) : null;
      let body;
      if (page === 'settings') {
        body = html`<${SettingsScreen} profile=${state.profile} token=${state.token} storage=${storage} data=${data} onConfigSaved=${onConfigSaved} />`;
      } else if (page === 'add') {
        body = html`<${AddScreen} storage=${storage} data=${data} onItemAdded=${onItemAdded} />`;
      } else if (page === 'insights') {
        body = html`<${InsightsScreen} data=${data} onOpenItem=${(id) => { setPage('items'); setEditId(id); window.scrollTo(0, 0); }} />`;
      } else if (page === 'items' && editing) {
        body = html`<${EditItemScreen} key=${editing.id} item=${editing} data=${data} storage=${storage} onItemUpdated=${onItemUpdated} onDataChange=${onDataChange} onBack=${() => setEditId(null)} />`;
      } else if (page === 'items') {
        body = html`<${ItemsScreen} data=${data} onEdit=${(id) => { setEditId(id); window.scrollTo(0, 0); }} onNavigate=${navigate} />`;
      } else {
        body = html`<${HomeScreen} storage=${storage} data=${data} onNavigate=${navigate} onDataChange=${onDataChange} />`;
      }
      return html`
        <${Header} page=${page} onNavigate=${navigate} />
        ${!online && html`<p class="offline-banner" role="status">You're offline. Saving and new photos need the internet.</p>`}
        ${page === 'home' && html`<${UnsavedNote} /><${WhatsNew} />`}
        ${body}`;
    }
    default:
      return html`<${LoadingScreen} message=${state.message} />`;
  }
}

const root = document.getElementById('app');
root.textContent = ''; // removes the "Loading…" line from index.html
render(html`<${App} />`, root);
registerServiceWorker();
