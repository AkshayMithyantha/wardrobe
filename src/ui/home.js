import { html, useState, useEffect } from '../../lib/preact-htm.js';
import { checkKey } from '../ai/gemini.js';
import { TAB_ORDER, SETTINGS } from '../schema.js';
import { Check, ExternalLink } from './layout.js';

export function HomeScreen({ storage, data, onNavigate }) {
  const { files, config, created } = storage;
  const model = data.settings.gemini_model;
  const [gemini, setGemini] = useState(config.geminiKey ? { checking: true } : null);

  useEffect(() => {
    let alive = true;
    if (!config.geminiKey) {
      setGemini(null);
      return undefined;
    }
    setGemini({ checking: true });
    checkKey(config.geminiKey, model).then((result) => { if (alive) setGemini(result); });
    return () => { alive = false; };
  }, [config.geminiKey, model]);

  let geminiDetail;
  if (!config.geminiKey) {
    geminiDetail = html`Not added yet. <button class="inline-link" onClick=${() => onNavigate('settings')}>Add it in Settings</button>`;
  } else if (gemini && gemini.checking) {
    geminiDetail = 'Checking…';
  } else {
    geminiDetail = gemini ? gemini.message : '';
  }
  const geminiOk = Boolean(gemini && gemini.ok && gemini.modelFound);

  const s = data.settings;
  const checks = [
    {
      ok: true,
      label: 'Wardrobe folder in your Drive',
      detail: html`Wardrobe › photos · <${ExternalLink} href=${files.root.webViewLink}>Open in Drive<//>`,
    },
    {
      ok: true,
      label: `Data sheet with ${TAB_ORDER.length} tabs`,
      detail: html`Items ${data.items.length} · Wear log ${data.wearLog.length} · Feedback ${data.feedback.length} · <${ExternalLink} href=${files.sheet.webViewLink}>Open sheet<//>`,
    },
    {
      ok: data.warnings.length === 0,
      label: 'Settings loaded',
      detail: data.warnings.length
        ? data.warnings.join(' ')
        : `${Object.keys(s).length} values · ${s.city} · sweater below ${s.sweater_below_c}°C · rainy at ${s.rain_prob_pct}%`,
    },
    {
      ok: Boolean(storage.configFileId),
      label: 'Hidden app settings file saved',
      detail: 'Any device you sign in on finds the same folder and sheet',
    },
    { ok: geminiOk, label: 'Gemini key works', detail: geminiDetail },
  ];
  const passed = checks.filter((check) => check.ok).length;

  const notes = [];
  if (created) {
    notes.push(`Created your Wardrobe folder and data sheet (${TAB_ORDER.length} tabs, ${SETTINGS.length} settings) in Google Drive.`);
  } else {
    if (data.repaired.tabsAdded.length) notes.push(`Added missing tabs: ${data.repaired.tabsAdded.join(', ')}.`);
    if (data.repaired.settingsAdded.length) notes.push(`Added new settings with defaults: ${data.repaired.settingsAdded.join(', ')}.`);
  }

  return html`
    ${notes.length > 0 && html`<section class="card card-note">${notes.map((note) => html`<p>${note}</p>`)}</section>`}
    <section class="card">
      <h1>Milestone 2 checks: ${passed} of ${checks.length}</h1>
      <ul class="checks">${checks.map((check) => html`<${Check} ...${check} />`)}</ul>
    </section>
    <p class="muted small">Last check is manual: open the app in the office laptop's browser and confirm it reaches this screen. Adding clothes arrives in Milestone 3.</p>
  `;
}
