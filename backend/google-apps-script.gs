/**
 * MiThinkBot backend for Google Sheets (Apps Script web app)
 * -------------------------------------------------------
 * Same JSON protocol as server.py. Every signup, login, tool use, contact
 * message and newsletter entry is written to this spreadsheet
 * (File → Download → Microsoft Excel gives you the .xlsx).
 *
 * Setup: see backend/SETUP.md (5 minutes, free).
 *
 * Sheets created automatically:
 *   Users, Logins, ToolUsage, Contact, Newsletter, Suggestions   (visible)
 *   _Auth, _Sessions, _Resets                                 (hidden; password hashes + tokens)
 */

var SESSION_DAYS = 30;

var HEADERS = {
  Users:      ['User ID', 'Name', 'Email', 'Role', 'Organisation', 'Phone', 'Signed up', 'Last login', 'Logins', 'Marketing consent'],
  Logins:     ['Time', 'Email', 'Event', 'Device', 'Visitor ID'],
  ToolUsage:  ['Time', 'Email', 'Visitor ID', 'Tool', 'Files', 'Input KB', 'Output KB', 'Seconds', 'Device', 'Result'],
  Contact:    ['Time', 'Name', 'Email', 'Subject', 'Message', 'Account email'],
  Newsletter: ['Time', 'Email', 'Page'],
  Suggestions: ['Time', 'About', 'Suggestion', 'Tool', 'Name', 'Email', 'Device', 'Account email'],
  _Auth:      ['Email', 'Salt', 'Hash'],
  _Sessions:  ['Token', 'Email', 'Expires'],
  _Resets:    ['Email', 'Code', 'Expires']
};

function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'stats') return json_({ ok: true, docs: docs_() });
  return json_({ ok: true, backend: 'google-sheets', message: 'MiThinkBot backend is running.' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    return json_(handle_(p));
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

/* ------------------------------------------------------------------ helpers */
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function fail_(msg) { throw new Error(msg); }
function now_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss'); }
function clean_(s, n) {
  var v = String(s == null ? '' : s).trim().slice(0, n || 300);
  return /^[=+\-@]/.test(v) ? "'" + v : v; // stop spreadsheet formula injection
}
function fmt_(v) { return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss') : String(v); }
function sha256_(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return b.map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('');
}
function token_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }
/** True when `key` was already used `max` times in the last `secs` seconds (stops spam and guessing). */
function limited_(key, max, secs) {
  var c = CacheService.getScriptCache(), k = 'lim:' + sha256_(key).slice(0, 40), v = JSON.parse(c.get(k) || 'null'), t = Date.now();
  if (!v || v.end < t) v = { n: 0, end: t + secs * 1000 };
  if (v.n >= max) return true;
  v.n++; c.put(k, JSON.stringify(v), Math.max(1, Math.ceil((v.end - t) / 1000)));
  return false;
}
/** Six random digits from a secure source (Math.random can be guessed). */
function code_() { return ('00000' + (parseInt(sha256_(token_() + token_()).slice(0, 12), 16) % 1000000)).slice(-6); }
/** Mail to the owner. Keeps the last 30 mails of the day for password resets. */
function tellOwner_(subject, body, replyTo) {
  var to = PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL');
  if (!to) return;
  try {
    if (MailApp.getRemainingDailyQuota() <= 30) return;
    var m = { to: to, subject: subject, body: body, name: 'MiThinkBot website' };
    if (replyTo && validEmail_(replyTo)) m.replyTo = replyTo;
    MailApp.sendEmail(m);
  } catch (x) {}
}
function endSessions_(email) {
  var sh = sheet_('_Sessions'), last = sh.getLastRow();
  if (last < 2) return;
  var v = sh.getRange(2, 2, last - 1, 1).getValues();
  for (var i = v.length - 1; i >= 0; i--) if (v[i][0] === email) sh.deleteRow(i + 2);
}
function validEmail_(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); }

function sheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]).setFontWeight('bold').setBackground('#541388').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    if (name.charAt(0) === '_') sh.hideSheet();
  }
  return sh;
}
function append_(name, row) { sheet_(name).appendRow(row); }
function findRow_(name, col, value) {
  var sh = sheet_(name);
  if (sh.getLastRow() < 2) return 0;
  var hit = sh.getRange(2, col, sh.getLastRow() - 1, 1).createTextFinder(String(value)).matchEntireCell(true).findNext();
  return hit ? hit.getRow() : 0;
}
function userByEmail_(email) {
  var r = findRow_('Users', 3, email);
  if (!r) return null;
  var v = sheet_('Users').getRange(r, 1, 1, HEADERS.Users.length).getValues()[0];
  return { row: r, id: v[0], name: v[1], email: v[2], role: v[3], org: v[4], phone: v[5], created: fmt_(v[6]), lastLogin: fmt_(v[7]), logins: v[8] };
}
function pub_(u) { return { id: u.id, name: u.name, email: u.email, role: u.role, org: u.org, phone: u.phone, created: u.created, lastLogin: u.lastLogin, logins: u.logins }; }
function newSession_(email) {
  var t = token_();
  append_('_Sessions', [t, email, Date.now() + SESSION_DAYS * 864e5]);
  return t;
}
function sessionUser_(token) {
  if (!token) return null;
  var r = findRow_('_Sessions', 1, token);
  if (!r) return null;
  var v = sheet_('_Sessions').getRange(r, 1, 1, 3).getValues()[0];
  if (Number(v[2]) < Date.now()) { sheet_('_Sessions').deleteRow(r); return null; }
  return userByEmail_(v[1]);
}
function setPassword_(email, clientHash) {
  var salt = Utilities.getUuid().slice(0, 16);
  var hash = sha256_(salt + ':' + clientHash);
  var r = findRow_('_Auth', 1, email);
  if (r) sheet_('_Auth').getRange(r, 2, 1, 2).setValues([[salt, hash]]);
  else append_('_Auth', [email, salt, hash]);
}
function checkPassword_(email, clientHash) {
  var r = findRow_('_Auth', 1, email);
  if (!r) return false;
  var v = sheet_('_Auth').getRange(r, 1, 1, 3).getValues()[0];
  return sha256_(v[1] + ':' + clientHash) === v[2];
}

/** Documents done on the site so far (successful runs only). Counted from the sheet once, then kept in a property. */
function docs_(add) {
  var props = PropertiesService.getScriptProperties(), n = props.getProperty('DOCS_DONE');
  if (n === null) {
    var sh = sheet_('ToolUsage'), last = sh.getLastRow(); n = 0;
    if (last > 1) sh.getRange(2, 5, last - 1, 6).getValues().forEach(function (r) { if (r[5] === 'ok') n += Math.max(1, Number(r[0]) || 0); });
    props.setProperty('DOCS_DONE', String(n)); return Number(n); // the row that was just added is already in the sheet
  }
  n = Number(n) || 0;
  if (add) { n += add; props.setProperty('DOCS_DONE', String(n)); }
  return n;
}

/* ------------------------------------------------------------------ actions */
function handle_(p) {
  var a = p.action, t = now_();
  var dev = clean_(p.device, 20), vid = clean_(p.vid, 64);
  var me = sessionUser_(p.token);

  switch (a) {
    case 'ping': return { ok: true, backend: 'google-sheets' };

    case 'signup': {
      var email = clean_(p.email, 120).toLowerCase(), name = clean_(p.name, 80);
      if (!validEmail_(email)) fail_('Please enter a valid email address.');
      if (name.length < 2) fail_('Please enter your name.');
      if (clean_(p.passHash, 80).length !== 64) fail_('Invalid password.');
      if (limited_('signup:' + vid, 5, 3600) || limited_('signup', 300, 3600)) fail_('Too many new accounts right now. Please try again in an hour.');
      if (userByEmail_(email)) fail_('An account with this email already exists. Try logging in.');
      var id = 'U' + Utilities.getUuid().slice(0, 8).toUpperCase();
      append_('Users', [id, name, email, clean_(p.role, 30), clean_(p.org, 120), clean_(p.phone, 30), t, t, 1, p.consent ? 'yes' : 'no']);
      setPassword_(email, p.passHash);
      append_('Logins', [t, email, 'signup', dev, vid]);
      return { ok: true, token: newSession_(email), user: pub_(userByEmail_(email)) };
    }

    case 'login': {
      var em = clean_(p.email, 120).toLowerCase();
      var u = userByEmail_(em);
      var cache = CacheService.getScriptCache(), fk = 'fail:' + em, fails = Number(cache.get(fk) || 0);
      if (fails >= 8) fail_('Too many wrong attempts. Please wait 15 minutes or reset your password.');
      if (!u || !checkPassword_(em, clean_(p.passHash, 80))) { cache.put(fk, String(fails + 1), 900); append_('Logins', [t, em, 'failed login', dev, vid]); fail_('Wrong email or password.'); }
      cache.remove(fk);
      sheet_('Users').getRange(u.row, 8, 1, 2).setValues([[t, (Number(u.logins) || 0) + 1]]);
      append_('Logins', [t, em, 'login', dev, vid]);
      return { ok: true, token: newSession_(em), user: pub_(userByEmail_(em)) };
    }

    case 'me':
      if (!me) fail_('Session expired. Please log in again.');
      return { ok: true, user: pub_(me) };

    case 'logout': {
      var r = findRow_('_Sessions', 1, p.token || '#');
      if (r) { var em2 = sheet_('_Sessions').getRange(r, 2).getValue(); sheet_('_Sessions').deleteRow(r); append_('Logins', [t, em2, 'logout', dev, vid]); }
      return { ok: true };
    }

    case 'update_profile':
      if (!me) fail_('Please log in again.');
      sheet_('Users').getRange(me.row, 2).setValue(clean_(p.name, 80) || me.name);
      sheet_('Users').getRange(me.row, 4, 1, 3).setValues([[clean_(p.role, 30), clean_(p.org, 120), clean_(p.phone, 30)]]);
      return { ok: true, user: pub_(userByEmail_(me.email)) };

    case 'history': {
      if (!me) fail_('Please log in again.');
      var sh = sheet_('ToolUsage'), last = sh.getLastRow(), items = [];
      if (last > 1) {
        var start = Math.max(2, last - 5000);
        var rows = sh.getRange(start, 1, last - start + 1, 10).getValues();
        for (var i = rows.length - 1; i >= 0 && items.length < 200; i--) {
          var row = rows[i];
          if (row[1] === me.email) items.push({ time: fmt_(row[0]), tool: row[3], files: row[4], inBytes: row[5] * 1024, outBytes: row[6] * 1024, ms: row[7] * 1000, ok: row[9] === 'ok' });
        }
      }
      return { ok: true, items: items };
    }

    case 'event': {
      var kb = function (v) { return Math.round((Number(v) || 0) / 102.4) / 10; };
      if (limited_('ev:' + (vid || '-'), 400, 3600)) return { ok: true, docs: docs_() };
      append_('ToolUsage', [t, me ? me.email : '', vid, clean_(p.tool, 40), Number(p.files) || 0, kb(p.inBytes), kb(p.outBytes), Math.round((Number(p.ms) || 0) / 10) / 100, dev, p.ok ? 'ok' : 'error: ' + clean_(p.error, 160)]);
      return { ok: true, docs: docs_(p.ok ? Math.min(50, Math.max(1, Number(p.files) || 0)) : 0) };
    }

    case 'contact': {
      var ce = clean_(p.email, 120);
      if (!validEmail_(ce) || !clean_(p.message)) fail_('Please add your email and a message.');
      if (limited_('contact:' + (vid || '-'), 5, 3600) || limited_('contact', 60, 3600)) fail_('Too many messages right now. Please try again in an hour.');
      append_('Contact', [t, clean_(p.name, 80), ce, clean_(p.subject, 120), clean_(p.message, 4000), me ? me.email : '']);
      tellOwner_('MiThinkBot contact: ' + clean_(p.subject, 80), clean_(p.message, 4000) + '\n\nFrom: ' + clean_(p.name, 80) + ' <' + ce + '>', ce);
      return { ok: true };
    }

    case 'suggest': {
      var sm = String(p.message == null ? '' : p.message).trim().slice(0, 3000), se = clean_(p.email, 120), sn = clean_(p.name, 80);
      if (sm.length < 5) fail_('Please write your suggestion first.');
      if (se && !validEmail_(se)) fail_('Please check your email address, or leave it empty.');
      if (p.website) return { ok: true }; // only robots fill in the hidden box
      if (limited_('sg:' + (vid || '-'), 5, 3600) || limited_('sg', 60, 3600)) fail_('Thank you, we got many suggestions just now. Please try again in an hour.');
      var kind = clean_(p.kind, 30) || 'Other', tool = clean_(p.tool, 60);
      append_('Suggestions', [t, kind, clean_(sm, 3000), tool, sn, se, dev, me ? me.email : '']);
      tellOwner_('MiThinkBot suggestion: ' + kind + (tool ? ' (' + tool + ')' : ''), sm + '\n\n---\nAbout: ' + kind + (tool ? '\nTool: ' + tool : '') +
        '\nName: ' + (sn || 'not given') + '\nEmail: ' + (se || 'not given, so no reply is possible') + '\nSent from: ' + (dev || 'unknown') + ', ' + t, se);
      return { ok: true };
    }

    case 'newsletter': {
      var ne = clean_(p.email, 120).toLowerCase();
      if (!validEmail_(ne)) fail_('Please enter a valid email.');
      if (!findRow_('Newsletter', 2, ne)) append_('Newsletter', [t, ne, clean_(p.page, 120)]);
      return { ok: true };
    }

    case 'reset_request': {
      var re = clean_(p.email, 120).toLowerCase();
      if (!validEmail_(re)) fail_('Please enter a valid email.');
      var rc = CacheService.getScriptCache();
      if (rc.get('reset:' + re)) fail_('A code was just sent - please wait a minute before asking again.');
      rc.put('reset:' + re, '1', 60);
      if (limited_('resetday:' + re, 6, 21600) || limited_('reset', 60, 3600)) fail_('Too many reset requests. Please try again later.');
      var ru = userByEmail_(re); // the answer is the same for unknown emails, so nobody can test who has an account
      if (ru) {
        var code = code_();
        var exp = Date.now() + 15 * 60000;
        var rr = findRow_('_Resets', 1, re);
        if (rr) sheet_('_Resets').getRange(rr, 2, 1, 2).setValues([["'" + code, exp]]); else append_('_Resets', [re, "'" + code, exp]);
        rc.remove('tries:' + re);
        sendResetEmail_(re, ru.name, code);
      }
      return { ok: true };
    }

    case 'reset_confirm': {
      var ce2 = clean_(p.email, 120).toLowerCase();
      var r2 = findRow_('_Resets', 1, ce2);
      var v2 = r2 ? sheet_('_Resets').getRange(r2, 1, 1, 3).getValues()[0] : null;
      if (!v2 || Number(v2[2]) < Date.now()) fail_('That code is invalid or has expired.');
      if (String(v2[1]).replace(/^'/, '') !== String(p.code || '').trim()) {
        var tc = CacheService.getScriptCache(), tries = Number(tc.get('tries:' + ce2) || 0) + 1;
        tc.put('tries:' + ce2, String(tries), 900);
        if (tries >= 5) { sheet_('_Resets').deleteRow(r2); fail_('Too many wrong codes. Request a new code.'); }
        fail_('That code is invalid or has expired.');
      }
      if (clean_(p.passHash, 80).length !== 64) fail_('Invalid password.');
      setPassword_(ce2, clean_(p.passHash, 80));
      endSessions_(ce2); // anyone still logged in with the old password is logged out
      sheet_('_Resets').deleteRow(r2);
      append_('Logins', [t, ce2, 'password reset', dev, vid]);
      return { ok: true, token: newSession_(ce2), user: pub_(userByEmail_(ce2)) };
    }

    case 'admin_export': {
      var key = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
      if (!key || clean_(p.adminKey, 100) !== key) { if (limited_('admin', 30, 3600)) Utilities.sleep(3000); fail_('Wrong admin key.'); }
      var out = {};
      ['Users', 'Logins', 'ToolUsage', 'Contact', 'Newsletter', 'Suggestions'].forEach(function (n) {
        var s = sheet_(n);
        out[n] = s.getRange(1, 1, Math.max(1, s.getLastRow()), HEADERS[n].length).getValues().map(function (row) {
          return row.map(function (c) { return c instanceof Date ? Utilities.formatDate(c, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss') : c; });
        });
      });
      return { ok: true, sheets: out };
    }
  }
  fail_('Unknown action.');
}

/** Branded password-reset email. It is sent FROM the Google account that deployed this script,
 *  so deploy it from your brand Gmail (e.g. mithinkbot@gmail.com). */
function sendResetEmail_(to, name, code) {
  var first = String(name || 'there').split(' ')[0].replace(/[<>&"]/g, '');
  var props = PropertiesService.getScriptProperties();
  var site = props.getProperty('SITE_URL') || 'https://mithinkbot.com/';
  var brand = props.getProperty('BRAND') || 'MiThinkBot';
  var html = '<div style="font-family:Segoe UI,Arial,sans-serif;background:#f5f0ff;padding:28px 10px"><div style="max-width:480px;margin:auto;background:#fff;border-radius:18px;overflow:hidden">' +
    '<div style="background:linear-gradient(115deg,#541388,#8A3FFC 45%,#FF2E97);padding:20px 26px;color:#fff;font-size:22px;font-weight:800">' + brand + '</div>' +
    '<div style="padding:26px;color:#1f1a3d"><p style="margin:0 0 12px;font-size:16px">Hi ' + first + ',</p>' +
    '<p style="margin:0 0 18px;color:#4f4a72">Use this code to reset your ' + brand + ' password. It expires in 15 minutes.</p>' +
    '<div style="font-size:34px;letter-spacing:10px;font-weight:800;text-align:center;padding:16px;border-radius:14px;background:#f5f0ff;color:#541388">' + code + '</div>' +
    '<p style="margin:18px 0 0;font-size:13px;color:#827da3">Did not ask for this? Ignore this email - your password stays the same. Never share this code.</p></div>' +
    '<div style="padding:14px 26px;border-top:1px solid #eee;font-size:12px;color:#827da3"><a href="' + site + '" style="color:#8A3FFC;text-decoration:none">' + brand + '</a> - free, private PDF &amp; image tools</div></div></div>';
  MailApp.sendEmail({ to: to, subject: code + ' is your ' + brand + ' reset code', name: brand,
    body: 'Your ' + brand + ' password reset code is ' + code + '. It expires in 15 minutes.\n\nIf you did not request this, ignore this email.\n\n' + site, htmlBody: html });
}

/** Run once from the editor (▶ Run → setup). Creates every sheet and fills in the
 *  settings automatically — nothing to type:
 *   ADMIN_KEY    random key for the site's /admin/ page (shown in a cell on the "Setup" sheet)
 *   NOTIFY_EMAIL this Gmail, so contact-form messages land in its inbox
 *   BRAND, SITE_URL used in the password-reset email                                   */
function setup() {
  Object.keys(HEADERS).forEach(sheet_);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var blank = ss.getSheetByName('Sheet1');
  if (blank && ss.getSheets().length > 1 && blank.getLastRow() === 0) ss.deleteSheet(blank);
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ADMIN_KEY')) props.setProperty('ADMIN_KEY', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 24));
  if (!props.getProperty('NOTIFY_EMAIL')) props.setProperty('NOTIFY_EMAIL', Session.getEffectiveUser().getEmail());
  if (!props.getProperty('BRAND')) props.setProperty('BRAND', 'MiThinkBot');
  if (!props.getProperty('SITE_URL')) props.setProperty('SITE_URL', 'https://mithinkbot.com/');
  // a small, visible "Setup" sheet so the owner can find the admin key without opening the script
  var info = ss.getSheetByName('Setup') || ss.insertSheet('Setup', 0);
  info.clear();
  info.getRange(1, 1, 6, 2).setValues([
    ['MiThinkBot backend', 'Status'],
    ['Admin key (for the /admin/ page)', props.getProperty('ADMIN_KEY')],
    ['Contact messages are emailed to', props.getProperty('NOTIFY_EMAIL')],
    ['Reset emails are sent from', Session.getEffectiveUser().getEmail()],
    ['Passwords', 'Stored only as salted hashes in the hidden _Auth sheet (never readable)'],
    ['Next step', 'Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone), then send the /exec URL to your developer']
  ]);
  info.getRange(1, 1, 1, 2).setFontWeight('bold').setBackground('#541388').setFontColor('#ffffff');
  info.setColumnWidth(1, 280); info.setColumnWidth(2, 520);
  return 'Setup complete';
}
