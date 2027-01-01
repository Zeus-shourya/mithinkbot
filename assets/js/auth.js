/* ==========================================================================
   MiThinkBot auth + data API
   One protocol, three backends:
     • online  the live account service (ONLINE_URL in config.js)
     • api     the local dev server (server.py)
     • local   this browser only (offline and demo use)
   ========================================================================== */
(function () {
  "use strict";
  const YP = window.YP;
  const CFG = YP.config;
  const ROOT = YP.root;

  /* ---------- visitor id (anonymous, for unique-user counts) ---------- */
  let vid = YP.store.get("vid");
  if (!vid) { vid = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)); YP.store.set("vid", vid); }

  async function sha256(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  /* passwords never leave the browser in plain text */
  const passHash = (email, pw) => sha256("yopdfs:" + email.trim().toLowerCase() + ":" + pw);

  function device() {
    const w = window.innerWidth;
    return w < 640 ? "mobile" : w < 1024 ? "tablet" : "desktop";
  }

  /* ---------- backend selection ---------- */
  const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  function pickBackend() {
    const b = CFG.BACKEND || "auto";
    if (b === "local") return { kind: "local" };
    const online = CFG.ONLINE_URL || CFG.SHEETS_URL; // the second name was used until January 2027
    if (b === "online") return online ? { kind: "remote", url: online } : { kind: "local" };
    if (b === "api") return { kind: "remote", url: CFG.API_URL };
    if (isLocalHost) return { kind: "remote", url: CFG.API_URL || "/api", fallback: true };
    if (online) return { kind: "remote", url: online };
    return { kind: "local" };
  }
  let BACKEND = pickBackend();

  async function remote(action, payload) {
    const res = await fetch(BACKEND.url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },   // simple request: no CORS preflight (Apps Script friendly)
      body: JSON.stringify(Object.assign({ action }, payload)),
      redirect: "follow"
    });
    if (!res.ok) throw Object.assign(new Error("Server error " + res.status), { network: true });
    let data;
    try { data = await res.json(); }
    catch (e) { throw Object.assign(new Error("The account server sent an unexpected reply. Please try again in a minute."), { network: true }); }
    if (!data.ok) throw new Error(data.error || "Something went wrong.");
    return data;
  }

  /* ---------- local (browser-only) backend ---------- */
  const L = {
    db() { return YP.store.get("db", { users: {}, sessions: {}, events: [], contact: [], newsletter: [] }); },
    save(db) { YP.store.set("db", db); },
    pub(u) { const { passHash, ...rest } = u; return rest; },
    async call(action, p) {
      const db = L.db(); const now = new Date().toISOString();
      const sess = p.token && db.sessions[p.token];
      const me = sess && db.users[sess];
      switch (action) {
        case "ping": return { ok: true, backend: "local" };
        case "signup": {
          const email = p.email.toLowerCase();
          if (db.users[email]) throw new Error("An account with this email already exists. Try logging in.");
          db.users[email] = { id: "U" + Date.now(), name: p.name, email, role: p.role, org: p.org || "", phone: p.phone || "", created: now, lastLogin: now, logins: 1, passHash: p.passHash };
          const token = crypto.randomUUID(); db.sessions[token] = email; L.save(db);
          return { ok: true, token, user: L.pub(db.users[email]) };
        }
        case "login": {
          const u = db.users[(p.email || "").toLowerCase()];
          if (!u || u.passHash !== p.passHash) throw new Error("Wrong email or password.");
          u.lastLogin = now; u.logins = (u.logins || 0) + 1;
          const token = crypto.randomUUID(); db.sessions[token] = u.email; L.save(db);
          return { ok: true, token, user: L.pub(u) };
        }
        case "google": throw new Error("Google login needs the online account service. Please use your email.");
        case "me": if (!me) throw new Error("Session expired."); return { ok: true, user: L.pub(me) };
        case "logout": delete db.sessions[p.token]; L.save(db); return { ok: true };
        case "update_profile": if (!me) throw new Error("Please log in again."); Object.assign(me, { name: p.name, role: p.role, org: p.org, phone: p.phone }); L.save(db); return { ok: true, user: L.pub(me) };
        case "history": if (!me) throw new Error("Please log in again."); return { ok: true, items: db.events.filter((e) => e.email === me.email).slice(-200).reverse() };
        case "event": db.events.push(Object.assign({ time: now, email: me ? me.email : "" }, p, { token: undefined })); if (db.events.length > 2000) db.events.splice(0, db.events.length - 2000); L.save(db); return { ok: true };
        case "stats": return { ok: true, docs: db.events.filter((e) => e.ok).reduce((a, e) => a + Math.max(1, e.files || 0), 0) };
        case "contact": db.contact.push(Object.assign({ time: now }, p)); L.save(db); return { ok: true };
        case "suggest": (db.suggestions = db.suggestions || []).push(Object.assign({ time: now }, p)); L.save(db); return { ok: true };
        case "newsletter": db.newsletter.push({ time: now, email: p.email }); L.save(db); return { ok: true };
        case "reset_request": throw Object.assign(new Error("Password reset needs the online backend. Please contact us from your registered email."), { noBackend: true });
        case "admin_export": {
          const users = Object.values(db.users).map((u) => [u.id, u.name, u.email, u.role, u.org, u.phone, u.created, u.lastLogin, u.logins]);
          return { ok: true, sheets: {
            Users: [["User ID", "Name", "Email", "Role", "Organisation", "Phone", "Signed up", "Last login", "Logins"]].concat(users),
            ToolUsage: [["Time", "Email", "Visitor", "Tool", "Files", "Input bytes", "Output bytes", "Duration ms", "Device", "Result"]].concat(db.events.map((e) => [e.time, e.email, e.vid, e.tool, e.files, e.inBytes, e.outBytes, e.ms, e.device, e.ok ? "ok" : "error: " + (e.error || "")])),
            Contact: [["Time", "Name", "Email", "Subject", "Message"]].concat(db.contact.map((c) => [c.time, c.name, c.email, c.subject, c.message])),
            Newsletter: [["Time", "Email"]].concat(db.newsletter.map((n) => [n.time, n.email]))
          } };
        }
      }
      throw new Error("Unknown action " + action);
    }
  };

  /* ---------- public API ---------- */
  YP.api = async function (action, payload = {}) {
    const p = Object.assign({ vid, device: device() }, payload);
    if (auth.token && !p.token) p.token = auth.token;
    if (BACKEND.kind === "local") return L.call(action, p);
    try { return await remote(action, p); }
    catch (err) {
      if (err.network || err instanceof TypeError) {
        if (BACKEND.fallback) { BACKEND = { kind: "local" }; return L.call(action, p); }
        throw new Error("Can't reach the server. Check your connection and try again.");
      }
      throw err;
    }
  };
  /* ---------- session ---------- */
  const saved = YP.store.get("session", null);
  const auth = (YP.auth = { token: saved && saved.token, user: saved && saved.user });
  function setSession(token, user) {
    auth.token = token; auth.user = user;
    if (token) YP.store.set("session", { token, user }); else YP.store.del("session");
    renderSlot();
    document.dispatchEvent(new CustomEvent("yp:auth", { detail: user }));
  }
  auth.signup = async (f) => {
    const r = await YP.api("signup", { name: f.name.trim(), email: f.email.trim().toLowerCase(), passHash: await passHash(f.email, f.password), role: f.role, org: (f.org || "").trim(), phone: (f.phone || "").trim(), consent: !!f.consent, token: "" });
    setSession(r.token, r.user); YP.track("sign_up", { role: f.role }); return r.user;
  };
  auth.login = async (email, pw) => {
    const r = await YP.api("login", { email: email.trim().toLowerCase(), passHash: await passHash(email, pw), token: "" });
    setSession(r.token, r.user); YP.track("login"); return r.user;
  };

  /* ---------- Continue with Google ----------
     Our own button opens Google's page, and Google sends the visitor back to /account/ with a signed note behind the "#".
     No Google login script runs on this site: the login starts only when the button is pressed.
     Google signs sha256(secret) into the note and only this tab knows the secret, so a copied note is useless. */
  const GKEY = "yp-google", secretText = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
  auth.hasGoogle = () => !!CFG.GOOGLE_CLIENT_ID && BACKEND.kind === "remote";
  auth.startGoogle = async (next = "") => {
    const secret = secretText(), state = secretText();
    try { sessionStorage.setItem(GKEY, JSON.stringify({ secret, state, next })); }
    catch (e) { throw new Error("Your browser blocks storage for this site, so Google login can't work. Please allow it, or use your email."); }
    location.assign("https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
      client_id: CFG.GOOGLE_CLIENT_ID, redirect_uri: new URL(ROOT + "account/", location.href).href, response_type: "id_token",
      scope: "openid email profile", nonce: await sha256(secret), state, prompt: "select_account"
    }));
  };
  /* back from Google: the answer leaves the address bar at once, before anything else can read or keep it */
  auth.googleAnswer = (() => {
    const h = new URLSearchParams(location.hash.slice(1));
    if (document.body.dataset.page !== "account" || !h.get("state") || !(h.get("id_token") || h.get("error"))) return null;
    history.replaceState(null, "", location.pathname);
    let mine = null;
    try { mine = JSON.parse(sessionStorage.getItem(GKEY)); sessionStorage.removeItem(GKEY); } catch (e) {}
    return { note: h.get("id_token"), error: h.get("error"), known: !!mine && mine.state === h.get("state"), secret: mine && mine.secret, next: (mine && mine.next) || "" };
  })();
  auth.finishGoogle = async (a) => {
    if (a.error) throw new Error(a.error === "access_denied" ? "Google login was cancelled. You can try again or use your email." : "Google could not log you in. Please try again or use your email.");
    if (!a.known) throw new Error("This Google login has expired. Please press Continue with Google again.");
    const r = await YP.api("google", { credential: a.note, nonce: a.secret, token: "" });
    setSession(r.token, r.user); YP.track(r.created ? "sign_up" : "login", { method: "google" }); return r;
  };

  auth.logout = async () => { try { await YP.api("logout", {}); } catch (e) {} setSession(null, null); YP.toast("You've been logged out."); };
  auth.refresh = async () => {
    const t = auth.token;
    if (!t) return;
    try { const r = await YP.api("me", {}); if (auth.token === t) setSession(t, r.user); }
    catch (e) { if (auth.token === t && !/connection|reach/i.test(e.message)) setSession(null, null); } // a newer login stays
  };
  auth.passHash = passHash;
  auth.setSession = setSession;

  /* tool usage logging (called by workspace.js) — no file names or contents */
  YP.logUsage = function (data) {
    if (CFG.LOG_TOOL_USAGE === false) return;
    YP.api("event", data).then((r) => { if (data.ok) showDocs(r.docs); }).catch(() => {});
  };

  /* ---------- live counter: how many documents have been done on the site ----------
     A real number from the usage sheet. Tool pages and the footer show it from 100 on. */
  function showDocs(n) {
    n = +n; if (!(n > 0)) return;
    YP.store.set("docs", { n, t: Date.now() });
    document.querySelectorAll("[data-docs]").forEach((el) => {
      const from = +el.dataset.n || 0; el.dataset.n = n;
      const home = el.closest("[data-docs-home]"), row = el.closest("[data-docs-row]");
      if (home) home.hidden = false; if (row) row.hidden = n < 100;
      if (from === n) return;
      const t0 = performance.now(), start = from && n - from < 200 ? from : Math.max(0, n - 60), quiet = matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;
      (function step(t) { const p = quiet ? 1 : Math.min(1, (t - t0) / 900); el.textContent = Math.round(start + (n - start) * (1 - Math.pow(1 - p, 3))).toLocaleString("en-IN"); if (p < 1) requestAnimationFrame(step); })(t0);
    });
  }
  YP.docs = async function () {
    if (!document.querySelector("[data-docs]")) return;
    try {
      let r;
      if (BACKEND.kind === "local") r = await L.call("stats", {});
      else { const res = await fetch(BACKEND.url + "?action=stats"); r = await res.json(); }
      if (r.ok) showDocs(r.docs);
    } catch (e) { /* the last known number stays */ }
  };
  (function () {
    const last = YP.store.get("docs", null), home = document.querySelector("[data-docs-home]");
    if (last) showDocs(last.n);
    if (last && !home && Date.now() - last.t < 6e5) return; // tool pages: ask at most every 10 minutes
    (window.requestIdleCallback || setTimeout)(() => YP.docs(), { timeout: 2500 });
    if (home) setInterval(() => { if (!document.hidden) YP.docs(); }, 60000);
  })();

  /* ---------- header slot ---------- */
  function initials(n) { return (n || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase(); }
  function renderSlot() {
    const slot = document.querySelector("[data-auth-slot]");
    if (!slot) return;
    if (!auth.user) {
      slot.innerHTML = `<a class="btn btn-sm btn-ghost" href="${ROOT}account/">Log in</a><a class="btn btn-sm btn-primary" href="${ROOT}account/?mode=signup">Sign up</a>`;
      return;
    }
    const u = auth.user;
    slot.innerHTML = `<div class="user-menu"><button class="avatar" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Account menu">${YP.esc(initials(u.name))}</button>
      <div class="user-pop" role="menu"><div class="who"><b>${YP.esc(u.name)}</b><span>${YP.esc(u.email)}</span></div>
      <a href="${ROOT}account/" role="menuitem">${YP.icon("user")} My account</a>
      <a href="${ROOT}account/#history" role="menuitem">${YP.icon("clock")} Tool history</a>
      <button type="button" data-logout role="menuitem">${YP.icon("logout")} Log out</button></div></div>`;
    const menu = slot.querySelector(".user-menu"), btn = menu.querySelector(".avatar");
    btn.addEventListener("click", (e) => { e.stopPropagation(); const o = !menu.classList.contains("open"); menu.classList.toggle("open", o); btn.setAttribute("aria-expanded", o); });
    document.addEventListener("click", () => menu.classList.remove("open"));
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-logout]")) { auth.logout().then(() => { if (document.body.dataset.page === "account") location.reload(); }); } });
  renderSlot();
  auth.refresh();
})();
