import { html, useState, useEffect } from '../../lib/preact-htm.js';
import { APP_VERSION } from '../config.js';
import * as auth from '../auth.js';
import { isStandalone, serviceWorkerReady } from '../sw-register.js';

function Header() {
  return html`
    <header class="app-header">
      <span class="app-title">Wardrobe</span>
      <span class="muted small">${APP_VERSION}</span>
    </header>
  `;
}

export function LoadingScreen({ message }) {
  return html`
    <div class="center">
      <div class="spinner" aria-hidden="true"></div>
      <p class="muted">${message || 'Loading…'}</p>
    </div>
  `;
}

export function ConfigScreen({ problems }) {
  const redirect = auth.redirectUri();
  const origin = new URL(redirect).origin;
  return html`
    <${Header} />
    <section class="card card-error">
      <h1>Finish setup in src/config.js</h1>
      <ul>${problems.map((problem) => html`<li>${problem}</li>`)}</ul>
    </section>
    <section class="card">
      <h2>Values for the Google Cloud OAuth client</h2>
      <p class="muted small">Copy these exactly when creating the client (README, step 1).</p>
      <dl class="kv">
        <dt>JavaScript origin</dt><dd><code>${origin}</code></dd>
        <dt>Redirect URI</dt><dd><code>${redirect}</code></dd>
      </dl>
    </section>
  `;
}

const REASONS = {
  interaction_required: 'Google needs you to confirm once.',
  login_required: 'You are signed out of Google on this device.',
  consent_required: 'Google needs your permission the first time.',
  account_selection_required: 'Google needs you to pick an account.',
  access_denied: 'Sign-in was cancelled, or Google refused access.',
  state_mismatch: 'That sign-in reply did not match this session. Please try again.',
  expired: 'Your sign-in expired.',
};

export function SignInScreen({ reason }) {
  const text = reason ? (REASONS[reason] || `Google returned: ${reason}`) : null;
  return html`
    <${Header} />
    <section class="card">
      <h1>Sign in</h1>
      <p class="muted">This is a private app. Only the owner's Google account can open it.</p>
      ${text && html`<p>${text}</p>`}
      <button class="btn btn-primary" onClick=${() => auth.startSignIn()}>Sign in with Google</button>
    </section>
  `;
}

export function ScopeScreen() {
  return html`
    <${Header} />
    <section class="card">
      <h1>Drive access needed</h1>
      <p>The app stores your photos and wardrobe sheet in your own Google Drive. It can only see the files it creates, never the rest of your Drive.</p>
      <p class="muted">On the next screen, leave both Drive boxes ticked.</p>
      <button class="btn btn-primary" onClick=${() => auth.startSignIn({ forceConsent: true })}>Grant Drive access</button>
    </section>
  `;
}

export function NoAccessScreen({ email }) {
  return html`
    <${Header} />
    <section class="card">
      <h1>No access</h1>
      <p>This is a private app. <strong>${email}</strong> does not have access.</p>
      <button class="btn" onClick=${() => auth.startSignIn({ chooseAccount: true })}>Use a different account</button>
    </section>
  `;
}

export function ErrorScreen({ message }) {
  return html`
    <${Header} />
    <section class="card card-error">
      <h1>Something went wrong</h1>
      <pre>${message}</pre>
      <button class="btn" onClick=${() => location.reload()}>Try again</button>
    </section>
  `;
}

function Check({ ok, label, detail }) {
  return html`
    <li>
      <span class=${`check-mark ${ok ? 'ok' : 'todo'}`} aria-hidden="true">${ok ? '✓' : '•'}</span>
      <span>${label}<span class="visually-hidden">${ok ? ' (passed)' : ' (not yet)'}</span></span>
      <span class="check-detail">${detail}</span>
    </li>
  `;
}

export function HomeScreen({ profile, token }) {
  const [swActive, setSwActive] = useState(false);
  const [minutes, setMinutes] = useState(auth.minutesLeft(token));
  const standalone = isStandalone();
  const silentOk = auth.silentWorked();

  useEffect(() => {
    let alive = true;
    serviceWorkerReady().then((ready) => { if (alive) setSwActive(ready); });
    const timer = setInterval(() => setMinutes(auth.minutesLeft(token)), 30000);
    return () => { alive = false; clearInterval(timer); };
  }, [token]);

  const checks = [
    { ok: true, label: 'Signed in as the owner', detail: profile.email },
    { ok: true, label: 'Drive access granted', detail: 'Files this app creates, plus its hidden settings file' },
    {
      ok: standalone,
      label: 'Running as the installed app',
      detail: standalone ? 'Opened from the home-screen icon' : "In Chrome: menu ⋮ → Add to Home screen → Install, then open it from the icon",
    },
    {
      ok: swActive,
      label: 'Service worker active',
      detail: swActive ? 'App files are cached on this device' : 'Reload once if this stays unticked',
    },
    {
      ok: silentOk,
      label: 'Signs in without a tap',
      detail: silentOk ? 'Came back from Google signed in, no tap needed' : 'Tap "Test silent sign-in" below',
    },
  ];
  const passed = checks.filter((check) => check.ok).length;

  return html`
    <${Header} />
    <section class="card">
      <h1>Milestone 1 checks: ${passed} of ${checks.length}</h1>
      <ul class="checks">${checks.map((check) => html`<${Check} ...${check} />`)}</ul>
    </section>
    <section class="card">
      <h2>Session</h2>
      <dl class="kv">
        <dt>Signed in</dt><dd>${profile.email}</dd>
        <dt>Token</dt><dd>${minutes} min left</dd>
        <dt>Mode</dt><dd>${standalone ? 'Installed app' : 'Browser tab'}</dd>
      </dl>
      <button class="btn" onClick=${() => auth.testSilentSignIn()}>Test silent sign-in</button>
      <button class="btn btn-quiet" onClick=${() => { auth.signOut(); location.reload(); }}>Sign out on this device</button>
    </section>
    <p class="muted small">Outfits arrive in Milestone 5. Next up: creating your Wardrobe folder and Sheet (Milestone 2).</p>
  `;
}
