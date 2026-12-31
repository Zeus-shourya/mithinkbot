/* ==========================================================================
   MiThinkBot core — helpers, theme, navigation, search, toasts, analytics, ads
   ========================================================================== */
(function () {
  "use strict";
  const YP = (window.YP = window.YP || {});
  const CFG = (YP.config = window.YP_CONFIG || {});
  const ROOT = document.body.dataset.root || "";
  YP.root = ROOT;

  /* ---------- small helpers ---------- */
  YP.$ = (s, r = document) => r.querySelector(s);
  YP.$$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  YP.h = function (tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "html") el.innerHTML = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
    return el;
  };
  YP.icon = (name, cls = "ico") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${(window.YP_ICONS || {})[name] || ""}</svg>`;
  YP.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  YP.bytes = function (n) {
    if (!isFinite(n)) return "–";
    const u = ["B", "KB", "MB", "GB"]; let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i ? n.toFixed(n < 10 ? 2 : 1) : n) + " " + u[i];
  };
  YP.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  YP.nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  /* number → text as Excel shows it (needs SheetJS). SheetJS can't read Indian grouping (#,##,##0): format with #,##0, then move the commas. An unknown format shows the plain value */
  const INDIAN = /#+(,##)+,##0/, lakh = (d) => d.replace(/,/g, "").replace(/(\d)(?=(\d\d)+\d$)/g, "$1,");
  /* Excel shows numbers of 12 or more digits as 9.19877E+11 unless the cell has a format: this gives the format, or null when none is needed */
  YP.longFormat = (n) => { const m = /^-?(\d{12,})(?:\.(\d+))?$/.exec(String(n)); return m ? "0" + (m[2] ? "." + "0".repeat(m[2].length) : "") : null; };
  YP.isIndianFormat = (f) => INDIAN.test(f || "");
  YP.numText = (f, v) => {
    const S = window.XLSX.SSF;
    try { return YP.isIndianFormat(f) ? S.format(f.replace(new RegExp(INDIAN, "g"), "#,##0"), v).replace(/\d[\d,]*/, lakh) : S.format(f, v); } catch (e) { return S.format("General", v); }
  };
  YP.baseName = (name) => name.replace(/\.[^.]+$/, "");
  YP.ext = (name) => (name.match(/\.([^.]+)$/) || [, ""])[1].toLowerCase();

  /* load a script once; resolves when ready */
  const loaded = {};
  YP.loadScript = function (src) {
    const url = /^(https?:|\/|\.)/.test(src) ? src : ROOT + src; // already-relative paths ("../x") are used as-is
    if (!loaded[url]) {
      loaded[url] = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = url; s.async = true;
        s.onload = () => resolve();
        s.onerror = () => { delete loaded[url]; reject(new Error("Could not load " + src + ". Check your connection and try again.")); };
        document.head.appendChild(s);
      });
    }
    return loaded[url];
  };
  YP.loadCSS = function (href) {
    const url = /^(https?:|\/|\.)/.test(href) ? href : ROOT + href;
    if (document.querySelector(`link[href="${url}"]`)) return;
    document.head.appendChild(YP.h("link", { rel: "stylesheet", href: url }));
  };

  /* download a Blob */
  YP.download = function (blob, name) {
    const url = URL.createObjectURL(blob);
    const a = YP.h("a", { href: url, download: name, style: { display: "none" } });
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  };

  /* ---------- toasts ---------- */
  YP.toast = function (msg, type = "info", ms = 4200) {
    let box = document.getElementById("toasts");
    if (!box) { box = YP.h("div", { class: "toasts", id: "toasts", "aria-live": "polite" }); document.body.appendChild(box); }
    const ic = type === "err" ? "info" : type === "ok" ? "check" : "sparkles";
    const t = YP.h("div", { class: "toast " + type, role: type === "err" ? "alert" : "status", html: YP.icon(ic) + "<span>" + YP.esc(msg) + "</span>" });
    box.appendChild(t);
    setTimeout(() => { t.style.transition = "opacity .3s, transform .3s"; t.style.opacity = "0"; t.style.transform = "translateY(8px)"; setTimeout(() => t.remove(), 300); }, ms);
  };

  /* ---------- storage (safe) ---------- */
  YP.store = {
    get(k, d) { try { const v = localStorage.getItem("yp-" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("yp-" + k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem("yp-" + k); } catch (e) {} }
  };

  /* ---------- theme ---------- */
  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("yp-theme", t); } catch (e) {}
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = t === "dark" ? "#0F0C22" : "#541388";
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-theme-toggle]")) {
      const cur = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(cur);
      YP.track("theme_toggle", { theme: cur });
    }
  });

  /* ---------- header: scroll state, mega menu, drawer ---------- */
  const header = YP.$(".site-header");
  const onScroll = () => header && header.classList.toggle("scrolled", window.scrollY > 8);
  window.addEventListener("scroll", onScroll, { passive: true }); onScroll();

  YP.$$(".nav-dd").forEach((dd) => {
    const btn = dd.querySelector("button");
    let t;
    const open = (v) => { dd.classList.toggle("open", v); btn.setAttribute("aria-expanded", v); };
    let at = 0; // a mouse click right after hover opened the menu must not close it again
    btn.addEventListener("click", () => { if (Date.now() - at > 500) open(!dd.classList.contains("open")); });
    dd.addEventListener("mouseenter", () => { clearTimeout(t); if (!dd.classList.contains("open")) at = Date.now(); open(true); });
    dd.addEventListener("mouseleave", () => { t = setTimeout(() => open(false), 180); });
    document.addEventListener("click", (e) => { if (!dd.contains(e.target)) open(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") open(false); });
  });

  const drawer = YP.$("#drawer");
  if (drawer) {
    const setD = (v) => { drawer.classList.toggle("open", v); drawer.setAttribute("aria-hidden", !v); document.body.style.overflow = v ? "hidden" : ""; };
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-drawer-open]")) setD(true);
      else if (e.target.closest("[data-drawer-close]")) setD(false);
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") setD(false); });
  }

  /* ---------- search ---------- */
  const TOOLS = window.YP_TOOLS || [];
  const SYN = {
    shrink: "compress", reduce: "compress", smaller: "compress", size: "compress resize", combine: "merge", join: "merge",
    separate: "split", extract: "split ocr", cut: "crop split", sign: "edit", signature: "edit", annotate: "edit", write: "edit",
    password: "protect unlock", encrypt: "protect", decrypt: "unlock", doc: "word", docx: "word", xls: "excel", xlsx: "excel",
    sheet: "excel", spreadsheet: "excel", photo: "image jpg", picture: "image jpg", text: "ocr word", scan: "ocr jpg",
    ppt: "powerpoint", pptx: "powerpoint", slides: "powerpoint", presentation: "powerpoint", csv: "csv excel", gst: "invoice quotation",
    po: "purchase", payslip: "salary", hra: "rent", bill: "invoice receipt", letter: "letterhead", estimate: "quotation", rupees: "amount", cheque: "amount", caps: "case", uppercase: "case", lowercase: "case",
    unzip: "extractor zip", archive: "zip", rar: "zip", rename: "renamer", hash: "checksum", md5: "checksum", sha256: "checksum", blackout: "redact", hide: "redact", corrupt: "repair", damaged: "repair", broken: "repair",
    difference: "compare", diff: "compare", changes: "compare", duplicates: "duplicate", formula: "formula", vlookup: "formula", attested: "attested", label: "barcode", index: "contents", toc: "contents", black: "grayscale", gray: "grayscale", grey: "grayscale",
    searchable: "searchable", webpage: "html", website: "html", md: "markdown", tif: "tiff", vector: "svg", certificate: "certificate", transparent: "background", bg: "background", cutout: "background", id: "passport", visa: "passport", number: "page numbers",
    stamp: "watermark", logo: "watermark", turn: "rotate", jpeg: "jpg", webp: "image compress", heic: "jpg"
  };
  // one-word searches where one tool is the usual meaning
  const PIN = { password: "protect-pdf", merge: "merge-pdf", split: "split-pdf", compress: "compress-pdf", compare: "compare-pdf", crop: "image-cropper", metadata: "edit-pdf-metadata", invoice: "invoice-generator" };
  YP.searchTools = function (q) {
    q = (q || "").toLowerCase().trim();
    if (!q) return TOOLS.slice(0, 8);
    // original words, then synonyms; the first synonym listed is the preferred tool (small bonus)
    const prefer = q.split(/\s+/).map((w) => (SYN[w] || "").split(" ")[0]).filter(Boolean);
    const words = q.split(/\s+/).flatMap((w) => [w].concat((SYN[w] || "").split(" ").filter(Boolean)));
    return TOOLS.map((t) => {
      const name = t.name.toLowerCase(), hay = (t.name + " " + t.short + " " + t.cats.join(" ") + " " + (t.kw || "")).toLowerCase();
      let s = 0;
      if (name === q) s += 100;
      if (PIN[q] === t.slug) s += 200;
      if (name.startsWith(q)) s += 40;
      if (name.includes(q)) s += 25;
      words.forEach((w) => {
        const re = new RegExp("\\b" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
        if (re.test(name)) s += 10; else if (re.test(hay)) s += 3;
      });
      prefer.forEach((p) => { if (t.slug.startsWith(p) || name.startsWith(p)) s += 4; });
      return { t, s };
    }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.t);
  };
  /* ---------- Ask MiThinkBot: plain-language requests → tool + pre-filled settings ---------- */
  const EXAMS = { ssc: "ssc", upsc: "upsc", ibps: "ibps", sbi: "sbi", neet: "neet", jee: "jee", rrb: "rrb", railway: "rrb", cuet: "cuet" };
  const COUNTRY = { india: "in-pass", indian: "in-pass", us: "us", usa: "us", america: "us", uk: "uk", britain: "uk", canada: "ca", australia: "au", schengen: "eu", europe: "eu", china: "cn", oci: "in-visa", visa: "in-visa" };
  const FMT = { pdf: "pdf", word: "word", docx: "word", doc: "word", excel: "excel", xlsx: "excel", xls: "excel", sheet: "excel", spreadsheet: "excel", jpg: "jpg", jpeg: "jpg", png: "png", webp: "webp", heic: "heic", text: "text", txt: "text", image: "jpg", images: "jpg", photo: "jpg", photos: "jpg", picture: "jpg", pictures: "jpg",
    powerpoint: "ppt", ppt: "ppt", pptx: "ppt", slides: "ppt", presentation: "ppt", csv: "csv", json: "json", html: "html", webpage: "html", markdown: "md", md: "md", svg: "svg", tiff: "tiff", tif: "tiff", words: "words", booklet: "booklet", grayscale: "gray", greyscale: "gray" };
  const PAIR = { "png>pdf": "png-to-pdf", "jpg>webp": "image-converter", "png>webp": "image-converter", "webp>jpg": "image-converter", "webp>png": "image-converter", "pdf>ppt": "pdf-to-powerpoint", "ppt>text": "powerpoint-to-text", "ppt>jpg": "", "ppt>pdf": "", "md>pdf": "markdown-to-pdf", "word>md": "word-to-markdown", "pdf>booklet": "pdf-booklet-maker", "pdf>gray": "grayscale-pdf", "jpg>text": "ocr-image-to-text", "png>text": "ocr-image-to-text" };
  /* "merge / split / compress / compare" + file type */
  const VERB = [[/\b(merge|combine|join|append)\b/, "merge", { pdf: "merge-pdf", word: "merge-word", excel: "merge-excel", ppt: "merge-powerpoint" }], [/\b(split|separate|divide)\b/, "split", { pdf: "split-pdf", word: "split-word", excel: "split-excel", ppt: "split-powerpoint" }],
    [/\b(compress|shrink|reduce|smaller)\b/, "compress", { pdf: "compress-pdf", word: "compress-word", ppt: "compress-powerpoint", jpg: "image-compressor", png: "image-compressor" }], [/\b(compare|difference|differences|diff|changed?)\b/, "compare", { pdf: "compare-pdf", word: "compare-word", excel: "compare-excel" }]];
  YP.intent = function (q) {
    q = (q || "").toLowerCase().trim();
    if (q.length < 3) return null;
    const has = (re) => re.test(q);
    const find = (slug) => TOOLS.find((t) => t.slug === slug);
    const out = (slug, params, label) => (find(slug) ? { slug, params: params || {}, label, tool: find(slug) } : null);
    const word = (k) => new RegExp("\\b" + k + "\\b").test(q);
    const exam = Object.keys(EXAMS).find(word);
    if (exam) {
      const kind = has(/sign/) ? "sign" : has(/thumb/) ? "thumb" : "photo";
      return out("exam-photo-resizer", { preset: EXAMS[exam], kind }, `${exam.toUpperCase()} ${kind === "sign" ? "signature" : kind === "thumb" ? "thumb impression" : "photo"} — exact size & KB`);
    }
    const size = q.match(/(\d+(?:\.\d+)?)\s*(kb|mb|k\b)/);
    if (size) {
      const kb = Math.round(parseFloat(size[1]) * (size[2] === "mb" ? 1024 : 1));
      if (has(/\bwords?\b|docx?\b/)) return out("compress-word", {}, "Compress Word file");
      if (has(/power ?point|pptx?\b|presentation/)) return out("compress-powerpoint", {}, "Compress PowerPoint");
      if (has(/pdf/)) return out("compress-pdf", { level: "target", target: kb }, "Compress PDF to under " + (kb >= 1024 ? (kb / 1024).toFixed(kb % 1024 ? 1 : 0) + " MB" : kb + " KB"));
      return out("compress-image-to-kb", { kb }, `Resize photo to ${kb} KB`);
    }
    if (has(/passport|visa photo|id photo/)) {
      const c = Object.keys(COUNTRY).find(word);
      return out("passport-photo-maker", c ? { size: COUNTRY[c] } : {}, "Passport photo" + (c ? " — " + c[0].toUpperCase() + c.slice(1) : ""));
    }
    const m = q.match(/\b(\w+)\s+(?:to|into|2|->|→)\s+(\w+)/);
    if (m && FMT[m[1]] && FMT[m[2]]) {
      const a = FMT[m[1]], b = FMT[m[2]], slug = PAIR[a + ">" + b] ?? `${a}-to-${b}`;
      if (slug && find(slug)) return out(slug, slug === "image-converter" ? { fmt: FMT[m[2]] } : {}, find(slug).name);
    }
    const types = q.match(/\w+/g).map((w) => FMT[w]).filter(Boolean);
    for (const [re, , map] of VERB) if (re.test(q)) { const t = types.find((x) => map[x]); if (t) return out(map[t], {}, find(map[t]).name); }
    const amt = q.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(?:rs|rupees|₹)?\s*(?:in|to|into)\s+words?/);
    if (amt) return out("amount-to-words", { amt: amt[1] }, `Write ₹${(+amt[1]).toLocaleString("en-IN")} in words`);
    const isPdf = has(/pdf/), isX = has(/excel|xlsx?|sheet|csv|rows?|columns?/);
    const rules = [
      [/(read|scan|check|decode|open)\b.*\bqr\b|\bqr\b.*\b(scan|read|scanner|reader)/, "qr-code-scanner"], [/barcode/, "barcode-generator"], [/searchable|\bocr\b.*pdf|pdf.*\bocr\b|scanned pdf/, "searchable-pdf"],
      [/redact|black ?out|hide\b.*(text|details?|info|numbers?|names?)|aadhaar.*(hide|mask)|mask/, "redact-pdf"], [/repair|corrupt|damaged|broken|(not|won.?t) open/, "repair-pdf"], [/flatten/, "flatten-pdf"], [/gr[ae]y ?scale|black (and|&) white/, "grayscale-pdf"],
      [/blank pages?|empty pages?/, "remove-blank-pages"], [/booklet/, "pdf-booklet-maker"], [/\bcrop\b|trim/, isPdf ? "crop-pdf" : "image-cropper"], [/margin/, "pdf-margin-adjuster"], [/header|footer/, "pdf-header-footer"], [/bates/, "bates-numbering"], [/contents|\btoc\b/, "pdf-table-of-contents"],
      [/(\d+|two|four|multiple) pages? (on|per|in) (one|a|each|1)|pages per sheet|n-?up/, "n-up-pdf"], [/page size|\ba4\b.*\bsize\b|to a[345]\b/, "change-pdf-page-size"], [/long (image|picture|screenshot)/, "pdf-to-long-image"],
      [/(extract|save|get).*(images?|pictures?|photos?).*(ppt|power|slides|presentation)/, "extract-images-from-powerpoint"], [/(extract|save|get).*(images?|pictures?|photos?)/, "extract-images-from-pdf"], [/slide order|reorder slides|(move|delete|rearrange).*slides?/, "powerpoint-slide-reorder"],
      [/formula|vlookup|sumif|xlookup|countif/, "excel-formula-generator"], [/duplicate|repeated/, has(/file|folder|photo/) ? "duplicate-file-finder" : isX ? "remove-duplicate-rows" : "remove-duplicate-lines"], [/clean.*(data|excel|sheet)|messy/, "excel-data-cleaner"], [/(merge|join|combine).*columns?/, "excel-column-merger"],
      [/quotation|quote|estimate/, "quotation-maker"], [/purchase order|\bpo\b/, "purchase-order-maker"], [/challan/, "delivery-challan-maker"], [/proforma/, "proforma-invoice-maker"], [/salary|pay ?slip/, "salary-slip-maker"], [/rent|\bhra\b/, "rent-receipt-maker"], [/receipt/, "payment-receipt-maker"],
      [/debit note/, "debit-note-maker"], [/credit note/, "credit-note-maker"], [/work order/, "work-order-maker"], [/letter ?head/, "letterhead-maker"], [/certificate/, "certificate-maker"], [/attendance/, "attendance-sheet-maker"], [/\bid ?cards?\b|identity card/, "id-card-maker"], [/expense/, "expense-sheet-maker"], [/checklist/, "document-checklist-maker"], [/attest/, "self-attested-document"],
      [/amount.*words?|rupees.*words?|in words/, "amount-to-words"], [/count.*pages?|pages? count/, "word-page-counter"], [/(count|how many).*(words?|characters?|letters?)|(word|character|letter) count/, "word-counter"], [/upper ?case|lower ?case|title case|capital letters?|caps lock/, "text-case-converter"], [/find (and|&) replace|replace (text|words?)/, "find-and-replace"],
      [/(password|lock|protect|encrypt).*zip|zip.*(password|lock|protect|encrypt)/, "password-protected-zip"], [/unzip|(open|extract).*zip/, "zip-extractor"], [/\bzip\b/, "zip-creator"], [/rename/, "batch-file-renamer"], [/extension/, "file-extension-changer"], [/checksum|\bmd5\b|\bsha-?\d+|\bhash\b/, "file-checksum-generator"], [/(what|which|unknown).*(file|format)|file type/, "file-type-identifier"], [/file size|folder size|kb to mb|mb to gb/, "file-size-calculator"],
      [/\bscan|camera|scanner/, "document-scanner"], [/resume|\bcv\b|biodata/, "resume-builder"], [/invoice|\bbill\b/, "invoice-generator"], [/\bqr\b|upi/, "qr-code-generator"],
      [/signature|e-?sign/, isPdf ? "edit-pdf" : "signature-maker"], [/heic|iphone/, "heic-to-jpg"], [/background|\bbg\b|cut ?out/, isPdf ? "pdf-background-changer" : "background-remover"],
      [/exif|location|gps|metadata|author/, isPdf ? "edit-pdf-metadata" : has(/word|excel|docx|xlsx|pptx?|power|document|office/) ? "document-metadata-remover" : "remove-exif"], [/reorder|organi[sz]e|rearrange/, "organize-pdf"], [/delete pages?|remove pages?/, "delete-pdf-pages"],
      [/password|lock|encrypt/, has(/remove|unlock|open|forgot/) ? "unlock-pdf" : "protect-pdf"], [/\bocr\b|extract text|copy text/, "ocr-image-to-text"]];
    for (const [re, slug] of rules) if (re.test(q) && find(slug)) return out(slug, {}, find(slug).name);
    return null;
  };
  YP.intentUrl = (it) => ROOT + it.slug + "/" + (Object.keys(it.params).length ? "?" + Object.entries(it.params).map(([k, v]) => "o_" + k + "=" + encodeURIComponent(v)).join("&") : "");
  function resultItem(t, i) {
    return `<a class="sr-item cat-${t.primary}${i === 0 ? " active" : ""}" role="option" href="${ROOT}${t.slug}/"><span class="mini-ico">${YP.icon(t.icon)}</span><span><b>${YP.esc(t.name)}</b><small>${YP.esc(t.short)}</small></span></a>`;
  }
  function intentItem(it) {
    return `<a class="sr-item intent cat-${it.tool.primary} active" role="option" href="${YP.intentUrl(it)}"><span class="mini-ico">${YP.icon(it.tool.icon)}</span><span><b>${YP.esc(it.label)}</b><small>MiThinkBot opens ${YP.esc(it.tool.name)} with this set up</small></span><span class="intent-tag">Do it</span></a>`;
  }
  function bindSearch(input, list, onPick) {
    let items = [], idx = 0, intent = null;
    const draw = () => {
      intent = YP.intent(input.value);
      items = YP.searchTools(input.value);
      if (intent) items = items.filter((t) => t.slug !== intent.slug);
      items = items.slice(0, 8);
      idx = 0;
      const rows = (intent ? intentItem(intent) : "") + items.map((t, i) => resultItem(t, intent ? i + 1 : i)).join("");
      list.innerHTML = rows || `<div class="sr-empty">Hmm, I don't have a tool for “${YP.esc(input.value)}” yet. <a href="${ROOT}suggest/">Suggest it</a>, or try “compress pdf”, “jpg to pdf” or “passport photo”.</div>`;
      list.hidden = false; input.setAttribute("aria-expanded", "true");
    };
    const total = () => items.length + (intent ? 1 : 0);
    const mark = () => YP.$$(".sr-item", list).forEach((el, i) => el.classList.toggle("active", i === idx));
    input.addEventListener("input", draw);
    input.addEventListener("focus", draw);
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { idx = Math.min(idx + 1, total() - 1); mark(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { idx = Math.max(idx - 1, 0); mark(); e.preventDefault(); }
      else if (e.key === "Enter" && total()) {
        e.preventDefault();
        if (intent && idx === 0) { YP.track("ask_bot", { q: input.value, pick: intent.slug }); location.href = YP.intentUrl(intent); return; }
        const t = items[intent ? idx - 1 : idx];
        if (!t) return;
        YP.track("search", { q: input.value, pick: t.slug }); location.href = ROOT + t.slug + "/";
      }
      else if (e.key === "Escape") { list.hidden = true; input.blur(); onPick && onPick(); }
    });
    return draw;
  }
  /* typing suggestions in the mascot's speech bubble */
  const typed = YP.$("[data-bot-typed]");
  if (typed && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const lines = ["I can compress your PDF to 200 KB", "Need a quotation with GST?", "Merge Excel files into one sheet?", "Black out private details in a PDF?", "Need an SSC signature in 10–20 KB?", "Turn these photos into one PDF?", "Scan notes with your camera", "Make a GST invoice in 1 minute", "Remove a background — on your device", "Convert PDF to Word for you"];
    let li = 0, ci = typed.textContent.length, del = false;
    const step = () => {
      const L = lines[li];
      if (!del) { ci++; if (ci > L.length) { del = true; return setTimeout(step, 1800); } }
      else { ci--; if (ci === 0) { del = false; li = (li + 1) % lines.length; } }
      typed.textContent = L.slice(0, ci);
      setTimeout(step, del ? 22 : 48);
    };
    setTimeout(() => { del = true; step(); }, 2200);
  }
  const heroBox = YP.$("[data-hero-search]");
  if (heroBox) {
    const input = YP.$("input", heroBox), list = YP.$(".search-results", heroBox);
    bindSearch(input, list);
    document.addEventListener("click", (e) => { if (!heroBox.contains(e.target)) { list.hidden = true; input.setAttribute("aria-expanded", "false"); } });
    const q = new URLSearchParams(location.search).get("q");
    if (q) { input.value = q; setTimeout(() => input.focus(), 50); }
  }
  /* command palette (header search button and "/" key) */
  let palette;
  function openPalette() {
    if (heroBox && window.scrollY < 300) { YP.$("input", heroBox).focus(); return; }
    if (!palette) {
      palette = YP.h("div", { class: "palette", role: "dialog", "aria-modal": "true", "aria-label": "Search tools" });
      palette.innerHTML = `<div class="modal-bg"></div><div class="palette-card"><div class="palette-input">${YP.icon("search")}<input type="search" placeholder="Search ${TOOLS.length} tools…" aria-label="Search tools" role="combobox" aria-expanded="true"><kbd>Esc</kbd></div><div class="palette-list" role="listbox"></div></div>`;
      document.body.appendChild(palette);
      const close = () => palette.classList.remove("open");
      palette.querySelector(".modal-bg").addEventListener("click", close);
      palette._draw = bindSearch(YP.$("input", palette), YP.$(".palette-list", palette), close);
      palette.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    }
    palette.classList.add("open");
    const inp = YP.$("input", palette); inp.value = ""; palette._draw(); setTimeout(() => inp.focus(), 20);
  }
  YP.openSearch = openPalette;
  document.addEventListener("click", (e) => { if (e.target.closest("[data-search-open]")) openPalette(); });
  document.addEventListener("keydown", (e) => {
    const tag = (document.activeElement || {}).tagName;
    if ((e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(tag) && !document.activeElement.isContentEditable) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
      e.preventDefault(); openPalette();
    }
  });

  /* ---------- category tabs on home ---------- */
  const grid = YP.$("#tool-grid");
  if (grid) {
    YP.$$(".cat-tab").forEach((tab) => tab.addEventListener("click", () => {
      YP.$$(".cat-tab").forEach((t) => t.setAttribute("aria-selected", t === tab));
      const c = tab.dataset.cat;
      YP.$$(".tool-card", grid).forEach((card, i) => {
        const show = c === "all" || card.dataset.cats.split(" ").includes(c);
        card.classList.toggle("is-hidden", !show);
        if (show) { card.style.animation = "none"; card.offsetHeight; card.style.animation = `pop .35s ${Math.min(i, 12) * 0.02}s var(--ease) both`; }
      });
      YP.track("category_filter", { cat: c });
    }));
  }
  /* all-tools page: filter as you type */
  const atq = YP.$("[data-at-search]");
  if (atq) atq.addEventListener("input", () => {
    const w = atq.value.toLowerCase().split(/\s+/).filter(Boolean); let any = false;
    YP.$$(".at-sec").forEach((s) => { let n = 0; YP.$$(".at-item", s).forEach((a) => { const ok = w.every((x) => a.textContent.toLowerCase().includes(x)); a.hidden = !ok; if (ok) n++; }); s.hidden = !n; any = any || n; });
    YP.$("[data-at-none]").hidden = !!any;
  });
  /* spotlight hover on cards */
  document.addEventListener("pointermove", (e) => {
    const card = e.target.closest && e.target.closest(".tool-card");
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", ((e.clientX - r.left) / r.width) * 100 + "%");
    card.style.setProperty("--my", ((e.clientY - r.top) / r.height) * 100 + "%");
  }, { passive: true });

  /* ---------- reveal on scroll ---------- */
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((ents) => ents.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } }), { rootMargin: "0px 0px -8% 0px" });
    YP.$$(".reveal").forEach((el) => io.observe(el));
  } else YP.$$(".reveal").forEach((el) => el.classList.add("in"));

  /* ---------- analytics ---------- */
  window.dataLayer = window.dataLayer || [];
  const A = CFG.ANALYTICS || {};
  if (A.GTM_ID) {
    window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
    YP.loadScript("https://www.googletagmanager.com/gtm.js?id=" + encodeURIComponent(A.GTM_ID)).catch(() => {});
  }
  /* Visits are counted on the real site only (never on localhost, in tests or on /admin/ and /dev/).
     Addresses go to Google without their "?..." part, except utm_* labels: it can hold text people typed. */
  const GA_OK = !!A.GA4_ID && location.hostname === (A.HOST || "mithinkbot.com") && !/^\/(admin|dev)\//.test(location.pathname);
  YP.cleanUrl = function (url) {
    try {
      const u = new URL(url), keep = new URLSearchParams();
      u.searchParams.forEach((v, k) => { if (/^utm_(source|medium|campaign|content)$/.test(k)) keep.set(k, v); });
      const q = keep.toString();
      return u.origin + u.pathname + (q ? "?" + q : "");
    } catch (e) { return ""; }
  };
  let gaOn = false;
  function startAnalytics() {
    if (gaOn || !GA_OK) return;
    gaOn = true;
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    window.gtag("js", new Date());
    window.gtag("config", A.GA4_ID, {
      page_location: YP.cleanUrl(location.href), page_referrer: document.referrer ? YP.cleanUrl(document.referrer) : "",
      allow_google_signals: false, allow_ad_personalization_signals: false
    });
    YP.loadScript("https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(A.GA4_ID)).catch(() => {});
  }
  YP.track = function (event, props = {}) {
    try {
      const safe = Object.assign({}, props); delete safe.q; // what people type stays here
      window.dataLayer.push(Object.assign({ event: "yp_" + event }, safe));
      if (gaOn && YP.cookies.allowed()) window.gtag("event", event, safe);
    } catch (e) {}
  };

  /* ---------- cookie choice ----------
     "yes" / "no" is what the visitor chose. Before a choice: off in Europe and for browsers that send
     "do not sell or share" (GPC), on elsewhere. "Turn off" also deletes the cookies that were set. */
  const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { return ""; } })();
  const ASK_FIRST = /^(Europe\/|Arctic\/|Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)|Asia\/(Nicosia|Famagusta))/.test(zone);
  YP.cookies = {
    choice: () => YP.store.get("cookies", null),
    allowed() { const c = this.choice(); return c === "yes" || (c !== "no" && !ASK_FIRST && !navigator.globalPrivacyControl); },
    set(v) {
      YP.store.set("cookies", v);
      if (A.GA4_ID) window["ga-disable-" + A.GA4_ID] = v !== "yes";
      if (v === "yes") { startAnalytics(); if (gaOn) window.gtag("consent", "update", { analytics_storage: "granted" }); }
      else {
        if (gaOn) window.gtag("consent", "update", { analytics_storage: "denied" });
        document.cookie.split(";").map((c) => c.split("=")[0].trim()).filter((n) => /^_ga/.test(n)).forEach((n) =>
          ["", "; domain=" + location.hostname, "; domain=." + location.hostname].forEach((d) => { document.cookie = n + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/" + d; }));
      }
    },
    open() {
      YP.$(".cookie-bar")?.remove();
      const on = this.allowed(), first = !this.choice() && ASK_FIRST;
      const bar = YP.h("section", { class: "cookie-bar", role: "region", "aria-label": "Cookie choice" });
      bar.innerHTML = `<h2>Cookies</h2><p>${first ? "May we use Google Analytics cookies to count visits?" : "We use Google Analytics cookies to count visits and see which tools help."} Your files never leave your device. <a href="${ROOT}privacy/#cookies">Read more</a></p>
        ${this.choice() ? `<p class="cookie-now">Right now visit counting is <b>${on ? "on" : "off"}</b>.</p>` : ""}
        <div class="row"><button class="btn btn-sm${first ? "" : " btn-primary"}" type="button" data-c="yes">${first ? "Accept" : "OK"}</button><button class="btn btn-sm" type="button" data-c="no">${first ? "Reject" : "Turn off"}</button></div>`;
      bar.addEventListener("click", (e) => {
        const c = e.target.closest("[data-c]"); if (!c) return;
        this.set(c.dataset.c); bar.remove(); YP.toast(c.dataset.c === "yes" ? "Thanks! Visit counting is on." : "Done. Visit counting is off.", "ok");
      });
      document.body.appendChild(bar);
      return bar;
    }
  };
  if (GA_OK) {
    if (YP.cookies.allowed()) startAnalytics();
    if (!YP.cookies.choice() && !navigator.globalPrivacyControl) YP.cookies.open();
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-cookie-settings]")) { const b = YP.cookies.open(); b.querySelector("button").focus(); } });

  /* ---------- small safety helpers ---------- */
  // the login and admin pages never show inside another website's page (stops fake "click here" overlays)
  if (/^(account|admin)$/.test(document.body.dataset.page) && window.top !== window.self) {
    let same = false; try { same = window.top.location.host === location.host; } catch (e) {}
    if (!same) document.body.dataset.page = "", document.body.innerHTML = '<p style="padding:24px"><a href="https://mithinkbot.com/account/" target="_blank" rel="noopener">Open MiThinkBot to log in</a></p>';
  }
  document.addEventListener("submit", (e) => { if (e.target.matches("[data-nosubmit]")) e.preventDefault(); });
  document.addEventListener("input", (e) => { if (e.target.matches("input[data-unit]") && e.target.nextElementSibling) e.target.nextElementSibling.value = e.target.value + e.target.dataset.unit; }, true);
  const fonts = document.getElementById("yp-fonts"); if (fonts) fonts.rel = "stylesheet";

  /* ---------- ads ---------- */
  YP.renderAds = function () {
    const ads = CFG.ADS || {};
    if (!ads.ENABLED || !ads.ADSENSE_CLIENT) return;
    const slots = YP.$$(".ad-slot[data-ad]");
    if (!slots.length) return;
    YP.loadScript("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + encodeURIComponent(ads.ADSENSE_CLIENT)).catch(() => {});
    slots.forEach((slot) => {
      const id = (ads.SLOTS || {})[slot.dataset.ad];
      if (!id || slot.classList.contains("on")) return;
      slot.classList.add("on");
      slot.innerHTML = `<ins class="adsbygoogle" style="display:block" data-ad-client="${YP.esc(ads.ADSENSE_CLIENT)}" data-ad-slot="${YP.esc(id)}" data-ad-format="auto" data-full-width-responsive="true"></ins>`;
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    });
  };

  /* ---------- newsletter (footer) ---------- */
  document.addEventListener("submit", async (e) => {
    const form = e.target.closest("[data-newsletter]");
    if (!form) return;
    e.preventDefault();
    const email = form.email.value.trim();
    const btn = form.querySelector("button"); btn.disabled = true;
    try {
      await YP.api("newsletter", { email, page: location.pathname });
      YP.toast("You're on the list — thanks!", "ok"); form.reset();
      YP.track("newsletter_signup");
    } catch (err) { YP.toast(err.message || "Could not subscribe right now.", "err"); }
    btn.disabled = false;
  });

  document.addEventListener("DOMContentLoaded", () => setTimeout(() => YP.renderAds && YP.renderAds(), 50));

  /* ---------- speed: offline-capable cache (live site only) + hover prefetch for browsers without speculation rules ---------- */
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", () => navigator.serviceWorker.register(ROOT + "sw.js").catch(() => {}));
  }
  if (!(HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules"))) {
    const done = new Set();
    document.addEventListener("pointerover", (e) => {
      const a = e.target.closest && e.target.closest("a[href]");
      if (!a || a.origin !== location.origin || done.has(a.href) || a.href.includes("#")) return;
      done.add(a.href);
      document.head.appendChild(YP.h("link", { rel: "prefetch", href: a.href }));
    }, { passive: true });
  }

  /* ======================================================================
     Hand-off between tools (IndexedDB; never leaves the device)
     ====================================================================== */
  const handoff = (YP.handoff = {
    db() {
      return new Promise((res, rej) => {
        const r = indexedDB.open("yopdfs", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("handoff");
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
    },
    async put(files) {
      const db = await handoff.db();
      await new Promise((res, rej) => { const tx = db.transaction("handoff", "readwrite"); tx.objectStore("handoff").put(files.map((f) => ({ name: f.name, type: f.blob.type, blob: f.blob })), "files"); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    },
    async take() {
      const db = await handoff.db();
      return new Promise((res) => {
        const tx = db.transaction("handoff", "readwrite"), st = tx.objectStore("handoff");
        const g = st.get("files");
        g.onsuccess = () => { st.delete("files"); res((g.result || []).map((f) => new File([f.blob], f.name, { type: f.type }))); };
        g.onerror = () => res([]);
      });
    }
  });

  /* ---------- homepage: drop any file → suggested tools (file handed over locally via IndexedDB) ---------- */
  const anyDrop = YP.$("#anydrop");
  if (anyDrop) {
    const out = YP.$("#anydrop-out");
    const picker = YP.h("input", { type: "file", multiple: true, hidden: true });
    document.body.appendChild(picker);
    const KIND = [
      [/\.pdf$/i, "pdf", ["compress-pdf", "merge-pdf", "split-pdf", "pdf-to-word", "edit-pdf", "organize-pdf", "searchable-pdf", "redact-pdf", "pdf-to-jpg", "protect-pdf"]],
      [/\.(heic|heif)$/i, "heic", ["heic-to-jpg", "image-converter"]],
      [/\.tiff?$/i, "tiff", ["tiff-to-pdf", "batch-file-converter"]],
      [/\.(jpe?g|png|webp|avif|gif|bmp)$/i, "image", ["image-compressor", "jpg-to-pdf", "background-remover", "image-resizer", "image-cropper", "image-converter", "passport-photo-maker", "ocr-image-to-text", "qr-code-scanner"]],
      [/\.docx$/i, "word", ["word-to-pdf", "merge-word", "compress-word", "word-to-jpg", "compare-word", "split-word", "word-page-counter", "word-to-text", "document-metadata-remover"]],
      [/\.(xlsx|xls|ods)$/i, "sheet", ["excel-to-pdf", "merge-excel", "split-excel", "excel-to-csv", "excel-data-cleaner", "remove-duplicate-rows", "compare-excel", "excel-to-jpg", "excel-to-json"]],
      [/\.(csv|tsv)$/i, "csv", ["csv-to-excel", "merge-excel", "excel-data-cleaner", "excel-to-json", "excel-to-pdf"]],
      [/\.pptx$/i, "slides", ["compress-powerpoint", "merge-powerpoint", "split-powerpoint", "powerpoint-slide-reorder", "powerpoint-to-text", "extract-images-from-powerpoint"]],
      [/\.zip$/i, "zip", ["zip-extractor", "file-checksum-generator"]],
      [/\.json$/i, "json", ["json-to-excel"]], [/\.html?$/i, "html", ["html-to-pdf", "html-to-word"]], [/\.(md|markdown)$/i, "md", ["markdown-to-pdf", "word-counter"]],
      [/\.(txt|log)$/i, "text", ["text-to-pdf", "text-to-word", "word-counter", "find-and-replace", "remove-duplicate-lines"]]
    ];
    const LABEL = { pdf: "PDF", heic: "iPhone photo", tiff: "TIFF scan", image: "image", word: "Word document", sheet: "Excel file", csv: "CSV file", slides: "presentation", zip: "ZIP file", json: "JSON file", html: "HTML file", md: "Markdown file", text: "text file", any: "file" };
    const ANY = ["zip-creator", "password-protected-zip", "batch-file-renamer", "duplicate-file-finder", "file-type-identifier", "file-checksum-generator"];
    const show = (files) => {
      files = Array.from(files || []);
      if (!files.length) return;
      const kinds = files.map((f) => KIND.find(([re]) => re.test(f.name)) || null);
      let k = kinds[0];
      out.hidden = false;
      // mixed or unknown files still get useful suggestions
      if (kinds.some((x) => !x || x[1] !== kinds[0][1])) k = [null, "any", (kinds.every((x) => x && !["heic", "slides", "zip", "json"].includes(x[1])) ? ["batch-file-converter"] : []).concat(ANY)];
      const tools = k[2].map((s) => TOOLS.find((t) => t.slug === s)).filter(Boolean);
      out.innerHTML = `<p style="margin:0;font-weight:600;color:var(--text)">${files.length} ${LABEL[k[1]]}${files.length > 1 ? "s" : ""} ready — what would you like to do?</p>`;
      const row = YP.h("div", { class: "quick-chips" });
      tools.forEach((t) => row.appendChild(YP.h("button", { class: "chip", type: "button", html: YP.icon(t.icon) + " " + YP.esc(t.name), onclick: async () => {
        try { await YP.handoff.put(files.map((f) => ({ name: f.name, blob: f }))); location.href = ROOT + t.slug + "/?from=handoff"; }
        catch (e) { location.href = ROOT + t.slug + "/"; }
      } })));
      out.appendChild(row);
      YP.track("anydrop", { kind: k[1], files: files.length });
    };
    anyDrop.addEventListener("click", () => picker.click());
    anyDrop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); picker.click(); } });
    picker.addEventListener("change", () => { show(picker.files); picker.value = ""; });
    ["dragenter", "dragover"].forEach((ev) => anyDrop.addEventListener(ev, (e) => { e.preventDefault(); anyDrop.classList.add("drag"); }));
    ["dragleave", "drop"].forEach((ev) => anyDrop.addEventListener(ev, () => anyDrop.classList.remove("drag")));
    anyDrop.addEventListener("drop", (e) => { e.preventDefault(); show(e.dataTransfer.files); });
  }

  /* ---------- recent tools & favourites (stored only in this browser) ---------- */
  YP.recent = () => YP.store.get("recent", []);
  YP.favs = () => YP.store.get("favs", []);
  const ws0 = document.getElementById("workspace");
  if (ws0) {
    const slug = ws0.dataset.tool;
    YP.store.set("recent", [slug].concat(YP.recent().filter((s) => s !== slug)).slice(0, 8));
    const head = YP.$(".tool-hero-head > div");
    if (head) {
      const isFav = () => YP.favs().includes(slug);
      const btn = YP.h("button", { class: "fav-btn", type: "button", "aria-pressed": isFav(), title: "Add to favourites" });
      const paint = () => { btn.setAttribute("aria-pressed", isFav()); btn.innerHTML = YP.icon("star") + (isFav() ? " Favourite" : " Add to favourites"); };
      btn.onclick = () => { const f = YP.favs(); YP.store.set("favs", isFav() ? f.filter((s) => s !== slug) : [slug].concat(f).slice(0, 12)); paint(); YP.track("favourite", { tool: slug }); };
      paint(); head.appendChild(btn);
    }
  }
  const mine = YP.$("#mine");
  if (mine) {
    const row = (title, ic, slugs) => {
      const tools = slugs.map((s) => TOOLS.find((t) => t.slug === s)).filter(Boolean);
      if (!tools.length) return "";
      return `<div class="mine-row"><h3>${YP.icon(ic)} ${title}</h3><div class="quick-chips" style="justify-content:flex-start;margin:0">${tools.map((t) => `<a class="chip cat-${t.primary}" href="${ROOT}${t.slug}/">${YP.icon(t.icon)} ${YP.esc(t.name)}</a>`).join("")}</div></div>`;
    };
    mine.innerHTML = row("Your favourites", "star", YP.favs()) + row("Recently used", "clock", YP.recent().filter((s) => !YP.favs().includes(s)).slice(0, 6));
  }
})();
