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
        <div class="qr-layout"><form class="qr-fields" data-nosubmit></form>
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
  /* The visitor's country, from the time zone the browser already knows: no location request, nothing is sent.
     country: [currency, usual tax word, name of the tax number, L = US Letter paper · M = month first]. EU stands for every euro country */
  const LANDS = {
    IN: ["INR", "", "GSTIN"], US: ["USD", "sales", "Tax ID", "LM"], CA: ["CAD", "hst", "GST/HST number", "LM"], MX: ["MXN", "vat", "RFC", "L"], BR: ["BRL", "", "CNPJ or CPF"], AR: ["ARS", "vat", "CUIT"], CL: ["CLP", "vat", "RUT", "L"], CO: ["COP", "vat", "NIT", "L"], PE: ["PEN", "vat", "RUC"],
    EU: ["EUR", "vat", "VAT number"], GB: ["GBP", "vat", "VAT number"], CH: ["CHF", "vat", "VAT number"], SE: ["SEK", "vat", "VAT number"], NO: ["NOK", "vat", "VAT number"], DK: ["DKK", "vat", "VAT number"], IS: ["ISK", "vat", "VAT number"], PL: ["PLN", "vat", "VAT number"], CZ: ["CZK", "vat", "VAT number"], HU: ["HUF", "vat", "VAT number"], RO: ["RON", "vat", "VAT number"], TR: ["TRY", "vat"], UA: ["UAH", "vat"],
    AE: ["AED", "vat", "TRN"], SA: ["SAR", "vat", "VAT number"], QA: ["QAR"], KW: ["KWD"], BH: ["BHD", "vat", "VAT number"], OM: ["OMR", "vat", "VAT number"], IL: ["ILS", "vat"], JO: ["JOD"], EG: ["EGP", "vat"],
    SG: ["SGD", "gst", "GST number"], MY: ["MYR"], ID: ["IDR", "vat"], PH: ["PHP", "vat", "TIN", "LM"], TH: ["THB", "vat", "Tax ID"], VN: ["VND", "vat"], HK: ["HKD"], TW: ["TWD", "vat"], CN: ["CNY", "vat"], JP: ["JPY"], KR: ["KRW", "vat"], PK: ["PKR", "sales", "NTN"], BD: ["BDT", "vat", "BIN"], LK: ["LKR", "vat"], NP: ["NPR", "vat", "PAN / VAT number"],
    AU: ["AUD", "gst", "ABN"], NZ: ["NZD", "gst", "GST number"], ZA: ["ZAR", "vat", "VAT number"], NG: ["NGN", "vat", "TIN"], KE: ["KES", "vat", "KRA PIN"], GH: ["GHS", "vat", "TIN"], MA: ["MAD", "vat"], TZ: ["TZS", "vat", "TIN"], UG: ["UGX", "vat", "TIN"]
  };
  const EURO = "AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" ");
  /* the city part of each country's time zones, old and new spellings. Other cities in Europe count as EU, all of Australia as AU */
  const ZONES = {
    IN: "Calcutta Kolkata", US: "New_York Chicago Denver Los_Angeles Phoenix Anchorage Honolulu Detroit Boise Indianapolis Louisville Adak Juneau Sitka Nome Yakutat Metlakatla Menominee Knox Marengo Petersburg Tell_City Vevay Vincennes Winamac Monticello Beulah Center New_Salem",
    CA: "Toronto Vancouver Edmonton Winnipeg Halifax Regina St_Johns Montreal Moncton Whitehorse Yellowknife Iqaluit Inuvik Dawson Dawson_Creek Fort_Nelson Creston Cambridge_Bay Rankin_Inlet Resolute Swift_Current Glace_Bay Goose_Bay Thunder_Bay Rainy_River Nipigon Pangnirtung Atikokan Coral_Harbour Blanc-Sablon",
    MX: "Mexico_City Cancun Merida Monterrey Matamoros Chihuahua Ciudad_Juarez Ojinaga Mazatlan Bahia_Banderas Hermosillo Tijuana", BR: "Sao_Paulo Bahia Fortaleza Recife Maceio Araguaina Belem Santarem Manaus Campo_Grande Cuiaba Porto_Velho Boa_Vista Rio_Branco Eirunepe Noronha",
    AR: "Buenos_Aires Cordoba Mendoza Tucuman Salta Jujuy Catamarca La_Rioja San_Juan San_Luis Rio_Gallegos Ushuaia", CL: "Santiago Punta_Arenas Coyhaique Easter", CO: "Bogota", PE: "Lima",
    EU: "Canary Madeira Azores Ceuta Nicosia Famagusta", GB: "London Belfast Jersey Guernsey Isle_of_Man", CH: "Zurich Vaduz", SE: "Stockholm", NO: "Oslo Longyearbyen", DK: "Copenhagen Faroe Faeroe", IS: "Reykjavik", PL: "Warsaw", CZ: "Prague", HU: "Budapest", RO: "Bucharest", TR: "Istanbul", UA: "Kiev Kyiv Simferopol",
    AE: "Dubai", SA: "Riyadh", QA: "Qatar", KW: "Kuwait", BH: "Bahrain", OM: "Muscat", IL: "Jerusalem Tel_Aviv", JO: "Amman", EG: "Cairo", SG: "Singapore", MY: "Kuala_Lumpur Kuching", ID: "Jakarta Pontianak Makassar Jayapura", PH: "Manila", TH: "Bangkok", VN: "Saigon Ho_Chi_Minh", HK: "Hong_Kong", TW: "Taipei", CN: "Shanghai Urumqi", JP: "Tokyo", KR: "Seoul", PK: "Karachi", BD: "Dhaka", LK: "Colombo", NP: "Katmandu Kathmandu",
    AU: "Macquarie", NZ: "Auckland Chatham", ZA: "Johannesburg", NG: "Lagos", KE: "Nairobi", GH: "Accra", MA: "Casablanca", TZ: "Dar_es_Salaam", UG: "Kampala"
  };
  YP.place = function (zone, langs) {
    if (zone == null) try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) {}
    zone = zone || ""; langs = langs || navigator.languages || [navigator.language || ""];
    const area = zone.split("/")[0], city = zone.split("/").pop();
    let c = Object.keys(ZONES).find((k) => ZONES[k].split(" ").includes(city)) || { Australia: "AU", Europe: "EU", US: "US", Canada: "CA" }[area] || "";
    // private browsers hide the zone and answer UTC or Reykjavik: then the language decides
    if ((!c && (area === "Etc" || !zone.includes("/"))) || (c === "IS" && !langs.some((l) => /^is\b/i.test(l)))) {
      const reg = langs.map((l) => (/-([a-z]{2})\b/i.exec(l) || [])[1]).filter(Boolean).map((x) => x.toUpperCase())[0];
      c = LANDS[reg] ? reg : EURO.includes(reg) ? "EU" : "";
    }
    const [cur, tax = "", no = "Tax number", more = ""] = LANDS[c] || ["USD"];
    return { code: c, in: c === "IN", cur, tax, no, letter: more.includes("L"), mdy: more.includes("M") };
  };
  const SIGN = { INR: "₹", EUR: "€", GBP: "£", JPY: "¥", CNY: "¥", BRL: "R$", ZAR: "R ", MYR: "RM ", IDR: "Rp " }; // others show their code
  "USD CAD AUD NZD SGD HKD TWD MXN ARS CLP COP".split(" ").forEach((c) => (SIGN[c] = "$"));
  const totalWord = (ind, cur) => (ind || !SIGN[cur] ? "Total" : `Total (${cur})`); // "$" alone doesn't say whose dollars
  const DIGITS = {}, digits = (c) => { if (!(c in DIGITS)) try { DIGITS[c] = new Intl.NumberFormat("en", { style: "currency", currency: c }).resolvedOptions().maximumFractionDigits; } catch (e) { DIGITS[c] = 2; } return DIGITS[c]; };
  const curName = (c) => { try { return new Intl.DisplayNames(["en"], { type: "currency" }).of(c); } catch (e) { return c; } };
  const COMMON = [["INR", "₹ Indian Rupee"], ["USD", "$ US Dollar"], ["EUR", "€ Euro"], ["GBP", "£ Pound"], ["AED", "AED Dirham"]];
  const curList = (at) => {
    const rest = [...new Set(Object.values(LANDS).map((l) => l[0]))].filter((c) => !COMMON.some((x) => x[0] === c)).sort().map((c) => [c, `${c} ${curName(c)}`]);
    return at.in ? COMMON.concat(rest) : COMMON.slice(1).concat(COMMON.slice(0, 1), rest).sort((a, b) => (b[0] === at.cur) - (a[0] === at.cur));
  };
  /* tax words outside India; Indian GST keeps its own two modes */
  const TAXWORD = { vat: "VAT", sales: "Sales tax", gst: "GST", hst: "GST/HST" }, GST2 = [["gst-intra", "GST — same state (CGST + SGST)"], ["gst-inter", "GST — other state (IGST)"]];
  const taxList = (at) => at.in ? GST2.concat([["tax", "Generic tax / VAT"], ["none", "No tax"]])
    : [["none", "No tax"]].concat(Object.keys(TAXWORD).sort((a, b) => (b === at.tax) - (a === at.tax)).map((k) => ["tax-" + k, TAXWORD[k]]), [["tax", "Other tax"]], GST2.map(([v, l]) => [v, "India: " + l]));
  const taxLines = (mode, tax) => mode === "gst-intra" ? [["CGST", tax / 2], ["SGST", tax / 2]] : mode === "gst-inter" ? [["IGST", tax]] : mode === "none" ? [] : [[TAXWORD[mode.slice(4)] || "Tax", tax]];
  /* GSTIN, HSN and UPI belong on an invoice made in India, in rupees or with Indian GST */
  const indian = (at, o) => at.in || o.cur === "INR" || o.taxmode.startsWith("gst-");
  /* The PDF's own fonts only have Western European letters: write other Latin letters plainly (Łódź → Lodz), drop emoji, and collect letters of other scripts in `odd` */
  const WIN = /^[\n\x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]$/;
  const PLAIN = { "₹": "Rs.", "\t": " ", ł: "l", Ł: "L", đ: "d", Đ: "D", ħ: "h", Ħ: "H", ı: "i", ŋ: "n", Ŋ: "N", ŧ: "t", Ŧ: "T", ə: "e", Ə: "E", "→": "->", "−": "-", "‐": "-", "‑": "-", "′": "'", "″": '"' };
  const plain = (text, odd) => Array.from(String(text || "").normalize("NFC"), (c) => {
    if (WIN.test(c)) return c;
    if (PLAIN[c]) return PLAIN[c];
    const s = c.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    if (s && Array.from(s).every((x) => WIN.test(x))) return s;
    if (!/[\p{L}\p{N}]/u.test(c)) return "";
    if (odd) odd.add(c); return "?";
  }).join("");
  const PROFILE_KEY = "invoice-profile", GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]{3}$/i;
  const blankItem = (at) => ({ desc: "", hsn: "", qty: 1, rate: 0, tax: at.in ? 18 : 0 });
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
  function calc(inv, mode, cur) {
    const rows = inv.items.filter((it) => it.desc.trim() || +it.rate);
    let sub = 0, tax = 0;
    rows.forEach((it) => { const amt = (+it.qty || 0) * (+it.rate || 0); it._amt = amt; sub += amt; });
    const disc = inv.discType === "pct" ? (sub * (+inv.discount || 0)) / 100 : Math.min(sub, +inv.discount || 0);
    rows.forEach((it) => { const share = sub ? it._amt / sub : 0; it._tax = ((it._amt - disc * share) * (mode === "none" ? 0 : +it.tax || 0)) / 100; tax += it._tax; });
    const ship = +inv.shipping || 0, unit = 10 ** digits(cur || "INR");
    return { rows, sub, disc, tax, ship, total: Math.round((sub - disc + tax + ship) * unit) / unit };
  }
  const money = (v, cur, pdf) => (pdf && cur === "INR" ? "Rs. " : SIGN[cur] || cur + " ") + (+v || 0).toLocaleString(cur === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: digits(cur), maximumFractionDigits: digits(cur) });
  const pad = (n) => String(n).padStart(2, "0");
  const todayStr = (d = 0) => { const t = new Date(); t.setDate(t.getDate() + d); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; }; // the visitor's own date, not the UTC one
  const niceDate = (iso, at) => { const [y, m, d] = String(iso).split("-").map(Number), mon = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[m - 1]; return !d || !mon ? iso : at.mdy ? `${mon} ${d}, ${y}` : `${d} ${mon} ${y}`; };

  YP.registerTool("invoice-generator", {
    actionLabel: "Download invoice PDF", noFiles: true, optionsTitle: "Invoice settings", keepOpts: true,
    fresh(ws) { const old = ws.inv; ws.inv = null; return { no: old.no, now: () => ws.inv.no, undo: () => (ws.inv = old) }; },
    preload: () => YP.loadScript(V + "jspdf.umd.min.js").then(() => YP.loadScript(V + "jspdf.autotable.min.js")),
    mainView(ws, main) {
      const prof = ws.prof || YP.store.get(PROFILE_KEY, {});
      // an Indian business keeps its Indian form when it travels
      const at = (ws.at = ws.at || (!prof.cur && (prof.upi || GSTIN.test(prof.fromGst || "")) ? YP.place("Asia/Kolkata", []) : YP.place()));
      const first = (ws.first = at.in ? { cur: "INR", taxmode: "gst-intra", paper: "a4" } : { cur: prof.cur || at.cur, taxmode: prof.taxmode || "none", paper: prof.paper || (at.letter ? "letter" : "a4") });
      ws.form = null;
      const inv = (ws.inv = ws.inv || {
        from: prof.from || "", fromAddr: prof.fromAddr || "", fromGst: prof.fromGst || "", fromContact: prof.fromContact || "", upi: prof.upi || "", pay: prof.pay || "", logo: prof.logo || "",
        to: "", toAddr: "", toGst: "", no: prof.nextNo || "INV-001", date: todayStr(), due: todayStr(15),
        items: [blankItem(at)], discount: 0, discType: "amt", shipping: 0, notes: prof.notes || "Thank you for your business!", terms: prof.terms || "Payment due within 15 days."
      });
      const f = (k, l, ph = "", type = "text", wide) => `<div class="field"${wide ? ' style="grid-column:1/-1"' : ""}><label>${l}</label>${type === "area" ? `<textarea class="input" data-k="${k}" placeholder="${esc(ph)}" style="min-height:70px">${esc(inv[k])}</textarea>` : `<input class="input" data-k="${k}" type="${type}" placeholder="${esc(ph)}" value="${esc(inv[k])}">`}</div>`;
      const no = at.in ? "GSTIN" : "<span data-no>GSTIN</span>";
      main.innerHTML = `<div class="inv">
        <div class="inv-grid">
          <div class="card inv-card"><h3>From (you)</h3>${f("from", "Business name", "Your business")}${f("fromAddr", "Address", at.in ? "Street, City, State, PIN" : "Street, city, postal code", "area")}${f("fromGst", no + " (optional)", "22AAAAA0000A1Z5")}${f("fromContact", "Phone / email", "")}
            <div class="field"><label>Logo (optional)</label><div class="row"><input class="input" type="file" accept="image/png,image/jpeg" data-logo style="flex:1"><button class="btn btn-sm btn-ghost" type="button" data-nologo ${inv.logo ? "" : "hidden"}>Remove</button></div></div></div>
          <div class="card inv-card"><h3>Bill to</h3>${f("to", "Client name", "Client or company")}${f("toAddr", "Address", "", "area")}${f("toGst", "Client " + no + " (optional)")}
            <div class="row">${f("no", "Invoice no.")}${f("date", "Date", "", "date")}${f("due", "Due date", "", "date")}</div></div>
        </div>
        <div class="card" style="margin-top:14px"><h3>Items</h3>
          <div class="table-wrap"><table class="data inv-items"><thead><tr><th style="min-width:220px">Description</th><th data-in>HSN/SAC</th><th>Qty</th><th>Rate</th><th data-tax>Tax %</th><th style="text-align:right">Amount</th><th></th></tr></thead><tbody></tbody></table></div>
          <button class="btn btn-sm btn-soft" type="button" data-additem style="margin-top:10px">${icon("plus")} Add item</button>
          <div class="inv-bottom">
            <div>${f("notes", "Notes", "", "area")}${f("terms", "Terms", "", "area")}${f("upi", "UPI ID for a payment QR (optional)", "yourname@okbank").replace("<div", "<div data-in")}${at.in ? "" : f("pay", "How to pay (optional)", "Bank account, IBAN, PayPal or a payment link", "area").replace("<div", "<div data-out")}</div>
            <div class="inv-totals" data-totals></div>
          </div></div>
        <p class="hint" style="margin-top:10px">${at.in ? "Your business details are remembered on this device only. Use English letters in names and items — PDF fonts can't show every script." : `The currency (${curName(first.cur)}) ${prof.cur ? "is the one you used last" : "comes from your device's time zone"}. You can change it at any time. Your business details are remembered on this device only. The PDF shows Latin letters, not scripts such as Arabic or Chinese.`}</p></div>`;
      const tbody = $(".inv-items tbody", main);
      const drawItems = () => {
        tbody.innerHTML = inv.items.map((it, i) => `<tr data-i="${i}"><td><input class="input" data-f="desc" value="${esc(it.desc)}" placeholder="Item or service"></td><td data-in><input class="input" data-f="hsn" value="${esc(it.hsn)}" style="width:90px"></td><td><input class="input" data-f="qty" type="number" min="0" step="any" value="${it.qty}" style="width:70px"></td><td><input class="input" data-f="rate" type="number" min="0" step="any" value="${it.rate}" style="width:100px"></td><td data-tax><input class="input" data-f="tax" type="number" min="0" max="100" step="any" value="${it.tax}" style="width:70px"></td><td style="text-align:right" data-amt></td><td><button class="icon-btn sm" type="button" data-del aria-label="Remove item">${icon("x")}</button></td></tr>`).join("");
        totals();
      };
      /* outside India the Indian fields wait until someone bills in rupees or picks Indian GST */
      const dress = (o) => {
        if (at.in) return;
        const ind = indian(at, o), box = ws.root;
        $$("[data-in]", box).forEach((e) => (e.hidden = !ind)); $$("[data-out]", box).forEach((e) => (e.hidden = ind)); $$("[data-tax]", box).forEach((e) => (e.hidden = o.taxmode === "none"));
        $$("[data-no]", main).forEach((e, i) => (e.textContent = ind ? "GSTIN" : i ? at.no.replace("Tax n", "tax n") : at.no)); $('[data-k="fromGst"]', main).placeholder = ind ? "22AAAAA0000A1Z5" : "";
      };
      const totals = () => {
        const o = ws.form ? ui.read(ws.form) : first;
        const c = calc(inv, o.taxmode, o.cur);
        dress(o);
        $$("tr[data-i]", tbody).forEach((tr) => { const it = inv.items[+tr.dataset.i]; tr.querySelector("[data-amt]").textContent = money((+it.qty || 0) * (+it.rate || 0), o.cur); });
        $("[data-totals]", main).innerHTML = `<div><span>Subtotal</span><b>${money(c.sub, o.cur)}</b></div>
          <div><span>Discount <select class="input" data-k="discType" style="width:auto;min-height:30px;padding:2px 26px 2px 8px;font-size:.8rem"><option value="amt"${inv.discType === "amt" ? " selected" : ""}>amount</option><option value="pct"${inv.discType === "pct" ? " selected" : ""}>%</option></select></span><input class="input" data-k="discount" type="number" min="0" step="any" value="${inv.discount}" style="width:110px;min-height:34px"></div>
          ${taxLines(o.taxmode, c.tax).map(([l, v]) => `<div><span>${l}</span><b>${money(v, o.cur)}</b></div>`).join("")}
          <div><span>Shipping / other</span><input class="input" data-k="shipping" type="number" min="0" step="any" value="${inv.shipping}" style="width:110px;min-height:34px"></div>
          <div class="inv-grand"><span>${totalWord(indian(at, o), o.cur)}</span><b>${money(c.total, o.cur)}</b></div>`;
      };
      ws.invTotals = totals;
      main.addEventListener("input", (e) => {
        const k = e.target.dataset.k, fld = e.target.dataset.f;
        if (k) { inv[k] = e.target.value; if (["discount", "shipping"].includes(k)) totals(); }
        if (fld) { const i = +e.target.closest("tr").dataset.i; inv.items[i][fld] = e.target.value; totals(); }
      });
      main.addEventListener("change", (e) => { if (e.target.dataset.k === "discType") { inv.discType = e.target.value; totals(); } });
      main.addEventListener("click", (e) => {
        if (e.target.closest("[data-additem]")) { inv.items.push(blankItem(at)); drawItems(); }
        const d = e.target.closest("[data-del]"); if (d) { inv.items.splice(+d.closest("tr").dataset.i, 1); if (!inv.items.length) inv.items.push(blankItem(at)); drawItems(); }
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
    options: ({ at, first }) =>
      ui.select("cur", "Currency", curList(at), first.cur) +
      ui.select("taxmode", "Tax type", taxList(at), first.taxmode) +
      ui.input("title", "Document title", at.in ? "TAX INVOICE" : "INVOICE", 'maxlength="30"') +
      ui.color("accent", "Accent colour", "#541388") +
      (at.in ? "" : ui.select("paper", "Paper", [["a4", "A4"], ["letter", "US Letter"]], first.paper)) +
      `<div data-in>${ui.check("words", "Show amount in words (INR)", true)}</div>`,
    bind(ws, form) { form.addEventListener("input", () => ws.invTotals && ws.invTotals()); form.addEventListener("change", () => ws.invTotals && ws.invTotals()); ws.form = form; ws.invTotals(); },
    validate(f, o, ws) {
      const inv = ws.inv, c = calc(inv);
      if (!inv.from.trim()) return "Add your business name.";
      if (!inv.to.trim()) return "Add the client's name.";
      if (!c.rows.length) return "Add at least one item with a rate.";
      const odd = new Set(); [o.title, inv.no, inv.from, inv.fromAddr, inv.fromGst, inv.fromContact, inv.to, inv.toAddr, inv.toGst, inv.notes, inv.terms, indian(ws.at, o) ? "" : inv.pay].concat(...c.rows.map((it) => [it.desc, it.hsn])).forEach((t) => plain(t, odd));
      if (odd.size) return `The PDF can't show these letters: ${[...odd].slice(0, 8).join(" ")}. Please write them in English letters.`;
    },
    async process(files, o, ctx) {
      await YP.loadScript(V + "jspdf.umd.min.js"); await YP.loadScript(V + "jspdf.autotable.min.js");
      const inv = ctx.ws.inv, at = ctx.ws.at, c = calc(inv, o.taxmode, o.cur), cur = o.cur, ind = indian(at, o);
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: "pt", format: o.paper === "letter" ? "letter" : "a4", compress: true });
      const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight(), M = 40, day = (d) => (at.in ? d : niceDate(d, at));
      const acc = o.accent, rgb = [parseInt(acc.slice(1, 3), 16), parseInt(acc.slice(3, 5), 16), parseInt(acc.slice(5, 7), 16)];
      const clean = (s) => plain(s);
      pdf.setFillColor(...rgb); pdf.rect(0, 0, W, 6, "F");
      let y = 46;
      if (inv.logo) { try { const p = pdf.getImageProperties(inv.logo); const lh = 46, lw = Math.min(160, lh * (p.width / p.height)); pdf.addImage(inv.logo, "PNG", M, y - 14, lw, lh); } catch (e) {} }
      pdf.setFont("helvetica", "bold"); pdf.setFontSize(20); pdf.setTextColor(...rgb);
      pdf.text(clean(o.title || "INVOICE"), W - M, y + 4, { align: "right" });
      pdf.setFontSize(9.5); pdf.setTextColor(90); pdf.setFont("helvetica", "normal");
      pdf.text([`Invoice no: ${clean(inv.no)}`, `Date: ${day(inv.date)}`, inv.due ? `Due: ${day(inv.due)}` : ""].filter(Boolean), W - M, y + 22, { align: "right", lineHeightFactor: 1.4 });
      y = Math.max(inv.logo ? y + 50 : y + 8, y + 22 + 3 * 13 + 16); // start below the invoice number / dates block
      const block = (title, name, addr, gst, extra, x) => {
        pdf.setFont("helvetica", "bold"); pdf.setFontSize(8.5); pdf.setTextColor(...rgb); pdf.text(title, x, y);
        pdf.setFontSize(11.5); pdf.setTextColor(30); pdf.text(clean(name), x, y + 16);
        pdf.setFont("helvetica", "normal"); pdf.setFontSize(9.5); pdf.setTextColor(80);
        const lines = pdf.splitTextToSize(clean(addr), 230).concat(gst ? [`${ind ? "GSTIN" : at.no}: ${clean(gst)}`] : []).concat(extra ? [clean(extra)] : []);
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
      const lines = [["Subtotal", c.sub]].concat(c.disc ? [["Discount", -c.disc]] : []).concat(taxLines(o.taxmode, c.tax)).concat(c.ship ? [["Shipping / other", c.ship]] : []).map(([l, v]) => [l, (v < 0 ? "- " : "") + money(Math.abs(v), cur, true)]);
      if (y > H - 142) { pdf.addPage(); y = 50; }
      pdf.setFont("helvetica", "normal"); pdf.setFontSize(10);
      const wide = Math.max(150, ...lines.map(([l, v]) => pdf.getTextWidth(l) + pdf.getTextWidth(v) + 14)); // very large sums need more room
      lines.forEach(([l, v]) => { pdf.setTextColor(90); pdf.text(l, W - M - wide, y); pdf.setTextColor(30); pdf.text(v, W - M, y, { align: "right" }); y += 16; });
      pdf.setFont("helvetica", "bold"); pdf.setFontSize(12);
      const word = totalWord(ind, cur), sum = money(c.total, cur, true), bar = Math.max(170, pdf.getTextWidth(word) + pdf.getTextWidth(sum) + 32);
      pdf.setFillColor(...rgb); pdf.roundedRect(W - M - bar, y - 4, bar, 26, 4, 4, "F"); pdf.setTextColor(255);
      pdf.text(word, W - M - bar + 10, y + 13); pdf.text(sum, W - M - 8, y + 13, { align: "right" });
      y += 40;
      // what follows stays together: if it doesn't fit under the total, it goes to a new page instead of falling off this one
      const qr = ind && inv.upi.trim(), txtW = qr ? W - M * 2 - 120 : W - M * 2, inWords = o.words && cur === "INR";
      pdf.setFont("helvetica", "normal"); pdf.setFontSize(9);
      const texts = [["How to pay", ind ? "" : inv.pay], ["Notes", inv.notes], ["Terms", inv.terms]].filter(([, v]) => String(v || "").trim()).map(([l, v]) => [l, pdf.splitTextToSize(clean(v), txtW)]);
      const from = y + (inWords ? 22 : 0), textEnd = from - 18 + texts.reduce((n, [, t]) => n + 22 + t.length * 12, 0);
      const free = ind && texts.some(([, t]) => t.some((l) => pdf.getTextWidth(l) > W / 2 - M - 84)) ? 34 : 20; // long lines must stay above the line at the foot of the page
      if ((texts.length && textEnd > H - free) || (qr && from + 122 > H - 12)) { pdf.addPage(); y = 50; }
      pdf.setFont("helvetica", "normal"); pdf.setTextColor(70); pdf.setFontSize(9.5);
      if (inWords) { pdf.text(pdf.splitTextToSize("Amount in words: " + words(c.total), W - M * 2), M, y); y += 22; }
      let qy = y;
      if (qr) {
        const m = await qrMatrix(upiString({ upi: inv.upi, upiname: inv.from, amount: cur === "INR" ? c.total : 0, note: inv.no }), "M");
        const q = qrCanvas(m, 300, "#1F1A3D", "#ffffff", 3);
        pdf.addImage(q.toDataURL("image/png"), "PNG", W - M - 96, y, 96, 96);
        pdf.setFontSize(8.5); pdf.setTextColor(100); pdf.text(`Scan to pay via UPI\n${clean(inv.upi)}`, W - M - 48, y + 108, { align: "center" });
        qy = y + 130;
      }
      texts.forEach(([l, t]) => {
        pdf.setFont("helvetica", "bold"); pdf.setFontSize(9); pdf.setTextColor(...rgb); pdf.text(l.toUpperCase(), M, y);
        pdf.setFont("helvetica", "normal"); pdf.setTextColor(80);
        for (let fit; t.length; ) { // terms longer than a page run on to the next one
          fit = Math.max(1, Math.floor((H - 40 - y) / 12)); const part = t.splice(0, fit); pdf.text(part, M, y + 13, { lineHeightFactor: 1.35 }); y += part.length * 12;
          if (t.length) { pdf.addPage(); y = 40; qy = 0; }
        }
        y += 22;
      });
      y = Math.max(y, qy) + 20;
      pdf.setFontSize(8); pdf.setTextColor(150);
      if (ind) pdf.text("This is a computer-generated invoice.", W / 2, H - 24, { align: "center" });
      pdf.setProperties({ title: `Invoice ${inv.no}`, creator: "MiThinkBot" });
      // remember the business profile + next invoice number (this device only)
      const nextNo = YP.nextNo(inv.no), prof = { from: inv.from, fromAddr: inv.fromAddr, fromGst: inv.fromGst, fromContact: inv.fromContact, upi: inv.upi, pay: inv.pay, logo: inv.logo, notes: inv.notes, terms: inv.terms, nextNo, ...(at.in ? {} : { cur, taxmode: o.taxmode, paper: o.paper }) };
      YP.store.set(PROFILE_KEY, prof);
      ctx.ws.prof = JSON.stringify(YP.store.get(PROFILE_KEY, 0)) === JSON.stringify(prof) ? null : prof; // storage blocked or full: remember it while the page is open
      return { outputs: [{ name: `invoice-${String(inv.no).replace(/[^\w-]+/g, "_")}.pdf`, blob: pdf.output("blob") }], title: "Invoice ready!", summary: `Total ${money(c.total, cur)} · next invoice will be numbered ${nextNo}` };
    }
  });
})();
