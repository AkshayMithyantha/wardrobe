import { html, render, useState, useEffect } from '../lib/preact-htm.js';
import { configProblems } from './config.js';
import * as auth from './auth.js';
import { registerServiceWorker } from './sw-register.js';
import {
  LoadingScreen,
  ConfigScreen,
  SignInScreen,
  ScopeScreen,
  NoAccessScreen,
  ErrorScreen,
  HomeScreen,
} from './ui/screens.js';

/**
 * Decides what to show on startup. Order matters:
 * config → Google's redirect answer → stored token → silent sign-in → Drive scopes → owner check.
 */
async function boot() {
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

  let profile;
  try {
    profile = await auth.fetchProfile(token);
  } catch (error) {
    if (error instanceof auth.AuthExpiredError) {
      if (auth.canTrySilent()) {
        auth.startSignIn({ silent: true });
        return { view: 'loading', message: 'Refreshing sign-in…' };
      }
      return { view: 'signin', reason: 'expired' };
    }
    throw error;
  }

  if (!auth.isOwner(profile)) {
    auth.signOut();
    return { view: 'noaccess', email: profile.email };
  }

  return { view: 'home', profile, token };
}

function App() {
  const [state, setState] = useState({ view: 'loading', message: 'Starting…' });

  useEffect(() => {
    boot()
      .then(setState)
      .catch((error) => setState({ view: 'error', message: error.message || String(error) }));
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
      return html`<${ErrorScreen} message=${state.message} />`;
    case 'home':
      return html`<${HomeScreen} profile=${state.profile} token=${state.token} />`;
    default:
      return html`<${LoadingScreen} message=${state.message} />`;
  }
}

render(html`<${App} />`, document.getElementById('app'));
registerServiceWorker();
