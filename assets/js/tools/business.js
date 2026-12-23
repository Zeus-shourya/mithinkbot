/* ==========================================================================
   MiThinkBot — business tools: QR Code Generator, Invoice Generator
   (qrcode-generator + jsPDF/AutoTable, all in-browser)
   ========================================================================== */
(function () {
  "use strict";
  const YP = window.YP, lib = YP.lib, ui = YP.ui, { h, $, $$, icon, esc } = YP;
  const V = YP.root + "assets/vendor/";

  /* ---------------------------------------------------------- QR core */
  async function qrMatrix(text, ecc) {
    await YP.loadScript(V + "qrcode.js");
    const q = window.qrcode;
    if (q.stringToBytesFuncs && q.stringToBytesFuncs["UTF-8"]) q.stringToBytes = q.stringToBytesFuncs["UTF-8"];
    const qr = q(0, ecc || "M");
    qr.addData(text, "Byte");
    try { qr.make(); } catch (e) { throw new Error("That's too much data for one QR code. Shorten the text or link."); }
    const n = qr.getModuleCount();
    return { n, dark: (r, c) => qr.isDark(r, c) };
  }
  function qrCanvas(m, size, fg, bg, margin, logoImg) {
    const total = m.n + margin * 2, px = Math.max(1, Math.floor(size / total)), dim = px * total;
    const c = document.createElement("canvas"); c.width = c.height = dim;
    const x = c.getContext("2d");
    x.fillStyle = bg; x.fillRect(0, 0, dim, dim);
    x.fillStyle = fg;
    for (let r = 0; r < m.n; r++) for (let k = 0; k < m.n; k++) if (m.dark(r, k)) x.fillRect((k + margin) * px, (r + margin) * px, px, px);
    if (logoImg) {
      const lw = dim * 0.22, lh = lw * (logoImg.naturalHeight / logoImg.naturalWidth), cx = (dim - lw) / 2, cy = (dim - lh) / 2, pad = px * 1.2;
      x.fillStyle = bg;
      x.beginPath(); x.roundRect ? x.roundRect(cx - pad, cy - pad, lw + pad * 2, lh + pad * 2, px * 2) : x.rect(cx - pad, cy - pad, lw + pad * 2, lh + pad * 2); x.fill();
      x.drawImage(logoImg, cx, cy, lw, lh);
    }
    return c;
  }
  function qrSvg(m, fg, bg, margin) {
    const total = m.n + margin * 2;
    let d = "";
    for (let r = 0; r < m.n; r++) for (let k = 0; k < m.n; k++) if (m.dark(r, k)) d += `M${k + margin} ${r + margin}h1v1h-1z`;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${bg}"/><path fill="${fg}" d="${d}"/></svg>`;
  }
  const escWifi = (s) => String(s).replace(/([\\;,:"])/g, "\\$1");
  const enc = encodeURIComponent;
  function upiString(d) {
    // keep "@" literal in the VPA — some UPI apps reject a percent-encoded pa=
    const p = [`pa=${enc(d.upi.trim()).replace(/%40/g, "@")}`, `pn=${enc(d.upiname.trim() || "Payee")}`];
    if (+d.amount > 0) p.push(`am=${(+d.amount).toFixed(2)}`);
    p.push("cu=INR");
    if (d.note.trim()) p.push(`tn=${enc(d.note.trim().slice(0, 50))}`);
    return "upi://pay?" + p.join("&");
  }

  /* ======================================================== QR code generator */
  const QTYPES = [
    ["url", "Website", "globe"], ["upi", "UPI payment", "zap"], ["wifi", "Wi-Fi", "layers"], ["vcard", "Contact", "user"],
    ["whatsapp", "WhatsApp", "mail"], ["email", "Email", "mail"], ["text", "Text", "type"]
  ];
  const QFIELDS = {
    url: [["url", "Website link", "https://", "url"]],
    upi: [["upi", "UPI ID", "yourname@okbank", "text"], ["upiname", "Payee name", "Shop or your name", "text"], ["amount", "Amount (₹, optional)", "", "number"], ["note", "Note (optional)", "Order #123", "text"]],
    wifi: [["ssid", "Network name (SSID)", "", "text"], ["wpass", "Password", "", "text"], ["wsec", "Security", "WPA", "select:WPA|WEP|nopass"]],
    vcard: [["vname", "Full name", "", "text"], ["vphone", "Phone", "+91", "tel"], ["vemail", "Email", "", "email"], ["vorg", "Company", "", "text"], ["vtitle", "Job title", "", "text"], ["vurl", "Website", "", "url"]],
    whatsapp: [["wanum", "WhatsApp number with country code", "91XXXXXXXXXX", "tel"], ["watext", "Pre-filled message (optional)", "Hi! I'd like to know more.", "text"]],
    email: [["to", "Email address", "", "email"], ["subj", "Subject", "", "text"], ["body", "Message", "", "text"]],
    text: [["txt", "Text", "", "textarea"]]
  };
  function qrPayload(type, d) {
    switch (type) {
      case "url": { const u = d.url.trim(); return u && !/^[a-z]+:/i.test(u) ? "https://" + u : u; }
      case "upi": return d.upi.trim() ? upiString(d) : "";
      case "wifi": return d.ssid.trim() ? `WIFI:T:${d.wsec};S:${escWifi(d.ssid)};${d.wsec === "nopass" ? "" : `P:${escWifi(d.wpass)};`};` : "";
      case "vcard": return d.vname.trim() ? ["BEGIN:VCARD", "VERSION:3.0", `N:${d.vname.trim().split(" ").reverse().join(";")}`, `FN:${d.vname.trim()}`, d.vorg && `ORG:${d.vorg}`, d.vtitle && `TITLE:${d.vtitle}`, d.vphone && `TEL;TYPE=CELL:${d.vphone}`, d.vemail && `EMAIL:${d.vemail}`, d.vurl && `URL:${d.vurl}`, "END:VCARD"].filter(Boolean).join("\n") : "";
      case "whatsapp": { const n = d.wanum.replace(/\D/g, ""); return n ? `https://wa.me/${n}${d.watext.trim() ? "?text=" + enc(d.watext.trim()) : ""}` : ""; }
      case "email": return d.to.trim() ? `mailto:${d.to.trim()}?subject=${enc(d.subj)}&body=${enc(d.body)}` : "";
      default: return d.txt || "";
    }
  }
  YP.registerTool("qr-code-generator", {
    actionLabel: "Download QR code", noFiles: true, optionsTitle: "Style",
    preload: () => YP.loadScript(V + "qrcode.js"),
    mainView(ws, main) {
      ws.qr = ws.qr || { type: "url", data: {} };
      const st = ws.qr;
      main.innerHTML = `<div class="seg" data-qtypes style="margin-bottom:14px">${QTYPES.map(([id, l]) => `<button type="button" data-qt="${id}" aria-pressed="${id === st.type}">${l}</button>`).join("")}</div>
        <div class="qr-layout"><form class="qr-fields" onsubmit="return false"></form>
        <div class="qr-preview"><div class="qr-box checker"><canvas aria-label="QR code preview"></canvas><p class="muted" data-empty style="margin:0;font-size:.85rem">Fill in the details to see your QR code</p></div><p class="hint" data-qrinfo style="text-align:center;margin-top:8px"></p></div></div>`;
      const fields = $(".qr-fields", main);
      const drawFields = () => {
        fields.innerHTML = QFIELDS[st.type].map(([k, l, ph, t]) => {
          const v = esc(st.data[k] ?? (t.startsWith("select") ? ph : ""));
          if (t === "textarea") return `<div class="field"><label>${l}</label><textarea class="input" name="${k}" placeholder="${esc(ph)}" maxlength="1500">${v}</textarea></div>`;
          if (t.startsWith("select:")) return `<div class="field"><label>${l}</label><select class="input" name="${k}">${t.slice(7).split("|").map((o) => `<option${o === (st.data[k] || ph) ? " selected" : ""} value="${o}">${o === "nopass" ? "No password" : o}</option>`).join("")}</select></div>`;
          return `<div class="field"><label>${l}</label><input class="input" name="${k}" type="${t}" placeholder="${esc(ph)}" value="${v}"${t === "number" ? ' min="0" step="0.01"' : ""}></div>`;
        }).join("") + (st.type === "upi" ? ui.note("Test-scan the code with your own UPI app before printing.") : "");
      };
      $$("[data-qt]", main).forEach((b) => (b.onclick = () => { st.type = b.dataset.qt; $$("[data-qt]", main).forEach((x) => x.setAttribute("aria-pressed", x === b)); drawFields(); ws.qrRender(); }));
      fields.addEventListener("input", () => { Object.assign(st.data, ui.read(fields)); ws.qrRender(); });
      drawFields();
      let timer;
      ws.qrRender = () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const o = ws.form ? ui.read(ws.form) : { fg: "#1F1A3D", bg: "#ffffff", ecc: "M" };
          QFIELDS[st.type].forEach(([k, , ph, t]) => { if (st.data[k] == null) st.data[k] = t.startsWith("select") ? ph : ""; });
          const text = qrPayload(st.type, st.data);
          const cv = $("canvas", main), empty = $("[data-empty]", main), info = $("[data-qrinfo]", main);
          if (!text) { cv.hidden = true; empty.hidden = false; info.textContent = ""; return; }
          try {
            const logo = ws.qrLogo || null;
            const m = await qrMatrix(text, logo ? "H" : o.ecc);
            const c = qrCanvas(m, 560, o.fg, o.bg, 4, logo);
            cv.width = c.width; cv.height = c.height; cv.getContext("2d").drawImage(c, 0, 0);
            cv.hidden = false; empty.hidden = true;
            info.textContent = `${m.n}×${m.n} modules · ${text.length} characters`;
            const contrast = lum(o.fg) < lum(o.bg) - 0.35;
            if (!contrast) info.textContent += " · ⚠ use a darker code colour than the background so phones can scan it";
          } catch (e) { info.textContent = e.message; cv.hidden = true; }
        }, 120);
      };
      ws.qrRender();
    },
    options: () =>
      `<div class="row">${ui.color("fg", "Code colour", "#1F1A3D")}${ui.color("bg", "Background", "#ffffff")}</div>` +
      ui.seg("ecc", "Error correction", [["L", "Low"], ["M", "Medium"], ["Q", "High"], ["H", "Max"]], "M", "Higher survives scratches and logos, but makes the code denser.") +
      ui.seg("px", "PNG size", [["512", "512 px"], ["1024", "1024 px"], ["2048", "2048 px"]], "1024") +
      `<div class="field"><label>Logo in the middle (optional)</label><input class="input" type="file" name="logo" accept="image/png,image/jpeg,image/webp,image/svg+xml"></div>`,
    bind(ws, form) {
      form.addEventListener("input", () => ws.qrRender && ws.qrRender());
      form.logo.addEventListener("change", async () => {
        ws.qrLogo = form.logo.files[0] ? await lib.loadImage(form.logo.files[0]) : null;
        ws.qrRender && ws.qrRender();
      });
    },
    validate(f, o, ws) { if (!qrPayload(ws.qr.type, ws.qr.data)) return "Fill in the details for your QR code first."; },
    async process(files, o, ctx) {
      const st = ctx.ws.qr, text = qrPayload(st.type, st.data), logo = ctx.ws.qrLogo || null;
      const m = await qrMatrix(text, logo ? "H" : o.ecc);
      const png = await lib.toBlob(qrCanvas(m, +o.px, o.fg, o.bg, 4, logo), "image/png");
      const outs = [{ name: `qr-${st.type}.png`, blob: png }];
      if (!logo) outs.push({ name: `qr-${st.type}.svg`, blob: new Blob([qrSvg(m, o.fg, o.bg, 4)], { type: "image/svg+xml" }) });
      return { outputs: outs, title: "Your QR code is ready!", summary: logo ? "PNG with logo — test-scan it before printing." : "PNG for print & sharing, SVG for designers." };
    }
  });
  function lum(hex) { const n = parseInt(hex.slice(1), 16); const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }

  /* ======================================================== invoice generator */
  const CUR = { INR: ["₹", "Rs. "], USD: ["$", "$"], EUR: ["€", "EUR "], GBP: ["£", "GBP "], AED: ["AED ", "AED "] };
  const PROFILE_KEY = "invoice-profile";
  const blankItem = () => ({ desc: "", hsn: "", qty: 1, rate: 0, tax: 18 });
  function words(n) { // Indian numbering, rupees and paise
    const a = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
    const two = (x) => (x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? " " + a[x % 10] : ""));
    const three = (x) => (x >= 100 ? a[Math.floor(x / 100)] + " Hundred" + (x % 100 ? " " + two(x % 100) : "") : two(x));
    const conv = (x) => {
      if (!x) return "Zero";
      const parts = [], cr = Math.floor(x / 1e7), lk = Math.floor((x % 1e7) / 1e5), th = Math.floor((x % 1e5) / 1e3), rest = x % 1000;
      if (cr) parts.push(conv(cr) + " Crore"); if (lk) parts.push(two(lk) + " Lakh"); if (th) parts.push(two(th) + " Thousand"); if (rest) parts.push(three(rest));
      return parts.join(" ");
    };
    const r = Math.floor(n), p = Math.round((n - r) * 100);
    return conv(r) + " Rupees" + (p ? " and " + two(p) + " Paise" : "") + " Only";
  }
  function calc(inv, mode) {
    const rows = inv.items.filter((it) => it.desc.trim() || +it.rate);
    let sub = 0, tax = 0;
    rows.forEach((it) => { const amt = (+it.qty || 0) * (+it.rate || 0); it._amt = amt; sub += amt; });
    const disc = inv.discType === "pct" ? (sub * (+inv.discount || 0)) / 100 : Math.min(sub, +inv.discount || 0);
    rows.forEach((it) => { const share = sub ? it._amt / sub : 0; it._tax = ((it._amt - disc * share) * (mode === "none" ? 0 : +it.tax || 0)) / 100; tax += it._tax; });
    const ship = +inv.shipping || 0;
    return { rows, sub, disc, tax, ship, total: Math.round((sub - disc + tax + ship) * 100) / 100 };
  }
  const money = (v, cur, pdf) => (CUR[cur] || CUR.INR)[pdf ? 1 : 0] + (+v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const todayStr = (d = 0) => { const t = new Date(Date.now() + d * 864e5); return t.toISOString().slice(0, 10); };

  YP.registerTool("invoice-generator", {
    actionLabel: "Download invoice PDF", noFiles: true, optionsTitle: "Invoice settings",
    preload: () => YP.loadScript(V + "jspdf.umd.min.js").then(() => YP.loadScript(V + "jspdf.autotable.min.js")),
    mainView(ws, main) {
      const prof = YP.store.get(PROFILE_KEY, {});
      const inv = (ws.inv = ws.inv || {
        from: prof.from || "", fromAddr: prof.fromAddr || "", fromGst: prof.fromGst || "", fromContact: prof.fromContact || "", upi: prof.upi || "", logo: prof.logo || "",
        to: "", toAddr: "", toGst: "", no: prof.nextNo || "INV-001", date: todayStr(), due: todayStr(15),
        items: [blankItem()], discount: 0, discType: "amt", shipping: 0, notes: prof.notes || "Thank you for your business!", terms: prof.terms || "Payment due within 15 days."
      });
      const f = (k, l, ph = "", type = "text", wide) => `<div class="field"${wide ? ' style="grid-column:1/-1"' : ""}><label>${l}</label>${type === "area" ? `<textarea class="input" data-k="${k}" placeholder="${esc(ph)}" style="min-height:70px">${esc(inv[k])}</textarea>` : `<input class="input" data-k="${k}" type="${type}" placeholder="${esc(ph)}" value="${esc(inv[k])}">`}</div>`;
      main.innerHTML = `<div class="inv">
        <div class="inv-grid">
          <div class="card inv-card"><h3>From (you)</h3>${f("from", "Business name", "Your business")}${f("fromAddr", "Address", "Street, City, State, PIN", "area")}${f("fromGst", "GSTIN (optional)", "22AAAAA0000A1Z5")}${f("fromContact", "Phone / email", "")}
            <div class="field"><label>Logo (optional)</label><div class="row"><input class="input" type="file" accept="image/png,image/jpeg" data-logo style="flex:1"><button class="btn btn-sm btn-ghost" type="button" data-nologo ${inv.logo ? "" : "hidden"}>Remove</button></div></div></div>
          <div class="card inv-card"><h3>Bill to</h3>${f("to", "Client name", "Client or company")}${f("toAddr", "Address", "", "area")}${f("toGst", "Client GSTIN (optional)")}
            <div class="row">${f("no", "Invoice no.")}${f("date", "Date", "", "date")}${f("due", "Due date", "", "date")}</div></div>
        </div>
        <div class="card" style="margin-top:14px"><h3>Items</h3>
          <div class="table-wrap"><table class="data inv-items"><thead><tr><th style="min-width:220px">Description</th><th>HSN/SAC</th><th>Qty</th><th>Rate</th><th>Tax %</th><th style="text-align:right">Amount</th><th></th></tr></thead><tbody></tbody></table></div>
          <button class="btn btn-sm btn-soft" type="button" data-additem style="margin-top:10px">${icon("plus")} Add item</button>
          <div class="inv-bottom">
            <div>${f("notes", "Notes", "", "area")}${f("terms", "Terms", "", "area")}${f("upi", "UPI ID for a payment QR (optional)", "yourname@okbank")}</div>
            <div class="inv-totals" data-totals></div>
          </div></div>
        <p class="hint" style="margin-top:10px">Your business details are remembered on this device only. Use English letters in names and items — PDF fonts can't show every script.</p></div>`;
      const tbody = $(".inv-items tbody", main);
      const drawItems = () => {
        tbody.innerHTML = inv.items.map((it, i) => `<tr data-i="${i}"><td><input class="input" data-f="desc" value="${esc(it.desc)}" placeholder="Item or service"></td><td><input class="input" data-f="hsn" value="${esc(it.hsn)}" style="width:90px"></td><td><input class="input" data-f="qty" type="number" min="0" step="any" value="${it.qty}" style="width:70px"></td><td><input class="input" data-f="rate" type="number" min="0" step="any" value="${it.rate}" style="width:100px"></td><td><input class="input" data-f="tax" type="number" min="0" max="100" step="any" value="${it.tax}" style="width:70px"></td><td style="text-align:right" data-amt></td><td><button class="icon-btn sm" type="button" data-del aria-label="Remove item">${icon("x")}</button></td></tr>`).join("");
        totals();
      };
      const totals = () => {
        const o = ws.form ? ui.read(ws.form) : { cur: "INR", taxmode: "gst-intra" };
        const c = calc(inv, o.taxmode);
        $$("tr[data-i]", tbody).forEach((tr) => { const it = inv.items[+tr.dataset.i]; tr.querySelector("[data-amt]").textContent = money((+it.qty || 0) * (+it.rate || 0), o.cur); });
        const taxRows = o.taxmode === "gst-intra" ? [["CGST", c.tax / 2], ["SGST", c.tax / 2]] : o.taxmode === "gst-inter" ? [["IGST", c.tax]] : o.taxmode === "none" ? [] : [["Tax", c.tax]];
        $("[data-totals]", main).innerHTML = `<div><span>Subtotal</span><b>${money(c.sub, o.cur)}</b></div>
          <div><span>Discount <select class="input" data-k="discType" style="width:auto;min-height:30px;padding:2px 26px 2px 8px;font-size:.8rem"><option value="amt"${inv.discType === "amt" ? " selected" : ""}>amount</option><option value="pct"${inv.discType === "pct" ? " selected" : ""}>%</option></select></span><input class="input" data-k="discount" type="number" min="0" step="any" value="${inv.discount}" style="width:110px;min-height:34px"></div>
          ${taxRows.map(([l, v]) => `<div><span>${l}</span><b>${money(v, o.cur)}</b></div>`).join("")}
          <div><span>Shipping / other</span><input class="input" data-k="shipping" type="number" min="0" step="any" value="${inv.shipping}" style="width:110px;min-height:34px"></div>
          <div class="inv-grand"><span>Total</span><b>${money(c.total, o.cur)}</b></div>`;
      };
      ws.invTotals = totals;
      main.addEventListener("input", (e) => {
        const k = e.target.dataset.k, fld = e.target.dataset.f;
        if (k) { inv[k] = e.target.value; if (["discount", "shipping"].includes(k)) totals(); }
        if (fld) { const i = +e.target.closest("tr").dataset.i; inv.items[i][fld] = e.target.value; totals(); }
      });
      main.addEventListener("change", (e) => { if (e.target.dataset.k === "discType") { inv.discType = e.target.value; totals(); } });
      main.addEventListener("click", (e) => {
        if (e.target.closest("[data-additem]")) { inv.items.push(blankItem()); drawItems(); }
        const d = e.target.closest("[data-del]"); if (d) { inv.items.splice(+d.closest("tr").dataset.i, 1); if (!inv.items.length) inv.items.push(blankItem()); drawItems(); }
        if (e.target.closest("[data-nologo]")) { inv.logo = ""; e.target.closest("[data-nologo]").hidden = true; }
      });
      $("[data-logo]", main).addEventListener("change", (e) => {
        const file = e.target.files[0]; if (!file) return;
        const r = new FileReader();
        r.onload = async () => { const img = await lib.loadImage(r.result); const c = document.createElement("canvas"); const s = Math.min(1, 400 / img.naturalWidth); c.width = img.naturalWidth * s; c.height = img.naturalHeight * s; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); inv.logo = c.toDataURL("image/png"); $("[data-nologo]", main).hidden = false; };
        r.readAsDataURL(file);
      });
      drawItems();
    },
    options: () =>
      ui.select("cur", "Currency", [["INR", "₹ Indian Rupee"], ["USD", "$ US Dollar"], ["EUR", "€ Euro"], ["GBP", "£ Pound"], ["AED", "AED Dirham"]], "INR") +
      ui.select("taxmode", "Tax type", [["gst-intra", "GST — same state (CGST + SGST)"], ["gst-inter", "GST — other state (IGST)"], ["tax", "Generic tax / VAT"], ["none", "No tax"]], "gst-intra") +
      ui.input("title", "Document title", "TAX INVOICE", 'maxlength="30"') +
      ui.color("accent", "Accent colour", "#541388") +
      ui.check("words", "Show amount in words (INR)", true),
    bind(ws, form) { form.addEventListener("input", () => ws.invTotals && ws.invTotals()); form.addEventListener("change", () => ws.invTotals && ws.invTotals()); },
    validate(f, o, ws) {
      const inv = ws.inv, c = calc(inv);
      if (!inv.from.trim()) return "Add your business name.";
      if (!inv.to.trim()) return "Add the client's name.";
      if (!c.rows.length) return "Add at least one item with a rate.";
    },
    async process(files, o, ctx) {
      await YP.loadScript(V + "jspdf.umd.min.js"); await YP.loadScript(V + "jspdf.autotable.min.js");
      const inv = ctx.ws.inv, c = calc(inv, o.taxmode), cur = o.cur;
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
      const W = pdf.internal.pageSize.getWidth(), M = 40;
      const acc = o.accent, rgb = [parseInt(acc.slice(1, 3), 16), parseInt(acc.slice(3, 5), 16), parseInt(acc.slice(5, 7), 16)];
      const clean = (s) => String(s || "").replace(/₹/g, "Rs.");
      pdf.setFillColor(...rgb); pdf.rect(0, 0, W, 6, "F");
      let y = 46;
      if (inv.logo) { try { const p = pdf.getImageProperties(inv.logo); const lh = 46, lw = Math.min(160, lh * (p.width / p.height)); pdf.addImage(inv.logo, "PNG", M, y - 14, lw, lh); } catch (e) {} }
      pdf.setFont("helvetica", "bold"); pdf.setFontSize(20); pdf.setTextColor(...rgb);
      pdf.text(clean(o.title || "INVOICE"), W - M, y + 4, { align: "right" });
      pdf.setFontSize(9.5); pdf.setTextColor(90); pdf.setFont("helvetica", "normal");
      pdf.text([`Invoice no: ${clean(inv.no)}`, `Date: ${inv.date}`, inv.due ? `Due: ${inv.due}` : ""].filter(Boolean), W - M, y + 22, { align: "right", lineHeightFactor: 1.4 });
      y = Math.max(inv.logo ? y + 50 : y + 8, y + 22 + 3 * 13 + 16); // start below the invoice number / dates block
      const block = (title, name, addr, gst, extra, x) => {
        pdf.setFont("helvetica", "bold"); pdf.setFontSize(8.5); pdf.setTextColor(...rgb); pdf.text(title, x, y);
        pdf.setFontSize(11.5); pdf.setTextColor(30); pdf.text(clean(name), x, y + 16);
        pdf.setFont("helvetica", "normal"); pdf.setFontSize(9.5); pdf.setTextColor(80);
        const lines = pdf.splitTextToSize(clean(addr), 230).concat(gst ? [`GSTIN: ${clean(gst)}`] : []).concat(extra ? [clean(extra)] : []);
        pdf.text(lines, x, y + 31, { lineHeightFactor: 1.35 });
        return y + 31 + lines.length * 13;
      };
      const y1 = block("FROM", inv.from, inv.fromAddr, inv.fromGst, inv.fromContact, M);
      const y2 = block("BILL TO", inv.to, inv.toAddr, inv.toGst, "", W / 2 + 10);
      y = Math.max(y1, y2) + 14;
      const gst = o.taxmode.startsWith("gst");
      pdf.autoTable({
        startY: y, margin: { left: M, right: M },
        head: [["#", "Description", gst ? "HSN/SAC" : "", "Qty", "Rate", o.taxmode === "none" ? "" : "Tax %", "Amount"].filter((v) => v !== "")],
        body: c.rows.map((it, i) => [i + 1, clean(it.desc), gst ? clean(it.hsn) : null, String(+it.qty || 0), money(it.rate, cur, true), o.taxmode === "none" ? null : (+it.tax || 0) + "%", money(it._amt, cur, true)].filter((v) => v !== null)),
        theme: "striped", styles: { fontSize: 9.5, cellPadding: 6, textColor: [40, 40, 50] },
        headStyles: { fillColor: rgb, textColor: 255, fontStyle: "bold" },
        columnStyles: { 0: { cellWidth: 24 } },
        didParseCell: (d) => { if (d.column.index >= (gst ? 3 : 2)) d.cell.styles.halign = "right"; }
      });
      y = pdf.lastAutoTable.finalY + 16;
      const taxRows = o.taxmode === "gst-intra" ? [["CGST", c.tax / 2], ["SGST", c.tax / 2]] : o.taxmode === "gst-inter" ? [["IGST", c.tax]] : o.taxmode === "none" ? [] : [["Tax", c.tax]];
      const lines = [["Subtotal", c.sub]].concat(c.disc ? [["Discount", -c.disc]] : []).concat(taxRows).concat(c.ship ? [["Shipping / other", c.ship]] : []);
      if (y > 700) { pdf.addPage(); y = 50; }
      pdf.setFontSize(10);
      lines.forEach(([l, v]) => { pdf.setTextColor(90); pdf.text(l, W - M - 150, y); pdf.setTextColor(30); pdf.text((v < 0 ? "- " : "") + money(Math.abs(v), cur, true), W - M, y, { align: "right" }); y += 16; });
      pdf.setFillColor(...rgb); pdf.roundedRect(W - M - 170, y - 4, 170, 26, 4, 4, "F");
      pdf.setFont("helvetica", "bold"); pdf.setFontSize(12); pdf.setTextColor(255);
      pdf.text("Total", W - M - 160, y + 13); pdf.text(money(c.total, cur, true), W - M - 8, y + 13, { align: "right" });
      y += 40;
      pdf.setFont("helvetica", "normal"); pdf.setTextColor(70); pdf.setFontSize(9.5);
      if (o.words && cur === "INR") { pdf.text(pdf.splitTextToSize("Amount in words: " + words(c.total), W - M * 2), M, y); y += 22; }
      let qy = y;
      if (inv.upi.trim()) {
        const m = await qrMatrix(upiString({ upi: inv.upi, upiname: inv.from, amount: cur === "INR" ? c.total : 0, note: inv.no }), "M");
        const q = qrCanvas(m, 300, "#1F1A3D", "#ffffff", 3);
        pdf.addImage(q.toDataURL("image/png"), "PNG", W - M - 96, y, 96, 96);
        pdf.setFontSize(8.5); pdf.setTextColor(100); pdf.text(`Scan to pay via UPI\n${clean(inv.upi)}`, W - M - 48, y + 108, { align: "center" });
        qy = y + 130;
      }
      const txtW = inv.upi.trim() ? W - M * 2 - 120 : W - M * 2;
      [["Notes", inv.notes], ["Terms", inv.terms]].forEach(([l, v]) => {
        if (!String(v || "").trim()) return;
        pdf.setFont("helvetica", "bold"); pdf.setFontSize(9); pdf.setTextColor(...rgb); pdf.text(l.toUpperCase(), M, y);
        pdf.setFont("helvetica", "normal"); pdf.setTextColor(80); const t = pdf.splitTextToSize(clean(v), txtW); pdf.text(t, M, y + 13, { lineHeightFactor: 1.35 }); y += 22 + t.length * 12;
      });
      y = Math.max(y, qy) + 20;
      pdf.setFontSize(8); pdf.setTextColor(150);
      pdf.text("This is a computer-generated invoice.", W / 2, pdf.internal.pageSize.getHeight() - 24, { align: "center" });
      pdf.setProperties({ title: `Invoice ${inv.no}`, creator: "MiThinkBot" });
      // remember the business profile + next invoice number (this device only)
      const nextNo = String(inv.no).replace(/(\d+)(?!.*\d)/, (d) => String(+d + 1).padStart(d.length, "0"));
      YP.store.set(PROFILE_KEY, { from: inv.from, fromAddr: inv.fromAddr, fromGst: inv.fromGst, fromContact: inv.fromContact, upi: inv.upi, logo: inv.logo, notes: inv.notes, terms: inv.terms, nextNo });
      return { outputs: [{ name: `invoice-${String(inv.no).replace(/[^\w-]+/g, "_")}.pdf`, blob: pdf.output("blob") }], title: "Invoice ready!", summary: `Total ${money(c.total, cur)} · next invoice will be numbered ${nextNo}` };
    }
  });
})();
