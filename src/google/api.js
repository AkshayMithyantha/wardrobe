// One place for every call to Google APIs: adds the token, retries transient failures,
// turns Google's error JSON into a readable message, and re-signs-in when the token expires.

import * as auth from '../auth.js';

const MAX_RETRIES = 3;

export class ApiError extends Error {
  constructor(message, status, detail) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

/** Set when a save was cut short by an expired sign-in; Home then says so after the sign-in is renewed. */
export const UNSAVED_KEY = 'wardrobe.unsaved';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const backoffMs = (attempt) => 500 * 2 ** attempt + Math.floor(Math.random() * 250);

function readableError(status, text) {
  let message = '';
  try {
    const body = JSON.parse(text);
    message = (body.error && (body.error.message || body.error.status)) || body.error_description || '';
  } catch {
    message = text ? text.slice(0, 200) : '';
  }
  return `Google returned HTTP ${status}${message ? `: ${message}` : ''}`;
}

function expireAndReauth(method) {
  if (method !== 'GET') sessionStorage.setItem(UNSAVED_KEY, '1');
  auth.clearToken();
  if (auth.canTrySilent()) auth.startSignIn({ silent: true });
  return new auth.AuthExpiredError();
}

/**
 * fetch() for Google APIs.
 * Options: method, headers, body (string/Blob), json (object, sent as JSON), raw (return the Response).
 * Returns parsed JSON for JSON responses, text otherwise, or null for empty responses.
 */
export async function googleFetch(url, { method = 'GET', headers = {}, body, json, raw = false } = {}) {
  const token = auth.currentToken();
  if (!token) throw expireAndReauth(method);

  const requestHeaders = { Authorization: `Bearer ${token.accessToken}`, ...headers };
  let payload = body;
  if (json !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(json);
  }

  for (let attempt = 0; ; attempt += 1) {
    let response;
    try {
      response = await fetch(url, { method, headers: requestHeaders, body: payload });
    } catch (networkError) {
      if (attempt < MAX_RETRIES) {
        await sleep(backoffMs(attempt));
        continue;
      }
      throw new ApiError('Could not reach Google. Check the internet connection and try again.', 0, String(networkError));
    }

    if (response.status === 401) throw expireAndReauth(method);

    // Drive reports "too many requests" as 403 with a rate-limit reason: treat it like 429.
    const rateLimited = response.status === 403 && /rateLimitExceeded/i.test(await response.clone().text());

    if ((rateLimited || response.status === 429 || response.status >= 500) && attempt < MAX_RETRIES) {
      await sleep(backoffMs(attempt));
      continue;
    }

    if (!response.ok) {
      const text = await response.text();
      throw new ApiError(readableError(response.status, text), rateLimited ? 429 : response.status, text);
    }

    if (raw) return response;
    if (response.status === 204) return null;
    const type = response.headers.get('content-type') || '';
    if (type.includes('json')) {
      const text = await response.text();
      return text ? JSON.parse(text) : null;
    }
    return response.text();
  }
}
