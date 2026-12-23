"""Runs backend/google-apps-script.gs against a pretend Google Sheet and mailbox.   py -X utf8 dev/test-backend.py"""
import os, sys
from playwright.sync_api import sync_playwright
GS = open(os.path.join(os.path.dirname(__file__), "..", "backend", "google-apps-script.gs"), encoding="utf-8").read()
MOCK = r"""
const te = new TextEncoder(), sheets = {}, props = { NOTIFY_EMAIL: 'owner@example.com', ADMIN_KEY: 'k'.repeat(24) }, cache = {}; window.mails = []; window.quota = 100; window.shift = 0; window.slept = 0;
const RealNow = Date.now.bind(Date); Date.now = () => RealNow() + window.shift;
function sh(n) { const R = []; return { R, getLastRow: () => R.length, setFrozenRows() {}, hideSheet() {}, appendRow: (r) => R.push(r.map((x) => typeof x === 'string' && x[0] === "'" ? x.slice(1) : x)), deleteRow: (i) => R.splice(i - 1, 1),
  getRange: (r, c, h = 1, w = 1) => { const o = { getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (R[r - 1 + i] || [])[c - 1 + j] ?? '')), getValue: () => R[r - 1][c - 1],
    setValues: (v) => { v.forEach((row, i) => { R[r - 1 + i] = R[r - 1 + i] || []; row.forEach((x, j) => (R[r - 1 + i][c - 1 + j] = typeof x === 'string' && x[0] === "'" ? x.slice(1) : x)); }); return o; }, setValue: (x) => { R[r - 1][c - 1] = x; return o; },
    setFontWeight: () => o, setBackground: () => o, setFontColor: () => o, createTextFinder: (q) => ({ matchEntireCell: () => ({ findNext: () => { for (let i = 0; i < h; i++) if (String((R[r - 1 + i] || [])[c - 1]).toLowerCase() === q.toLowerCase()) return { getRow: () => r + i }; return null; } }) }) }; return o; } }; }
const SpreadsheetApp = { getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = sh(n)) }) };
const PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) };
const CacheService = { getScriptCache: () => ({ get: (k) => cache[k] && cache[k][1] > Date.now() ? cache[k][0] : null, put: (k, v, s) => { if (typeof v !== 'string' || !(s >= 1 && s <= 21600)) throw new Error('bad cache put ' + s); cache[k] = [v, Date.now() + s * 1000]; }, remove: (k) => delete cache[k] }) };
const LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, Session = { getScriptTimeZone: () => 'x', getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) };
const ContentService = { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ setMimeType: () => t }) };
const MailApp = { getRemainingDailyQuota: () => window.quota, sendEmail: (a, b, c) => { window.mails.push(typeof a === 'object' ? a : { to: a, subject: b, body: c }); } };
function sha(s) { // small SHA-256
  const K = [], H = []; let n = 2; const f = (x) => ((x - Math.floor(x)) * 4294967296) | 0; while (K.length < 64) { let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) p = false; if (p) { if (H.length < 8) H.push(f(Math.sqrt(n))); K.push(f(Math.cbrt(n))); } n++; }
  const m = te.encode(s), l = m.length, N = ((l + 8) >> 6) + 1, W = new DataView(new ArrayBuffer(N * 64)); m.forEach((b, i) => W.setUint8(i, b)); W.setUint8(l, 128); W.setUint32(N * 64 - 4, l * 8);
  const r = (x, k) => (x >>> k) | (x << (32 - k));
  for (let b = 0; b < N; b++) { const w = []; for (let i = 0; i < 64; i++) w[i] = i < 16 ? W.getInt32(b * 64 + i * 4) : (w[i - 16] + (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10))) | 0;
    let [a, B, c, d, e, g, h, z] = H; for (let i = 0; i < 64; i++) { const t1 = (z + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & g) ^ (~e & h)) + K[i] + w[i]) | 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & B) ^ (a & c) ^ (B & c))) | 0; z = h; h = g; g = e; e = (d + t1) | 0; d = c; c = B; B = a; a = (t1 + t2) | 0; }
    [a, B, c, d, e, g, h, z].forEach((x, i) => (H[i] = (H[i] + x) | 0)); }
  return H.flatMap((x) => [24, 16, 8, 0].map((k) => { const v = (x >>> k) & 255; return v > 127 ? v - 256 : v; })); }
const Utilities = { DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, computeDigest: (a, s) => sha(s), getUuid: () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => 'abcdef0123456789'[crypto.getRandomValues(new Uint8Array(1))[0] % 16]), formatDate: () => '2026-12-23 21:00:00', sleep: (n) => { window.slept += n; } };
window.sheets = sheets;
"""
TEST = r"""
window.go = (p) => JSON.parse(doPost({ postData: { contents: JSON.stringify(p) } }));
window.out = []; const ok = (n, c, x) => out.push([n, !!c, x === undefined ? '' : JSON.stringify(x).slice(0, 160)]);
const H = 'a'.repeat(64), H2 = 'b'.repeat(64); let r;
ok('sha256 is right', sha256_('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
r = go({ action: 'suggest', kind: 'New tool', message: '=SUM(A1) Hindi fee receipt <b>please</b>', vid: 'v1', device: 'Mobile' });
ok('suggestion without name or email is taken', r.ok, r); ok('it is mailed to the owner', mails.length === 1 && mails[0].to === 'owner@example.com' && mails[0].subject === 'MiThinkBot suggestion: New tool' && mails[0].body.startsWith('=SUM(A1) Hindi fee receipt') && !mails[0].replyTo, mails[0]);
ok('it is saved in the sheet, not as a formula', sheets.Suggestions.R.length === 2 && sheets.Suggestions.R[1][1] === 'New tool');
r = go({ action: 'suggest', kind: 'Improve a tool', tool: 'Merge PDF', message: 'Make it faster', name: 'Asha', email: 'asha@example.com', vid: 'v2' });
ok('reply goes to the visitor, tool is named', mails[1].replyTo === 'asha@example.com' && /Merge PDF/.test(mails[1].subject), mails[1]);
ok('bad email refused', !go({ action: 'suggest', message: 'hello there', email: 'x', vid: 'v2' }).ok); ok('empty refused', !go({ action: 'suggest', message: ' ', vid: 'v2' }).ok);
r = go({ action: 'suggest', message: 'buy pills', website: 'spam', vid: 'v9' }); ok('robot trap: nothing saved or mailed', r.ok && mails.length === 2 && sheets.Suggestions.R.length === 3);
for (let i = 0; i < 4; i++) go({ action: 'suggest', message: 'again ' + i, vid: 'v1' });
ok('sixth suggestion in an hour is held back', !go({ action: 'suggest', message: 'again x', vid: 'v1' }).ok); ok('others can still send', go({ action: 'suggest', message: 'hello again', vid: 'v3' }).ok);
shift += 3601e3; ok('allowed again after an hour', go({ action: 'suggest', message: 'later', vid: 'v1' }).ok);
let n = mails.length; quota = 30; ok('mail quota is kept for resets, idea still saved', go({ action: 'suggest', message: 'quota test', vid: 'v4' }).ok && mails.length === n); quota = 100;
r = go({ action: 'contact', name: 'Asha', email: 'asha@example.com', subject: 'General question', message: 'Hello, a question', vid: 'v5' }); ok('contact form still works', r.ok && mails.at(-1).replyTo === 'asha@example.com' && mails.at(-1).subject === 'MiThinkBot contact: General question');
r = go({ action: 'signup', name: 'Asha', email: 'asha@example.com', passHash: H, vid: 'v5' }); const old = r.token; ok('sign up', r.ok && old); ok('session works', go({ action: 'me', token: old }).ok);
ok('login', go({ action: 'login', email: 'asha@example.com', passHash: H }).ok); ok('wrong password refused', !go({ action: 'login', email: 'asha@example.com', passHash: H2 }).ok);
n = mails.length; const a = go({ action: 'reset_request', email: 'nobody@example.com' }), a2 = go({ action: 'reset_request', email: 'nobody@example.com' }); r = go({ action: 'reset_request', email: 'asha@example.com' }); const b2 = go({ action: 'reset_request', email: 'asha@example.com' });
ok('unknown and known emails get the same answers', JSON.stringify([a, a2]) === JSON.stringify([r, b2]) && mails.length === n + 1, [a2, b2]);
const code = /code is (\d{6})/.exec(mails.at(-1).options?.body || mails.at(-1).body)?.[1] || /\d{6}/.exec(mails.at(-1).subject)[0]; ok('six digit code', /^\d{6}$/.test(code));
ok('wrong code refused', !go({ action: 'reset_confirm', email: 'asha@example.com', code: code === '111111' ? '222222' : '111111', passHash: H2 }).ok); r = go({ action: 'reset_confirm', email: 'asha@example.com', code, passHash: H2 });
ok('right code works', r.ok, r); ok('old login is ended by a reset', !go({ action: 'me', token: old }).ok); ok('new login works', go({ action: 'me', token: r.token }).ok); ok('new password works, old one not', go({ action: 'login', email: 'asha@example.com', passHash: H2 }).ok && !go({ action: 'login', email: 'asha@example.com', passHash: H }).ok);
r = go({ action: 'event', tool: 'merge-pdf', files: 2, ok: true, vid: 'v6' }); ok('document counter still counts', r.ok && r.docs === 2, r);
for (let i = 0; i < 405; i++) r = go({ action: 'event', tool: 'merge-pdf', files: 1, ok: true, vid: 'flood' }); ok('one visitor cannot flood the counter', r.docs === 402, r);
ok('wrong admin key refused', !go({ action: 'admin_export', adminKey: 'x' }).ok); r = go({ action: 'admin_export', adminKey: 'k'.repeat(24) }); ok('admin export has the suggestions', r.ok && r.sheets.Suggestions.length > 5);
const c1 = new Set(Array.from({ length: 500 }, code_)); ok('codes look random', c1.size > 490);
"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); g = b.new_page(); errs = []; g.on("pageerror", lambda e: errs.append(str(e)))
    g.goto("about:blank"); g.add_script_tag(content=MOCK + GS + TEST); out = g.evaluate("window.out || []"); b.close()
bad = [o for o in out if not o[1]]
for n, k, x in out: print("PASS" if k else "FAIL", n, "" if k else x)
print("script errors:", errs); print(f"{len(out) - len(bad)}/{len(out)} passed"); sys.exit(bool(bad or errs or len(out) < 25))
