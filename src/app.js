import { html, render, useState, useEffect, useCallback } from '../lib/preact-htm.js';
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
  return { view: 'error', message: error.message || String(error) };
}

function App() {
  const [state, setState] = useState({ view: 'loading', message: 'Starting…' });
  const [page, setPage] = useState('home');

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
    case 'ready':
      return html`
        <${Header} page=${page} onNavigate=${setPage} />
        ${page === 'settings'
          ? html`<${SettingsScreen} profile=${state.profile} token=${state.token} storage=${state.storage} data=${state.data} onConfigSaved=${onConfigSaved} />`
          : html`<${HomeScreen} storage=${state.storage} data=${state.data} onNavigate=${setPage} />`}
      `;
    default:
      return html`<${LoadingScreen} message=${state.message} />`;
  }
}

render(html`<${App} />`, document.getElementById('app'));
registerServiceWorker();
