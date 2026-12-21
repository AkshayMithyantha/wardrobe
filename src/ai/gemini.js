// Gemini API (free tier). Milestone 2 only checks the key; tagging and reasons arrive in Milestones 4 and 7.
// The key is sent in a header, never in the URL, so it does not end up in logs or history.

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

function explain(status, text) {
  let message = '';
  try {
    const body = JSON.parse(text);
    message = (body.error && body.error.message) || '';
  } catch {
    message = '';
  }
  if (status === 400 && /API_KEY_INVALID|API key not valid/i.test(text)) {
    return 'Google says this API key is not valid. Copy it again from AI Studio.';
  }
  if (status === 401) {
    return 'Google did not accept this key (HTTP 401). A brand-new key can take a few minutes to start working: wait 5 minutes and try again. If it still fails, create a new key in AI Studio.';
  }
  if (status === 403 && /referer|referrer/i.test(text)) {
    return `The key's website restriction blocks this site. Add ${location.origin}/* to the key's allowed websites.`;
  }
  if (status === 403 && /SERVICE_DISABLED|has not been used|is disabled/i.test(text)) {
    return "The Generative Language API is not enabled in the key's Google Cloud project.";
  }
  if (status === 403 && /API_KEY_SERVICE_BLOCKED|blocked/i.test(text)) {
    return "The key's API restriction does not include the Generative Language API.";
  }
  if (status === 429) return 'Gemini free-tier quota is used up for now. Try again later.';
  return `Gemini returned HTTP ${status}${message ? `: ${message}` : ''}`;
}

/**
 * Checks a key by listing the models it can use.
 * Returns { ok, modelFound, suggestions, message }. ok = the key works; modelFound = the configured model is usable.
 */
export async function checkKey(key, model) {
  let response;
  try {
    response = await fetch(`${BASE}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } });
  } catch {
    return { ok: false, modelFound: false, suggestions: [], message: 'Could not reach the Gemini API. Check the connection.' };
  }
  if (!response.ok) {
    const text = await response.text();
    return { ok: false, modelFound: false, suggestions: [], message: explain(response.status, text) };
  }
  const data = await response.json();
  const names = ((data && data.models) || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => String(m.name || '').replace(/^models\//, ''));
  const modelFound = names.includes(model);
  const suggestions = names
    .filter((name) => /flash/.test(name) && !/preview|exp|image|tts|live|audio|transcribe/.test(name))
    .slice(0, 6);
  const message = modelFound
    ? `Key works, and ${model} is available.`
    : `Key works, but "${model}" is not available to it. In the sheet's Settings tab set gemini_model to one of: ${suggestions.join(', ') || '(no Flash models listed)'}.`;
  return { ok: true, modelFound, suggestions, message };
}
