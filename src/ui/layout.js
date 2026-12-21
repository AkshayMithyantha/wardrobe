import { html } from '../../lib/preact-htm.js';
import { APP_VERSION } from '../version.js';

/** App header. Pass page + onNavigate to show the Home / Settings switch. */
export function Header({ page, onNavigate }) {
  return html`
    <header class="app-header">
      <span class="app-title">Wardrobe</span>
      ${onNavigate
        ? html`
          <nav class="nav" aria-label="Pages">
            <button class=${`nav-btn ${page === 'home' ? 'active' : ''}`} aria-current=${page === 'home' ? 'page' : undefined} onClick=${() => onNavigate('home')}>Home</button>
            <button class=${`nav-btn ${page === 'settings' ? 'active' : ''}`} aria-current=${page === 'settings' ? 'page' : undefined} onClick=${() => onNavigate('settings')}>Settings</button>
          </nav>`
        : html`<span class="muted small">${APP_VERSION}</span>`}
    </header>
  `;
}

/** One line of a checklist. detail may be text or markup. */
export function Check({ ok, label, detail }) {
  return html`
    <li>
      <span class=${`check-mark ${ok ? 'ok' : 'todo'}`} aria-hidden="true">${ok ? '✓' : '•'}</span>
      <span>${label}<span class="visually-hidden">${ok ? ' (passed)' : ' (not yet)'}</span></span>
      <span class="check-detail">${detail}</span>
    </li>
  `;
}

export function ExternalLink({ href, children }) {
  if (!href) return null;
  return html`<a class="link" href=${href} target="_blank" rel="noopener noreferrer">${children}</a>`;
}
