// In-memory Google (Drive, Sheets, sign-in), Gemini and Open-Meteo, with fault injection.
// Used by the Node tests (as fetch) and by the browser tests (as Playwright routes).
import { HEADERS, TABS, TAB_ORDER, SETTINGS } from '../src/schema.js';
import { wardrobe } from './fixture.js';

const json = (body, status = 200) => ({ status, headers: { 'content-type': 'application/json; charset=UTF-8' }, body: JSON.stringify(body) });
const fail = (status, message, reason) => json({ error: { code: status, message, errors: reason ? [{ reason }] : [] } }, status);
const colIndex = (s) => [...s].reduce((v, c) => v * 26 + c.charCodeAt(0) - 64, 0) - 1;

export class FakeGoogle {
  constructor({ empty = false, items, email } = {}) {
    this.files = new Map(); this.tabs = new Map(); this.seq = 0; this.calls = []; this.faults = [];
    this.email = email; this.scope = 'openid email https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.appdata';
    this.silentError = null; this.signIns = 0; this.weather = { temp: 24, rain: 10 }; this.gemini = { mode: 'ok', tags: null, requests: [] };
    if (!empty) this.seed(items || wardrobe());
  }

  seed(items) {
    const add = (id, meta) => this.files.set(id, { id, trashed: false, webViewLink: `https://drive.google.com/${id}`, ...meta });
    add('root', { name: 'Wardrobe', appProperties: { wardrobeRole: 'root' } });
    add('photos', { name: 'photos', parents: ['root'], appProperties: { wardrobeRole: 'photos' } });
    add('sheet', { name: 'Wardrobe data', parents: ['root'], appProperties: { wardrobeRole: 'sheet' } });
    add('config', { name: 'config.json', space: 'appDataFolder', content: JSON.stringify({ rootFolderId: 'root', photosFolderId: 'photos', sheetId: 'sheet', geminiKey: 'test-key-0000' }) });
    TAB_ORDER.forEach((t) => this.tabs.set(t, [HEADERS[t].slice()]));
    this.tabs.get(TABS.items).push(...items.map((it) => HEADERS[TABS.items].map((h) => it[h] ?? '')));
    this.tabs.get(TABS.settings).push(...SETTINGS.map((s) => [s.key, s.value, s.about]));
    items.forEach((it) => { if (it.photo_id) add(it.photo_id, { name: it.id, parents: ['photos'], createdTime: '2026-10-01T00:00:00Z', swatch: it.primary_colour }); });
  }

  rows(tab) { const [h, ...r] = this.tabs.get(tab); return r.map((row) => Object.fromEntries(h.map((k, i) => [k, row[i] ?? '']))); }
  setting(key, value) { const r = this.tabs.get(TABS.settings).find((x) => x[0] === key); r[1] = value; }
  push(tab, obj) { this.tabs.get(tab).push(HEADERS[tab].map((h) => obj[h] ?? '')); }
  /** match: (call) => boolean; effect: 'abort' | 'lose-reply' | response object; times: how often. */
  fault(match, effect, times = 1) { this.faults.push({ match, effect, times }); }

  parse(range) {
    const m = /^'((?:[^']|'')+)'(?:!([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?)?$/.exec(range);
    if (!m) throw new Error(`range ${range}`);
    const c0 = m[2] ? colIndex(m[2]) : 0; const r0 = m[3] ? +m[3] - 1 : 0;
    return { tab: m[1].replace(/''/g, "'"), c0, r0, c1: m[4] ? colIndex(m[4]) : (m[2] ? c0 : 999), r1: m[4] ? (m[5] ? +m[5] - 1 : 1e9) : (m[2] ? r0 : 1e9) };
  }

  read(range) {
    const p = this.parse(range); const rows = this.tabs.get(p.tab) || [];
    const out = rows.slice(p.r0, p.r1 + 1).map((r) => { const x = r.slice(p.c0, p.c1 + 1); while (x.length && (x[x.length - 1] === '' || x[x.length - 1] == null)) x.pop(); return x; });
    while (out.length && !out[out.length - 1].length) out.pop();
    return out;
  }

  /** Returns { status, headers, body } or the string 'abort'. */
  handle(method, href, headers = {}, body = null) {
    const url = new URL(href); const text = body == null ? '' : Buffer.from(body).toString('latin1');
    const call = { method, url, text }; this.calls.push(call);
    const f = this.faults.find((x) => x.times > 0 && x.match(call));
    if (f) { f.times -= 1; if (f.effect === 'abort') return 'abort'; if (f.effect === 'lose-reply') { this.route(method, url, text, body, headers); return 'abort'; } return f.effect; }
    return this.route(method, url, text, body, headers);
  }

  route(method, url, text, body) {
    const h = url.hostname; const p = decodeURIComponent(url.pathname);
    if (h === 'accounts.google.com') return this.signIn(url);
    if (h === 'api.open-meteo.com') {
      if (this.weather === 'down') return 'abort';
      const time = Array.from({ length: 24 }, (_, i) => `${this.day}T${String(i).padStart(2, '0')}:00`);
      return json({ hourly: { time, temperature_2m: time.map(() => this.weather.temp), precipitation_probability: time.map(() => this.weather.rain) } });
    }
    if (h === 'generativelanguage.googleapis.com') return this.geminiReply(p, text);
    if (p === '/oauth2/v3/userinfo') return json({ email: this.email, email_verified: true });
    if (h === 'sheets.googleapis.com') return this.sheets(method, p, url, text);
    return this.drive(method, p, url, text, body);
  }

  signIn(url) {
    const q = url.searchParams; const out = new URLSearchParams({ state: q.get('state') }); this.signIns += 1;
    if (q.get('prompt') === 'none' && this.silentError) out.set('error', this.silentError);
    else { out.set('access_token', `tok-${this.signIns}`); out.set('expires_in', '3599'); out.set('scope', this.scope); }
    return { status: 200, headers: { 'content-type': 'text/html' }, body: `<script>location.replace(${JSON.stringify(`${q.get('redirect_uri')}#${out}`)})</script>` };
  }

  geminiReply(p, text) {
    if (this.gemini.mode === 'down') return fail(503, 'overloaded');
    if (this.gemini.mode === 'quota') return fail(429, 'quota');
    if (p.endsWith('/models')) return json({ models: [{ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }] });
    const req = JSON.parse(text); this.gemini.requests.push(req);
    const isPhoto = req.contents[0].parts.some((x) => x.inline_data);
    const n = (text.match(/Outfit \d+:/g) || []).length;
    const answer = isPhoto ? this.gemini.tags : { reasons: Array.from({ length: n }, (_, i) => `Gemini line ${i + 1} keeps things classic`) };
    return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] });
  }

  sheets(method, p, url, text) {
    if (p.endsWith('/values:batchGet')) return json({ valueRanges: url.searchParams.getAll('ranges').map((range) => ({ range, values: this.read(range) })) });
    if (p.endsWith('/values:batchUpdate')) {
      JSON.parse(text).data.forEach(({ range, values }) => { const q = this.parse(range); const rows = this.tabs.get(q.tab);
        values.forEach((row, i) => { while (rows.length <= q.r0 + i) rows.push([]); const r = rows[q.r0 + i]; row.forEach((v, j) => { while (r.length < q.c0 + j) r.push(''); r[q.c0 + j] = v; }); }); });
      return json({});
    }
    if (p.endsWith(':batchUpdate')) {
      const replies = JSON.parse(text).requests.map((r) => {
        if (r.addSheet) { this.tabs.set(r.addSheet.properties.title, []); return { addSheet: { properties: { sheetId: 100 + this.tabs.size, title: r.addSheet.properties.title } } }; }
        if (r.updateSheetProperties) { this.tabs.delete('Sheet1'); this.tabs.set(r.updateSheetProperties.properties.title, []); }
        return {};
      });
      return json({ replies });
    }
    const m = /\/values\/(.+?)(:append)?$/.exec(p);
    if (m && m[2]) { const { tab } = this.parse(m[1]); const rows = this.tabs.get(tab); const at = rows.length + 1; rows.push(...JSON.parse(text).values); return json({ updates: { updatedRange: `'${tab}'!A${at}:Z${rows.length}` } }); }
    if (m) return json({ values: this.read(m[1]) });
    return json({ sheets: [...this.tabs.keys()].map((title, i) => ({ properties: { sheetId: i, title, index: i } })) });
  }

  drive(method, p, url, text, body) {
    const meta = ({ content, swatch, ...f }) => f; const id = (/\/files\/([^/]+)/.exec(p) || [])[1];
    if (method === 'GET' && !id) {
      const q = url.searchParams.get('q'); let list = [...this.files.values()].filter((f) => !f.trashed);
      const role = /value='(\w+)'/.exec(q); const parent = /^'([^']+)' in parents/.exec(q);
      if (role) list = list.filter((f) => f.appProperties && f.appProperties.wardrobeRole === role[1]);
      else if (parent) list = list.filter((f) => (f.parents || []).includes(parent[1])); else list = list.filter((f) => f.space === 'appDataFolder');
      return json({ files: list.map(meta) });
    }
    if (method === 'GET') {
      const f = this.files.get(id); if (!f) return fail(404, 'File not found');
      if (url.searchParams.get('alt') !== 'media') return json(meta(f));
      if (f.bytes) return { status: 200, headers: { 'content-type': f.mimeType }, body: f.bytes };
      if (f.content !== undefined) return { status: 200, headers: { 'content-type': 'application/json' }, body: f.content };
      const c = String(f.swatch || 'grey').replace('light blue', 'lightblue').replace(/ denim/, '').replace(/^(mid|dark)$/, 'steelblue').replace('charcoal', 'dimgray').replace('mustard', 'goldenrod').replace('rust', 'sienna').replace('cream', 'ivory').replace(' ', '');
      return { status: 200, headers: { 'content-type': 'image/svg+xml' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#cfc8bb"/><rect x="40" y="50" width="220" height="300" rx="24" fill="${c}"/></svg>` };
    }
    if (method === 'PATCH') { const f = this.files.get(id); if (p.startsWith('/upload')) f.content = text; else Object.assign(f, JSON.parse(text)); return json({ id }); }
    this.seq += 1; const nid = `new-${this.seq}`;
    let m; let extra = {};
    if (p.startsWith('/upload')) {
      const start = text.indexOf('\r\n\r\n') + 4; m = JSON.parse(text.slice(start, text.indexOf('\r\n--', start)));
      const second = text.indexOf('\r\n\r\n', text.indexOf('\r\n--', start)) + 4; const end = text.lastIndexOf('\r\n--');
      extra = m.name === 'config.json' ? { space: 'appDataFolder', content: text.slice(second, end) } : { bytes: Buffer.from(body).subarray(second, end) };
    } else m = JSON.parse(text);
    if (m.mimeType === 'application/vnd.google-apps.spreadsheet') this.tabs.set('Sheet1', []);
    this.files.set(nid, { id: nid, trashed: false, webViewLink: `https://drive.google.com/${nid}`, createdTime: new Date().toISOString(), ...m, ...extra });
    return json(meta(this.files.get(nid)));
  }
}
