// Gemini API (free tier): key check (Milestone 2) and photo tagging (Milestone 4). Reasons arrive in Milestone 7.
// The key is sent in a header, never in the URL, so it does not end up in logs or history.
// Gemini only ever suggests: every answer is checked against the allowed values and the owner confirms by saving.

import { COLOUR_NAMES } from '../engine/colours.js';
import {
  CATEGORIES, SUB_TYPES, OCCASIONS, PATTERNS, PATTERN_SCALES, FABRICS, SEASONS, TONES, SLEEVES,
} from '../vocab.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const TAG_TIMEOUT_MS = 25000;

export class GeminiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'GeminiError';
    this.status = status;
  }
}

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

// ---- Photo tagging ----------------------------------------------------------------------

const ALL_SUB_TYPES = CATEGORIES.flatMap((c) => SUB_TYPES[c]);
export const TAG_FIELDS = [
  'category', 'sub_type', 'primary_colour', 'secondary_colour', 'pattern', 'pattern_scale',
  'fabric', 'formality', 'season', 'tone', 'sleeve',
];

export const TAG_SCHEMA = {
  type: 'object',
  properties: {
    category: { type: 'string', enum: CATEGORIES },
    sub_type: { type: 'string', enum: ALL_SUB_TYPES },
    primary_colour: { type: 'string', enum: COLOUR_NAMES, description: 'Dominant colour of the fabric' },
    secondary_colour: { type: 'string', enum: ['none', ...COLOUR_NAMES], description: 'Second colour of a stripe, check or print; none for solids' },
    pattern: { type: 'string', enum: PATTERNS },
    pattern_scale: { type: 'string', enum: ['none', ...PATTERN_SCALES] },
    fabric: { type: 'string', enum: FABRICS },
    formality: { type: 'array', items: { type: 'string', enum: OCCASIONS }, minItems: 1, maxItems: OCCASIONS.length },
    season: { type: 'string', enum: SEASONS },
    tone: { type: 'string', enum: TONES },
    sleeve: { type: 'string', enum: ['none', ...SLEEVES] },
    uncertain_fields: {
      type: 'array',
      items: { type: 'string', enum: TAG_FIELDS },
      description: 'Fields that could not be judged confidently from the photo',
    },
  },
  required: [...TAG_FIELDS, 'uncertain_fields'],
};

export const TAG_PROMPT = [
  'You tag one menswear clothing item for a personal wardrobe app.',
  'The photo shows a single item laid flat on a bed. Ignore the bed, sheets and background.',
  'The owner is a 33-year-old Indian man; the items are everyday office wear and weekend clothes.',
  'Pick the closest allowed value for every field.',
  '- category / sub_type: Top = t-shirt, polo, shirt, sweater. Bottom = jeans, trousers, chinos ("trousers" means formal dress trousers). Shoes = sneakers, loafers, derbies, oxfords, boots.',
  '- primary_colour: the dominant colour of the fabric. For jeans use light denim, mid denim or dark denim.',
  '- secondary_colour: the second colour of a stripe, check or print; "none" for solid items.',
  '- pattern_scale: "subtle" for fine stripes, small checks and micro-prints; "bold" for wide stripes, large checks and big prints; "none" when solid.',
  '- formality: every occasion the item suits.',
  '  Business Formal: formal shirts in solid colours or subtle patterns, formal trousers, derbies, oxfords.',
  '  Business Casual: shirts, polos, plain tees; chinos, trousers, dark jeans; loafers, clean sneakers.',
  '  Pub Dinner: shirts, well-fitted tees; jeans, chinos; loafers, sneakers, boots.',
  '  Weekend Casual: tees, casual shirts; jeans; sneakers.',
  '  Graphic tees never suit Business Formal or Business Casual.',
  '- season: "warm" for linen or very light fabric, "cool" for sweaters, wool and heavy knits, otherwise "all-season".',
  '- tone: whether the item reads light or dark overall (light items show rain splashes).',
  '- sleeve: for tops only; "none" for bottoms and shoes.',
  '- uncertain_fields: list the fields you could not judge confidently from the photo (fabric often).',
].join('\n');

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function requestBody(parts, schema, legacy) {
  const generationConfig = legacy
    ? { responseMimeType: 'application/json', responseJsonSchema: schema }
    : { responseFormat: { text: { mimeType: 'application/json', schema } } };
  return { contents: [{ role: 'user', parts }], generationConfig };
}

/** Pulls the JSON object out of Gemini's reply text (tolerates code fences or stray words). */
export function parseJsonReply(text) {
  const trimmed = String(text || '').trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new GeminiError('Gemini replied, but not with a readable answer.');
  }
}

/**
 * Keeps only allowed values and makes them consistent with each other.
 * Returns { tags: { field: value }, uncertain: [field] } — fields Gemini got wrong are simply left out.
 */
export function sanitiseTags(raw) {
  const tags = {};
  const pick = (field, allowed, value = raw[field]) => {
    const v = String(value ?? '').trim().toLowerCase();
    const match = allowed.find((a) => a.toLowerCase() === v);
    if (match !== undefined) tags[field] = match;
  };
  if (!raw || typeof raw !== 'object') return { tags, uncertain: [] };

  pick('sub_type', ALL_SUB_TYPES);
  pick('category', CATEGORIES);
  if (tags.sub_type) {
    // The sub-type decides the category when the two disagree (a "jeans" is always a Bottom).
    tags.category = CATEGORIES.find((c) => SUB_TYPES[c].includes(tags.sub_type));
  }
  pick('primary_colour', COLOUR_NAMES);
  pick('secondary_colour', ['none', ...COLOUR_NAMES]);
  pick('pattern', PATTERNS);
  if (tags.pattern === 'solid') {
    tags.pattern_scale = '';
    if (tags.secondary_colour && tags.secondary_colour !== 'none') tags.secondary_colour = 'none';
  } else if (tags.pattern) {
    pick('pattern_scale', PATTERN_SCALES);
  }
  pick('fabric', FABRICS);
  if (Array.isArray(raw.formality)) {
    const chosen = OCCASIONS.filter((o) => raw.formality.some((f) => String(f).trim().toLowerCase() === o.toLowerCase()));
    if (chosen.length) tags.formality = chosen;
  }
  pick('season', SEASONS);
  pick('tone', TONES);
  if (tags.category === 'Top') pick('sleeve', SLEEVES);
  else if (tags.category) tags.sleeve = '';

  const uncertain = Array.isArray(raw.uncertain_fields)
    ? TAG_FIELDS.filter((f) => raw.uncertain_fields.includes(f))
    : [];
  return { tags, uncertain };
}

async function postGenerate(key, model, body, signal) {
  return fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
}

/**
 * One structured-JSON call to Gemini. parts: request parts; schema: JSON schema of the answer.
 * what / hint shape the error messages ("no tags… Fill it in by hand.").
 * Returns the parsed JSON object, or throws GeminiError with a readable message.
 */
export async function generateJson(key, model, { parts, schema, timeoutMs = TAG_TIMEOUT_MS, what = 'answer', hint = 'Try again later.' }) {
  if (!key) throw new GeminiError(`No Gemini key saved. ${hint}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response;
    try {
      response = await postGenerate(key, model, requestBody(parts, schema, false), controller.signal);
      if (response.status === 400) {
        const text = await response.clone().text();
        // Servers that predate generationConfig.responseFormat reject it; retry with the older fields.
        if (/responseFormat|Unknown name|Invalid JSON payload/i.test(text)) {
          response = await postGenerate(key, model, requestBody(parts, schema, true), controller.signal);
        }
      }
    } catch (error) {
      if (error && error.name === 'AbortError') throw new GeminiError(`Gemini took too long to answer. ${hint}`);
      throw new GeminiError(`Could not reach Gemini. Check the connection. ${hint}`);
    }
    if (!response.ok) {
      const text = await response.text();
      const message = response.status === 429
        ? `Gemini is busy (free-tier limit). Wait a minute. ${hint}`
        : `${explain(response.status, text)} ${hint}`;
      throw new GeminiError(message, response.status);
    }
    const data = await response.json();
    if (data.promptFeedback && data.promptFeedback.blockReason) {
      throw new GeminiError(`Gemini declined this request (${data.promptFeedback.blockReason}). ${hint}`);
    }
    const candidate = data.candidates && data.candidates[0];
    const text = candidate && candidate.content && (candidate.content.parts || []).map((p) => p.text || '').join('');
    if (!text) throw new GeminiError(`Gemini returned no ${what}${candidate && candidate.finishReason ? ` (${candidate.finishReason})` : ''}. ${hint}`);
    return parseJsonReply(text);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks Gemini to tag a (small) photo. Returns { tags, uncertain, raw }.
 * Throws GeminiError with a readable message on any failure; the caller falls back to manual tagging.
 */
export async function tagItem(key, model, imageBlob) {
  const hint = 'Fill it in by hand.';
  if (!key) throw new GeminiError('No Gemini key saved. Add one in Settings, or fill the tags in by hand.');
  const base64 = await blobToBase64(imageBlob);
  const raw = await generateJson(key, model, {
    parts: [{ text: TAG_PROMPT }, { inline_data: { mime_type: imageBlob.type || 'image/jpeg', data: base64 } }],
    schema: TAG_SCHEMA,
    what: 'tags',
    hint,
  });
  const { tags, uncertain } = sanitiseTags(raw);
  if (!Object.keys(tags).length) throw new GeminiError(`Gemini replied, but none of its tags were usable. ${hint}`);
  return { tags, uncertain, raw };
}
