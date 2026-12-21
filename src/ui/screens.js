// Full-page screens shown before the app is ready: loading, setup, sign-in and problems.

import { html, useState } from '../../lib/preact-htm.js';
import * as auth from '../auth.js';
import { Header, ExternalLink } from './layout.js';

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
      <p class="muted small">Copy these exactly when creating the client (README, Milestone 1 step 1).</p>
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

export function ErrorScreen({ message, onRetry }) {
  return html`
    <${Header} />
    <section class="card card-error">
      <h1>Something went wrong</h1>
      <pre>${message}</pre>
      <button class="btn" onClick=${onRetry || (() => location.reload())}>Try again</button>
    </section>
  `;
}

/** A remembered folder or the sheet was trashed or deleted. Never recreated without asking. */
export function StorageMissingScreen({ missing, onRetry, onStartFresh }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const anyTrashed = missing.some((m) => m.trashed);

  const startFresh = async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    await onStartFresh();
  };

  return html`
    <${Header} />
    <section class="card card-error">
      <h1>Can't find your ${missing.map((m) => m.label).join(' and ')}</h1>
      <ul>
        ${missing.map((m) => html`<li>${m.label}: ${m.trashed ? 'in your Drive trash' : 'deleted, or the app lost access'}</li>`)}
      </ul>
      ${anyTrashed && html`
        <p>Restore it from the Drive trash, then tap Try again. Nothing is lost.</p>
        <${ExternalLink} href="https://drive.google.com/drive/trash">Open Drive trash<//>
      `}
      <button class="btn btn-primary" onClick=${onRetry} disabled=${busy}>Try again</button>
    </section>
    <section class="card">
      <h2>Start fresh</h2>
      <p class="muted">Creates a new, empty Wardrobe folder and data sheet. Anything in the missing files will not come back. Your Gemini key is kept.</p>
      <button class="btn" onClick=${startFresh} disabled=${busy}>
        ${busy ? 'Creating…' : confirming ? 'Tap again to confirm' : 'Start fresh'}
      </button>
    </section>
  `;
}

/** A header cell in the sheet was renamed or columns were moved. */
export function SchemaScreen({ problems, sheetUrl, onRetry }) {
  return html`
    <${Header} />
    <section class="card card-error">
      <h1>The data sheet's columns changed</h1>
      <p>The app reads columns by position, so header row 1 must match exactly. Put these back, then tap Try again.</p>
      <table class="table">
        <thead><tr><th>Tab</th><th>Cell</th><th>Now says</th><th>Should say</th></tr></thead>
        <tbody>
          ${problems.flatMap((p) => p.mismatches.map((m) => html`
            <tr><td>${p.tab}</td><td>${m.col}1</td><td>${m.found}</td><td><code>${m.expected}</code></td></tr>
          `))}
        </tbody>
      </table>
      <${ExternalLink} href=${sheetUrl}>Open the sheet<//>
      <button class="btn btn-primary" onClick=${onRetry}>Try again</button>
    </section>
  `;
}
