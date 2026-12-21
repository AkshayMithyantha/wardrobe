// Google sign-in using the OAuth 2.0 redirect flow for browser apps.
// Why redirect instead of a popup: installed Android PWAs handle full-page redirects
// reliably, and `prompt=none` lets the app sign back in on open with no tap at all.
// The access token lasts about an hour and lives in sessionStorage (cleared when the app closes).

import { CLIENT_ID, OWNER_EMAIL, SCOPES, REQUIRED_SCOPES } from './config.js';

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v3/userinfo';

const TOKEN_KEY = 'wardrobe.token';
const STATE_KEY = 'wardrobe.oauthState';
const SILENT_AT_KEY = 'wardrobe.silentAttemptAt';
const SILENT_OK_KEY = 'wardrobe.silentOk';
const SIGNED_OUT_KEY = 'wardrobe.signedOut';

const SILENT_RETRY_MS = 2 * 60 * 1000; // never auto-retry a silent sign-in more often than this
const EXPIRY_MARGIN_MS = 60 * 1000; // treat the token as expired one minute early

// Errors Google returns for prompt=none when it needs the user to click something.
const NEEDS_USER = new Set([
  'interaction_required',
  'login_required',
  'consent_required',
  'account_selection_required',
]);

export class AuthExpiredError extends Error {
  constructor() {
    super('Your Google sign-in has expired.');
    this.name = 'AuthExpiredError';
  }
}

/** The exact URL to register in Google Cloud as the redirect URI: this folder, with a trailing slash. */
export function redirectUri() {
  return new URL('./', location.href).href;
}

function readJson(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function randomState() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Leaves the app for Google's sign-in page; Google sends the browser back to redirectUri().
 * silent: no UI at all (fails with an error code if Google needs a click).
 * forceConsent: show the consent screen again (used when Drive access was unticked).
 * chooseAccount: show the account picker (used on the no-access page).
 */
let redirecting = false;

/** True once this page has started leaving for Google's sign-in page. */
export function isRedirecting() {
  return redirecting;
}

export function startSignIn({ silent = false, forceConsent = false, chooseAccount = false } = {}) {
  redirecting = true;
  const state = randomState();
  sessionStorage.setItem(STATE_KEY, JSON.stringify({ state, silent }));
  sessionStorage.removeItem(SIGNED_OUT_KEY);
  if (silent) sessionStorage.setItem(SILENT_AT_KEY, String(Date.now()));

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPES.join(' '),
    include_granted_scopes: 'true',
    state,
  });
  if (!chooseAccount) params.set('login_hint', OWNER_EMAIL);
  if (silent) params.set('prompt', 'none');
  else if (forceConsent) params.set('prompt', 'consent');
  else if (chooseAccount) params.set('prompt', 'select_account');

  location.assign(`${AUTH_ENDPOINT}?${params.toString()}`);
}

/**
 * Reads Google's answer from the URL fragment after a redirect, stores the token and cleans the URL.
 * Returns null when this page load is not a sign-in return.
 * Otherwise returns { token, silent } or { error, silent, needsUser }.
 */
export function consumeRedirect() {
  const fragment = location.hash.startsWith('#') ? location.hash.slice(1) : '';
  if (!fragment) return null;
  const params = new URLSearchParams(fragment);
  if (!params.has('access_token') && !params.has('error')) return null;

  history.replaceState(null, '', location.pathname + location.search);

  const saved = readJson(STATE_KEY);
  sessionStorage.removeItem(STATE_KEY);
  if (!saved || saved.state !== params.get('state')) {
    return { error: 'state_mismatch', silent: false, needsUser: true };
  }

  if (params.has('error')) {
    const error = params.get('error');
    return { error, silent: saved.silent, needsUser: NEEDS_USER.has(error) };
  }

  const expiresInSeconds = Number(params.get('expires_in') || 0);
  const token = {
    accessToken: params.get('access_token'),
    expiresAt: Date.now() + expiresInSeconds * 1000 - EXPIRY_MARGIN_MS,
    scopes: (params.get('scope') || '').split(' ').filter(Boolean),
  };
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify(token));
  if (saved.silent) sessionStorage.setItem(SILENT_OK_KEY, String(Date.now()));
  return { token, silent: saved.silent };
}

/** The stored token if it is still valid, else null. */
export function currentToken() {
  const token = readJson(TOKEN_KEY);
  if (!token || !token.accessToken || !(token.expiresAt > Date.now())) return null;
  return token;
}

export function minutesLeft(token) {
  return Math.max(0, Math.floor((token.expiresAt - Date.now()) / 60000));
}

export function missingScopes(token) {
  return REQUIRED_SCOPES.filter((scope) => !token.scopes.includes(scope));
}

/** True when the app may bounce to Google silently right now without risking a loop. */
export function canTrySilent() {
  if (sessionStorage.getItem(SIGNED_OUT_KEY)) return false;
  const lastAttempt = Number(sessionStorage.getItem(SILENT_AT_KEY) || 0);
  return Date.now() - lastAttempt > SILENT_RETRY_MS;
}

/** True when a silent sign-in has come back with a token during this app session. */
export function silentWorked() {
  return Boolean(sessionStorage.getItem(SILENT_OK_KEY));
}

export function clearToken() {
  sessionStorage.removeItem(TOKEN_KEY);
}

/** Forgets the token on this device and stops automatic sign-in until "Sign in" is tapped. */
export function signOut() {
  clearToken();
  sessionStorage.removeItem(SILENT_OK_KEY);
  sessionStorage.setItem(SIGNED_OUT_KEY, '1');
}

/** Drops the token and proves silent sign-in works by bouncing to Google with prompt=none. */
export function testSilentSignIn() {
  clearToken();
  sessionStorage.removeItem(SILENT_OK_KEY);
  startSignIn({ silent: true });
}

/** Asks Google who is signed in; throws AuthExpiredError if the token was rejected. */
export async function fetchProfile(token) {
  const response = await fetch(USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${token.accessToken}` },
  });
  if (response.status === 401) {
    clearToken();
    throw new AuthExpiredError();
  }
  if (!response.ok) {
    throw new Error(`Google profile request failed (HTTP ${response.status}).`);
  }
  return response.json();
}

export function isOwner(profile) {
  if (!profile || !profile.email) return false;
  if (profile.email_verified === false) return false;
  return profile.email.trim().toLowerCase() === OWNER_EMAIL.trim().toLowerCase();
}
