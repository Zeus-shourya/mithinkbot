/* ==========================================================================
   MiThinkBot — PDF review & conversion: compare, redact, searchable (OCR),
   extract images, long image, PowerPoint, HTML, SVG, TIFF, Markdown
   ========================================================================== */
(function () {
  "use strict";
  const YP = window.YP, lib = YP.lib, ui = YP.ui, K = YP.kit, { h, $, $$, icon, esc } = YP;
  const V = YP.root + "assets/vendor/";
  const pagesField = () => ui.input("pages", "Pages", "", 'placeholder="All pages — or e.g. 1-3, 5"');
  const pad = (i, n) => String(i).padStart(String(n).length, "0");
  const save = async (doc, name) => { doc.setProducer("MiThinkBot"); return { name, blob: lib.pdfBlob(await doc.save()) }; };
  const both = () => Promise.all([lib.pdfjs(), lib.pdfLib()]);

  /* ======================================================== compare */
  YP.registerTool("compare-pdf", {
    actionLabel: "Compare PDFs", multiple: true, minFiles: 2, sortable: true, limits: { maxFiles: 2 }, preload: both,
    options: () => ui.seg("mode", "Compare", [["both", "Text and look"], ["text", "Text only"], ["look", "Look only"]], "both") + ui.check("nocase", "Ignore capital letters", false) +
      ui.note("The first file is the <b>old</b> version and the second is the <b>new</b> one. Use the arrows to swap them. Scanned PDFs have no text, so use “Look only”."),
    async process(files, o, ctx) {
      const A = await K.openPdf(files[0]), B = await K.openPdf(files[1]), outputs = []; let html = "", sum = [];
      if (o.mode !== "look") {
        const paras = async (d, base) => { const out = []; for (let i = 1; i <= d.numPages; i++) { ctx.check(); ctx.progress(base + (0.2 * i) / d.numPages, "Reading text…"); const L = await K.pdfLines(await d.getPage(i)); L.lines.forEach((l) => { const t = l.t.replace(/\s+/g, " ").trim(); if (t) out.push(o.nocase ? t.toLowerCase() : t); }); } return out; };
        const a = await paras(A, 0), b = await paras(B, 0.2);
        if (!a.length && !b.length && o.mode === "text") throw new Error("Neither PDF contains selectable text. Choose “Look only” to compare scanned pages.");
        const d = K.compareParas(a, b);
        sum.push(d.added + d.removed + d.changed ? `${d.changed} line${d.changed === 1 ? "" : "s"} changed, ${d.added} added, ${d.removed} removed` : a.length ? "The text is identical" : "No text to compare");
        if (a.length || b.length) { html = `${K.diffCss}<h3>Text changes</h3><p class="hint"><del style="background:#ffd3dc;color:#5c0d1c">Removed</del> &nbsp; <ins style="background:#c9f7dc;color:#0b3d26;text-decoration:none">Added</ins></p><div class="diff">${d.html}</div>`; outputs.push({ name: "text-changes.html", blob: new Blob([K.page("Text changes", `<h1>Text changes</h1><p>${esc(files[0].name)} → ${esc(files[1].name)}</p><p>${sum[0]}.</p>${d.html}`)], { type: "text/html" }) }); }
      }
      if (o.mode !== "text") {
        const PDFLib = await lib.pdfLib(), out = await PDFLib.PDFDocument.create(), font = await out.embedFont(PDFLib.StandardFonts.HelveticaBold), n = Math.max(A.numPages, B.numPages); let diff = 0;
        for (let i = 1; i <= n; i++) {
          ctx.check(); ctx.progress(0.4 + (0.58 * i) / n, `Comparing page ${i} of ${n}…`);
          const pa = i <= A.numPages ? await A.getPage(i) : null, pb = i <= B.numPages ? await B.getPage(i) : null, r = (pa || pb).getViewport({ scale: 1 }), s = Math.min(1.6, 1500 / Math.max(r.width, r.height)), W = Math.round(r.width * s), H = Math.round(r.height * s);
          const draw = async (p) => { const c = K.canvas(W, H); if (p) { const v = p.getViewport({ scale: 1 }), t = await lib.renderPage(p, Math.min(W / v.width, H / v.height)); c.getContext("2d").drawImage(t, 0, 0); } return c; };
          const ca = await draw(pa), cb = await draw(pb), xa = ca.getContext("2d"), xb = cb.getContext("2d"), da = xa.getImageData(0, 0, W, H).data, db = xb.getImageData(0, 0, W, H).data, cell = 14, cols = Math.ceil(W / cell), hits = new Map();
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = (y * W + x) * 4; if (Math.abs(da[k] - db[k]) + Math.abs(da[k + 1] - db[k + 1]) + Math.abs(da[k + 2] - db[k + 2]) > 130) { const c = Math.floor(y / cell) * cols + Math.floor(x / cell); hits.set(c, (hits.get(c) || 0) + 1); } }
          const cells = [...hits].filter((c) => c[1] > 5).map((c) => c[0]), changed = cells.length > 0 || !pa || !pb; if (changed) diff++;
          [[xa, "rgba(229,54,79,.28)"], [xb, "rgba(18,184,134,.3)"]].forEach(([x, col]) => { x.fillStyle = col; cells.forEach((c) => x.fillRect((c % cols) * cell, Math.floor(c / cols) * cell, cell, cell)); });
          const g = 16, top = 26, pg = out.addPage([r.width * 2 + g * 3, r.height + top + g]); let x = g;
          for (const [c, l, has] of [[ca, "OLD", pa], [cb, "NEW", pb]]) { const img = await out.embedJpg(await K.bytesOf(c, "image/jpeg", 0.85)); pg.drawText(`${l} - page ${i}${has ? (changed ? "" : "  (no visible change)") : "  (no such page)"}`, { x, y: r.height + g + 8, size: 10, font, color: changed ? PDFLib.rgb(0.8, 0.1, 0.3) : PDFLib.rgb(0.3, 0.3, 0.35) }); pg.drawImage(img, { x, y: g, width: r.width, height: r.height }); pg.drawRectangle({ x, y: g, width: r.width, height: r.height, borderWidth: 0.7, borderColor: PDFLib.rgb(0.7, 0.7, 0.75) }); x += r.width + g; c.width = c.height = 0; }
          await ctx.tick();
        }
        sum.push(diff ? `${diff} of ${n} page${n > 1 ? "s" : ""} look different` : "The pages look the same"); outputs.unshift(await save(out, "side-by-side.pdf"));
      }
      A.destroy(); B.destroy();
      return { outputs, title: "Comparison ready!", summary: sum.join(" · "), cmp: html, zipName: "pdf-comparison.zip" };
    },
    resultView(ws, wrap, res) { if (res.cmp) wrap.appendChild(h("div", { class: "card", style: { margin: "0 auto 22px" }, html: res.cmp })); }
  });

  /* ======================================================== redact */
  /* boxes (0..1 of the visual page) around every match of `terms` */
  async function findText(page, test) {
    const P = await lib.pdfjs(), vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent(), its = [], mc = K.canvas(8, 8).getContext("2d"), out = [];
    tc.items.forEach((it) => { if (!it.str) return; const m = P.Util.transform(vp.transform, it.transform); its.push({ s: it.str, m, w: it.width, h: Math.hypot(m[2], m[3]) || it.height || 8, fam: (tc.styles[it.fontName] || {}).fontFamily || "sans-serif", eol: it.hasEOL }); });
    let text = ""; its.forEach((it, i) => { const p = its[i - 1]; if (p && (p.eol || Math.abs(p.m[5] - it.m[5]) > p.h * 0.5 || it.m[4] - (p.m[4] + p.w) > it.h * 0.2) && !/\s$/.test(text)) text += " "; it.a = text.length; text += it.s; });
    for (const [s, e] of test(text)) its.forEach((it) => {
      const a = Math.max(s, it.a) - it.a, b = Math.min(e, it.a + it.s.length) - it.a; if (b <= a) return;
      mc.font = `20px ${it.fam}`; const full = mc.measureText(it.s).width || 1, f0 = mc.measureText(it.s.slice(0, a)).width / full, f1 = mc.measureText(it.s.slice(0, b)).width / full;
      const ux = it.m[0] / (Math.hypot(it.m[0], it.m[1]) || 1), uy = it.m[1] / (Math.hypot(it.m[0], it.m[1]) || 1), p = it.h * 0.16, X = [], Y = [];
      [[f0 * it.w - p, -it.h * 0.98], [f1 * it.w + p, -it.h * 0.98], [f0 * it.w - p, it.h * 0.32], [f1 * it.w + p, it.h * 0.32]].forEach(([dx, dy]) => { X.push(it.m[4] + dx * ux - dy * uy); Y.push(it.m[5] + dx * uy + dy * ux); });
      const x0 = Math.max(0, Math.min(...X)), y0 = Math.max(0, Math.min(...Y)); out.push({ x: x0 / vp.width, y: y0 / vp.height, w: (Math.min(vp.width, Math.max(...X)) - x0) / vp.width, h: (Math.min(vp.height, Math.max(...Y)) - y0) / vp.height });
    });
    return out;
  }
  const PRESET = { email: /[\w.+-]+@[\w-]+\.[\w.-]+/g, phone: /(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3,5}\)?[\s-]?)\d{3}[\s-]?\d{3,5}\b/g, aadhaar: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, pan: /\b[A-Z]{5}\d{4}[A-Z]\b/g, card: /\b(?:\d{4}[\s-]?){3}\d{4}\b/g };
  YP.registerTool("redact-pdf", {
    actionLabel: "Redact permanently", multiple: false, preload: both,
    async onFiles(ws) { if (ws.doc) ws.doc.destroy(); ws.doc = await K.openPdf(ws.files[0].file); ws.marks = {}; },
    mainView(ws, main) {
      main.innerHTML = "";
      const count = () => { const n = Object.values(ws.marks).reduce((a, m) => a + m.length, 0), p = Object.values(ws.marks).filter((m) => m.length).length; const el = $("[data-count]", main); if (el) el.textContent = n ? `${n} area${n > 1 ? "s" : ""} marked on ${p} page${p > 1 ? "s" : ""}. Click ✕ on a box to remove it.` : "Drag across anything you want to black out, or search for it on the right."; };
      ws.drawMarks = () => {
        const L = ws.pager.layer, list = (ws.marks[ws.pager.i] = ws.marks[ws.pager.i] || []); L.replaceChildren();
        list.forEach((m, k) => L.appendChild(h("div", { class: "redact-box", style: { left: m.x * 100 + "%", top: m.y * 100 + "%", width: m.w * 100 + "%", height: m.h * 100 + "%" } }, h("button", { type: "button", "aria-label": "Remove this box", text: "✕", onclick: (e) => { e.stopPropagation(); list.splice(k, 1); ws.drawMarks(); } })))); count();
      };
      ws.pager = K.pager(main, ws.doc, { title: ws.files[0].name, onShow: () => ws.drawMarks() });
      main.appendChild(h("p", { class: "hint", "data-count": "" }));
      const L = ws.pager.layer; L.style.cursor = "crosshair"; L.style.touchAction = "none";
      L.onpointerdown = (e) => {
        if (e.target.tagName === "BUTTON") return; const r = L.getBoundingClientRect(), sx = (e.clientX - r.left) / r.width, sy = (e.clientY - r.top) / r.height, m = { x: sx, y: sy, w: 0, h: 0 }, el = h("div", { class: "redact-box" }); L.appendChild(el);
        K.drag(e, L, (x, y) => { m.x = Math.min(x, sx); m.y = Math.min(y, sy); m.w = Math.abs(x - sx); m.h = Math.abs(y - sy); Object.assign(el.style, { left: m.x * 100 + "%", top: m.y * 100 + "%", width: m.w * 100 + "%", height: m.h * 100 + "%" }); }, () => { if (m.w > 0.004 && m.h > 0.004) ws.marks[ws.pager.i].push(m); ws.drawMarks(); });
      };
    },
    options: () => ui.input("find", "Find words to black out", "", 'placeholder="Name, number… (commas for several)"') + `<div class="row" style="gap:6px;margin-bottom:12px"><button class="btn btn-sm btn-soft" type="button" data-find>${icon("search")} Mark all matches</button></div>` +
      ui.group("Or mark automatically", `<div class="row" style="gap:6px">${[["email", "Emails"], ["phone", "Phone numbers"], ["aadhaar", "Aadhaar"], ["pan", "PAN"], ["card", "Card numbers"]].map(([k, l]) => `<button class="btn btn-sm btn-ghost" type="button" data-pre="${k}">${l}</button>`).join("")}</div>`) +
      `<button class="btn btn-sm btn-ghost" type="button" data-clear style="margin-bottom:12px">${icon("trash")} Remove all boxes</button>` + ui.seg("color", "Box colour", [["#000000", "Black"], ["#ffffff", "White"]], "#000000") + ui.seg("dpi", "Quality of redacted pages", [["150", "Standard"], ["220", "High"]], "150") +
      ui.note("The covered content is truly deleted: marked pages are rebuilt as pictures, and the file's hidden details are removed. Pages without boxes stay as they are.") + ui.note("Check every page before you share the file. Automatic search can't read scanned pages.", true),
    bind(ws, form) {
      const mark = async (test, what) => { let n = 0; for (let i = 0; i < ws.doc.numPages; i++) { const b = await findText(await ws.doc.getPage(i + 1), test), list = (ws.marks[i] = ws.marks[i] || []); b.forEach((m) => { if (!list.some((q) => Math.abs(q.x - m.x) < 0.002 && Math.abs(q.y - m.y) < 0.002 && Math.abs(q.w - m.w) < 0.002)) { list.push(m); n++; } }); } ws.drawMarks(); YP.toast(n ? `${n} match${n > 1 ? "es" : ""} marked.` : `No ${what} found in this PDF's text.`, n ? "ok" : "err"); };
      const all = (re) => (t) => [...t.matchAll(re)].map((m) => [m.index, m.index + m[0].length]);
      const go = () => { const words = form.elements.find.value.split(",").map((w) => w.trim()).filter(Boolean); if (!words.length) return YP.toast("Type a word to look for.", "err"); mark(all(new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")).join("|"), "gi")), "match"); };
      $("[data-find]", form).onclick = go; form.elements.find.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } };
      $$("[data-pre]", form).forEach((b) => (b.onclick = () => mark(all(PRESET[b.dataset.pre]), b.textContent.toLowerCase())));
      $("[data-clear]", form).onclick = () => { ws.marks = {}; ws.drawMarks(); };
    },
    validate: (f, o, ws) => (Object.values(ws.marks).some((m) => m.length) ? null : "Mark at least one area first — drag across the page or use the search."),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib(), ws = ctx.ws, src = await lib.openPdfLib(files[0]), out = await PDFLib.PDFDocument.create(), n = ws.doc.numPages; let boxes = 0, pages = 0;
      for (let i = 0; i < n; i++) {
        ctx.check(); ctx.progress(i / n, `Page ${i + 1} of ${n}…`); const m = ws.marks[i] || [];
        if (!m.length) { const [p] = await out.copyPages(src, [i]); out.addPage(p); continue; }
        const pg = await ws.doc.getPage(i + 1), vp = pg.getViewport({ scale: 1 }), c = await lib.renderPage(pg, +o.dpi / 72), x = c.getContext("2d"); x.fillStyle = o.color;
        m.forEach((b) => x.fillRect(Math.floor(b.x * c.width) - 1, Math.floor(b.y * c.height) - 1, Math.ceil(b.w * c.width) + 2, Math.ceil(b.h * c.height) + 2)); boxes += m.length; pages++;
        out.addPage([vp.width, vp.height]).drawImage(await out.embedJpg(await K.bytesOf(c, "image/jpeg", 0.9)), { x: 0, y: 0, width: vp.width, height: vp.height }); c.width = c.height = 0; await ctx.tick();
      }
      return { outputs: [await save(out, K.base(files[0]) + "-redacted.pdf")], title: "Redacted for good!", summary: `${boxes} area${boxes > 1 ? "s" : ""} removed on ${pages} page${pages > 1 ? "s" : ""}. Text under the boxes no longer exists in the new file.` };
    }
  });

  /* ======================================================== searchable PDF (OCR) */
  const LANGS = [["eng", "English"], ["hin", "Hindi"], ["pan", "Punjabi"], ["ben", "Bengali"], ["guj", "Gujarati"], ["mar", "Marathi"], ["tam", "Tamil"], ["tel", "Telugu"], ["kan", "Kannada"], ["mal", "Malayalam"], ["urd", "Urdu"], ["fra", "French"], ["deu", "German"], ["spa", "Spanish"], ["por", "Portuguese"], ["ita", "Italian"], ["rus", "Russian"], ["ara", "Arabic"], ["chi_sim", "Chinese (Simplified)"], ["jpn", "Japanese"], ["kor", "Korean"]];
  YP.registerTool("searchable-pdf", {
    actionLabel: "Make searchable", preload: () => Promise.all([both(), YP.loadScript(V + "tesseract/tesseract.min.js")]),
    options: () => ui.select("lang", "Document language", LANGS, "eng") + ui.select("lang2", "Second language (optional)", [["", "None"]].concat(LANGS), "") + ui.seg("dpi", "Reading quality", [["150", "Fast"], ["200", "Standard"], ["300", "Small print"]], "200") + ui.check("skip", "Leave pages that already have text as they are", true) + ui.note("The page looks the same; an invisible text layer is added so you can search and copy. Language data downloads once and is remembered by your browser."),
    async process(files, o, ctx) {
      await YP.loadScript(V + "tesseract/tesseract.min.js"); const PDFLib = await lib.pdfLib(), langs = [...new Set([o.lang, o.lang2].filter(Boolean))].join("+"); let base = 0, span = 0, label = "", did = 0, words = 0;
      ctx.progress(0.02, "Loading the reading engine…");
      const worker = await window.Tesseract.createWorker(langs, 1, { workerPath: new URL(V + "tesseract/worker.min.js", location.href).href, logger: (m) => { if (m.status === "recognizing text") ctx.progress(base + span * m.progress, label); } });
      try {
        const outputs = [];
        for (let fi = 0; fi < files.length; fi++) {
          const f = files[fi], js = await K.openPdf(f), src = await lib.openPdfLib(f), out = await PDFLib.PDFDocument.create(), n = js.numPages;
          for (let i = 0; i < n; i++) {
            ctx.check(); base = (fi + i / n) / files.length; span = 1 / n / files.length; label = `Reading page ${i + 1} of ${n}${files.length > 1 ? ` · ${f.name}` : ""}…`; ctx.progress(base, label);
            const pg = await js.getPage(i + 1), tc = await pg.getTextContent();
            if (o.skip && tc.items.map((t) => t.str).join("").trim().length > 25) { out.addPage((await out.copyPages(src, [i]))[0]); continue; }
            const vp = pg.getViewport({ scale: 1 }), c = await lib.renderPage(pg, +o.dpi / 72), { data } = await worker.recognize(c, { pdfTitle: "scan", pdfTextOnly: true }, { pdf: true, text: true }); did++; words += (data.text || "").split(/\s+/).filter(Boolean).length;
            const [p] = await out.copyPages(src, [i]); out.addPage(p); const ocr = await PDFLib.PDFDocument.load(new Uint8Array(data.pdf)), layer = await out.embedPage(ocr.getPage(0)), B = K.vbox(p), R = B.R, [x, y] = B.map(0, 0);
            p.drawPage(layer, { x, y, width: vp.width, height: vp.height, rotate: PDFLib.degrees(R) }); c.width = c.height = 0; await ctx.tick();
          }
          js.destroy(); outputs.push(await save(out, K.base(f) + "-searchable.pdf"));
        }
        if (!did) throw new Error("Every page already has selectable text, so there's nothing to do.");
        return { outputs, title: "Your PDF is searchable!", summary: `${words.toLocaleString("en-IN")} words read on ${did} page${did > 1 ? "s" : ""}.` };
      } finally { worker.terminate(); }
    }
  });

  /* ======================================================== extract images */
  function objCanvas(o) {
    const W = o.width, H = o.height, c = K.canvas(W, H, null), x = c.getContext("2d");
    if (o.bitmap) { x.drawImage(o.bitmap, 0, 0); return c; } if (!o.data) return null;
    const d = x.createImageData(W, H), p = d.data, s = o.data; if (o.kind === 3) p.set(s.subarray(0, p.length)); else if (o.kind === 2) for (let i = 0, j = 0; j < p.length; i += 3, j += 4) { p[j] = s[i]; p[j + 1] = s[i + 1]; p[j + 2] = s[i + 2]; p[j + 3] = 255; } else { const rb = (W + 7) >> 3; for (let y = 0; y < H; y++) for (let q = 0; q < W; q++) { const j = (y * W + q) * 4; p[j] = p[j + 1] = p[j + 2] = (s[y * rb + (q >> 3)] >> (7 - (q & 7))) & 1 ? 255 : 0; p[j + 3] = 255; } }
    x.putImageData(d, 0, 0); return c;
  }
  YP.registerTool("extract-images-from-pdf", {
    actionLabel: "Extract images", preload: lib.pdfjs,
    options: () => ui.seg("fmt", "Save as", [["png", "PNG"], ["jpg", "JPG"]], "png", "PNG keeps transparency and full quality.") + ui.select("min", "Skip pictures smaller than", [["1", "Keep everything"], ["50", "50 px"], ["100", "100 px"], ["300", "300 px"]], "50") + ui.check("dup", "Skip repeated pictures (logos on every page)", true) + pagesField() + ui.note("Pictures come out at their original pixel size. Drawings and charts made of lines aren't pictures; use PDF to PNG for those."),
    async process(files, o, ctx) {
      const P = await lib.pdfjs(), seen = new Set(); let rep = 0, small = 0;
      const outs = await K.each(files, ctx, "Looking through", async (f, sub) => {
        const doc = await K.openPdf(f), res = [], idx = lib.parseRanges(o.pages, doc.numPages);
        for (let a = 0; a < idx.length; a++) {
          ctx.check(); sub(a / idx.length, `Page ${idx[a] + 1}…`); const pg = await doc.getPage(idx[a] + 1), ops = await pg.getOperatorList(), names = new Set(); let k = 0;
          for (let q = 0; q < ops.fnArray.length; q++) {
            const fn = ops.fnArray[q], arg = ops.argsArray[q]; let im = null;
            if (fn === P.OPS.paintImageXObject || fn === P.OPS.paintImageXObjectRepeat) { if (names.has(arg[0])) continue; names.add(arg[0]); im = await new Promise((r) => { const t = setTimeout(() => r(null), 6000); (arg[0].startsWith("g_") ? pg.commonObjs : pg.objs).get(arg[0], (v) => { clearTimeout(t); r(v); }); }); } else if (fn === P.OPS.paintInlineImageXObject) im = arg[0];
            if (!im || !im.width) continue; if (Math.min(im.width, im.height) < +o.min) { small++; continue; }
            let c = objCanvas(im); if (!c) continue; if (o.fmt === "jpg") { const w = K.canvas(c.width, c.height); w.getContext("2d").drawImage(c, 0, 0); c = w; }
            const blob = await lib.toBlob(c, o.fmt === "jpg" ? "image/jpeg" : "image/png", 0.95), sig = im.width + "x" + im.height + ":" + [...new Uint8Array(await crypto.subtle.digest("SHA-1", await blob.arrayBuffer()))].join(); c.width = c.height = 0;
            if (o.dup && seen.has(sig)) { rep++; continue; } seen.add(sig); res.push({ name: `${K.base(f)}-p${pad(idx[a] + 1, doc.numPages)}-${++k}.${o.fmt}`, blob });
          }
          pg.cleanup(); await ctx.tick();
        }
        doc.destroy(); return res;
      });
      if (!outs.length) throw new Error(small ? `Only tiny pictures were found (${small}). Choose “Keep everything” to include them.` : "No pictures were found inside this PDF. Try PDF to PNG to save whole pages instead.");
      return { outputs: outs, title: `${outs.length} picture${outs.length > 1 ? "s" : ""} extracted!`, summary: [rep && `${rep} repeated skipped`, small && `${small} tiny skipped`].filter(Boolean).join(" · ") || "Saved at original size." };
    }
  });

  /* ======================================================== long image */
  YP.registerTool("pdf-to-long-image", {
    actionLabel: "Make long image", preload: lib.pdfjs,
    options: () => ui.seg("w", "Width", [["800", "800 px"], ["1080", "1080 px"], ["1600", "1600 px"]], "1080") + ui.seg("fmt", "Format", [["jpg", "JPG"], ["png", "PNG"]], "jpg") + ui.range("gap", "Gap between pages", 0, 60, 2, 0, " px") + ui.color("bg", "Gap colour", "#E9E4F2") + pagesField() + ui.note("Very long documents are split into numbered parts, because phones and browsers can't open a single picture beyond a certain height."),
    async process(files, o, ctx) {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), W = +o.w, gap = +o.gap, maxH = ios ? Math.floor(16000000 / W) : Math.min(30000, Math.floor(80000000 / W)); let parts = 0;
      const outputs = await K.each(files, ctx, "Stitching", async (f, sub) => {
        const doc = await K.openPdf(f), idx = lib.parseRanges(o.pages, doc.numPages), dims = []; for (const i of idx) { const v = (await doc.getPage(i + 1)).getViewport({ scale: 1 }); dims.push({ i, s: W / v.width, h: Math.round((v.height * W) / v.width) }); }
        const groups = [[]]; let hh = 0; dims.forEach((d) => { const g = groups[groups.length - 1]; if (g.length && hh + gap + d.h > maxH) { groups.push([d]); hh = d.h; } else { hh += (g.length ? gap : 0) + d.h; g.push(d); } });
        const res = []; let done = 0;
        for (let g = 0; g < groups.length; g++) { const c = K.canvas(W, groups[g].reduce((a, d) => a + d.h, 0) + gap * (groups[g].length - 1), o.bg), x = c.getContext("2d"); let y = 0; for (const d of groups[g]) { ctx.check(); sub(done++ / dims.length, `Page ${d.i + 1}…`); const p = await lib.renderPage(await doc.getPage(d.i + 1), d.s); x.drawImage(p, 0, y, W, d.h); p.width = p.height = 0; y += d.h + gap; await ctx.tick(); } res.push({ name: `${K.base(f)}-long${groups.length > 1 ? "-part" + (g + 1) : ""}.${o.fmt}`, blob: await lib.toBlob(c, o.fmt === "jpg" ? "image/jpeg" : "image/png", 0.9) }); c.width = c.height = 0; }
        parts = Math.max(parts, groups.length); doc.destroy(); return res;
      });
      return { outputs, title: "Long image ready!", ...(parts > 1 ? { summary: `Split into ${parts} parts so every phone can open them.` } : {}) };
    }
  });

  /* ---------------------------------------------------------------- real text over a text-free page picture */
  async function layers(pg, scale) {
    const notext = await K.renderNoText(pg, scale), full = await lib.renderPage(pg, scale), L = await K.pdfLines(pg), xf = full.getContext("2d", { willReadFrequently: true }), xn = notext.getContext("2d", { willReadFrequently: true });
    L.lines = L.lines.filter((l) => !l.rot && !l.t3); L.lines.forEach((l) => { const x = Math.max(0, Math.floor(l.x * scale)), y = Math.max(0, Math.floor((l.y - l.h * 0.8) * scale)), w = Math.min(full.width - x, Math.ceil(l.w * scale)), hh = Math.min(full.height - y, Math.ceil(l.h * scale)); l.color = "000000"; if (w < 1 || hh < 1) return; const a = xf.getImageData(x, y, w, hh).data, b = xn.getImageData(x, y, w, hh).data; let best = 0; for (let i = 0; i < a.length; i += 4) { const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); if (d > best) { best = d; l.color = [a[i], a[i + 1], a[i + 2]].map((v) => v.toString(16).padStart(2, "0")).join(""); } } l.seen = best > 24; });
    full.width = full.height = 0; return { notext, lines: L.lines.filter((l) => l.seen), W: L.W, H: L.H };
  }
  const famOf = (l) => (/mono/i.test(l.fam) ? "Courier New" : /(^|[^-])serif/i.test(l.fam) && !/sans/i.test(l.fam) ? "Times New Roman" : "Calibri");

  /* ======================================================== PDF → PowerPoint */
  YP.registerTool("pdf-to-powerpoint", {
    actionLabel: "Convert to PowerPoint", preload: () => Promise.all([lib.pdfjs(), lib.jszip()]).then(() => K.load("pptxgen.min.js")),
    options: () => ui.seg("mode", "Slides", [["edit", "Editable text"], ["pic", "Exact picture"]], "edit", "Editable puts real text boxes over the page background. Exact looks identical but can't be edited.") + pagesField() + ui.note("Fonts are matched to the closest Office font, so line lengths can differ slightly. Charts and tables stay as pictures."),
    async process(files, o, ctx) {
      await lib.jszip(); await K.load("pptxgen.min.js");
      return K.each(files, ctx, "Converting", async (f, sub) => {
        const doc = await K.openPdf(f), idx = lib.parseRanges(o.pages, doc.numPages), px = new window.PptxGenJS(), v0 = (await doc.getPage(idx[0] + 1)).getViewport({ scale: 1 }), W = v0.width / 72, H = v0.height / 72, fit = Math.min(1, 55 / Math.max(W, H));
        px.defineLayout({ name: "PDF", width: W * fit, height: H * fit }); px.layout = "PDF"; px.title = K.base(f);
        for (let k = 0; k < idx.length; k++) {
          ctx.check(); sub(k / idx.length, `Slide ${k + 1} of ${idx.length}…`); const pg = await doc.getPage(idx[k] + 1), v = pg.getViewport({ scale: 1 }), S = px.addSlide(), s = Math.min((W * fit * 72) / v.width, (H * fit * 72) / v.height), ox = (W * fit - (v.width * s) / 72) / 2, oy = (H * fit - (v.height * s) / 72) / 2, q = Math.min(2.2, 2200 / Math.max(v.width, v.height)); await pg.getOperatorList();
          const at = { x: ox, y: oy, w: (v.width * s) / 72, h: (v.height * s) / 72 };
          if (o.mode === "pic") { const c = await lib.renderPage(pg, q); S.addImage({ data: c.toDataURL("image/jpeg", 0.9), ...at }); c.width = c.height = 0; }
          else { const L = await layers(pg, q), c = L.notext; S.addImage({ data: c.toDataURL("image/jpeg", 0.9), ...at }); c.width = c.height = 0; L.lines.forEach((l) => S.addText(l.t, { x: ox + (l.x * s) / 72, y: oy + ((l.y - l.h * 1.02) * s) / 72, w: ((l.w * 1.06 + l.h * 0.6) * s) / 72, h: (l.h * 1.3 * s) / 72, fontSize: Math.max(1, Math.round(l.h * s * 10) / 10), fontFace: famOf(l), bold: l.bold, italic: l.italic, color: l.color, margin: 0, wrap: false, valign: "middle", align: "left" })); }
          pg.cleanup(); await ctx.tick();
        }
        doc.destroy(); return { name: K.base(f) + ".pptx", blob: new Blob([await px.write({ outputType: "blob" })], { type: K.TYPES.pptx }) };
      });
    }
  });

  /* ======================================================== HTML / Markdown → PDF */
  const paperOpts = (m = "15") => ui.select("paper", "Page size", [["a4", "A4"], ["letter", "Letter"], ["legal", "Legal"], ["a3", "A3"], ["a5", "A5"]], "a4") + ui.seg("orient", "Direction", [["p", "Portrait"], ["l", "Landscape"]], "p") + ui.range("margin", "Margin", 0, 40, 1, m, " mm") + ui.seg("scale", "Sharpness", [["1.5", "Small file"], ["2", "Standard"], ["3", "Print"]], "2");
  const srcPdf = async (ctx, files, o, name, toHtml, css) => { const S = await K.sources(ctx.ws, files, name), outs = []; for (let i = 0; i < S.length; i++) { ctx.progress(i / S.length, `Laying out ${S[i].name}…`); const r = await K.htmlToPdf(await toHtml(S[i].text), { paper: o.paper, land: o.orient === "l", margin: +o.margin, scale: +o.scale, title: YP.baseName(S[i].name), css, ctx, sub: (fr, t) => ctx.progress((i + fr) / S.length, t) }); outs.push({ name: YP.baseName(S[i].name) + ".pdf", blob: r.blob }); } return outs; };
  YP.registerTool("html-to-pdf", {
    actionLabel: "Convert to PDF", noFiles: true, multiple: true, preload: () => K.load("html2canvas.min.js", "purify.min.js"),
    mainView: (ws, main) => K.pasteView(ws, main, { label: "Your HTML", placeholder: "<h1>Hello</h1>\n<p>Paste your HTML and CSS here…</p>", exts: ".html" }),
    options: () => paperOpts() + ui.note("Paste code or open saved .html files. A web address can't be loaded from here, because browsers block one site from reading another. Save the page first with Ctrl+S.") + ui.note("Scripts are switched off for safety, and pictures must be inside the file or on a public link that allows it."),
    validate: K.needText, process: (files, o, ctx) => srcPdf(ctx, files, o, "page.html", (t) => t, "")
  });
  const THEME = { clean: "", book: "body{font-family:Georgia,'Times New Roman',serif}h1,h2,h3{font-family:Georgia,serif}", tech: "body{font-size:10.5pt}h1{border-bottom:2px solid #ddd;padding-bottom:6pt}h2{border-bottom:1px solid #e5e5e5;padding-bottom:4pt}", brand: "h1,h2,h3{color:#541388}h1{border-left:5pt solid #D90368;padding-left:10pt}a{color:#D90368}th{background:#541388;color:#fff}" };
  YP.registerTool("markdown-to-pdf", {
    actionLabel: "Convert to PDF", noFiles: true, multiple: true, preload: () => K.load("marked.umd.js", "html2canvas.min.js", "purify.min.js"),
    mainView: (ws, main) => K.pasteView(ws, main, { label: "Your Markdown", placeholder: "# Title\n\nWrite **bold**, lists, tables and `code`…\n\n- First\n- Second", exts: ".md" }),
    options: () => ui.seg("theme", "Style", [["clean", "Clean"], ["book", "Book"], ["tech", "Docs"], ["brand", "Colour"]], "clean") + paperOpts("18") + ui.check("brk", "Keep single line breaks", false) + ui.note("Headings, lists, tables, task lists, quotes and code blocks are supported."),
    validate: K.needText, async process(files, o, ctx) { await K.load("marked.umd.js"); return srcPdf(ctx, files, o, "document.md", (t) => window.marked.parse(t, { gfm: true, breaks: o.brk }), THEME[o.theme]); }
  });

  /* ======================================================== PDF → HTML */
  YP.registerTool("pdf-to-html", {
    actionLabel: "Convert to HTML", preload: lib.pdfjs,
    options: () => ui.seg("mode", "Layout", [["exact", "Looks like the PDF"], ["flow", "Simple text page"]], "exact", "Simple text adapts to phones and is easiest to edit.") + pagesField() + ui.note("You get one .html file with everything inside it, ready to open in any browser."),
    process: (files, o, ctx) => K.each(files, ctx, "Converting", async (f, sub) => {
      const doc = await K.openPdf(f), idx = lib.parseRanges(o.pages, doc.numPages); let body = "", chars = 0; const all = [];
      for (let k = 0; k < idx.length; k++) {
        ctx.check(); sub(k / idx.length, `Page ${idx[k] + 1}…`); const pg = await doc.getPage(idx[k] + 1); await pg.getOperatorList();
        if (o.mode === "flow") { const L = await K.pdfLines(pg); all.push(L.lines); L.lines.forEach((l) => (chars += l.t.length)); }
        else { const L = await layers(pg, 2), c = L.notext; body += `<section class="pg" style="width:${L.W.toFixed(1)}pt;height:${L.H.toFixed(1)}pt"><img alt="" src="${c.toDataURL("image/jpeg", 0.85)}">${L.lines.map((l) => `<span data-w="${l.w.toFixed(2)}" style="left:${l.x.toFixed(2)}pt;top:${(l.y - l.h * 0.95).toFixed(2)}pt;font:${l.italic ? "italic " : ""}${l.bold ? "700 " : ""}${l.h.toFixed(2)}pt/1.15 ${famOf(l) === "Courier New" ? "'Courier New',monospace" : famOf(l) === "Times New Roman" ? "'Times New Roman',serif" : "Calibri,Carlito,Arial,sans-serif"};color:#${l.color}">${esc(l.t)}</span>`).join("")}</section>\n`; c.width = c.height = 0; }
        pg.cleanup(); await ctx.tick();
      }
      doc.destroy(); let css, tail = "";
      if (o.mode === "flow") {
        if (!chars) throw new Error("This PDF has no selectable text (it may be a scan). Use “Looks like the PDF”, or run Searchable PDF first."); const sz = {}; all.flat().forEach((l) => { const k = Math.round(l.h); sz[k] = (sz[k] || 0) + l.t.length; }); const base = +Object.entries(sz).sort((a, b) => b[1] - a[1])[0][0];
        all.forEach((ls, p) => { let buf = [], last = null; const flush = () => { if (buf.length) body += `<p>${esc(buf.join(" "))}</p>\n`; buf = []; }; if (p) body += "<hr>\n"; ls.forEach((l) => { const t = l.t.trim(), big = l.h > base * 1.18; if (big || (l.bold && t.length < 80 && !/[.,;]$/.test(t))) { flush(); const n = l.h > base * 1.7 ? 1 : big ? 2 : 3; body += `<h${n}>${esc(t)}</h${n}>\n`; last = null; return; } if (/^([•●▪◦·–-]|\d+[.)])\s/.test(t) || (last && (Math.abs(l.y - last.y) > last.h * 1.75 || l.x - last.x > l.h * 1.2))) flush(); buf.push(t); last = l; }); flush(); }); css = "body{max-width:760px}";
      } else { css = "body{max-width:none;background:#e9e6f0;padding:16px}.pg{position:relative;background:#fff;margin:0 auto 18px;box-shadow:0 2px 14px rgba(40,20,80,.18);overflow:hidden}.pg img{position:absolute;inset:0;width:100%;height:100%}.pg span{position:absolute;white-space:pre;transform-origin:0 0}"; tail = '<script>addEventListener("load",function(){document.querySelectorAll(".pg span").forEach(function(s){var w=s.dataset.w*96/72,r=s.offsetWidth;if(r&&w)s.style.transform="scaleX("+(w/r)+")"})})</' + "script>"; }
      return K.text(K.base(f) + ".html", K.page(K.base(f), body + tail, css), "text/html");
    })
  });

  /* ======================================================== PDF → SVG */
  YP.registerTool("pdf-to-svg", {
    actionLabel: "Convert to SVG", preload: lib.pdfjs,
    options: () => pagesField() + ui.note("Each page becomes one SVG that stays sharp at any size. The fonts are included, so it looks right in every browser. Some design apps ignore fonts inside an SVG and may not show the text."),
    process: (files, o, ctx) => K.each(files, ctx, "Converting", async (f, sub) => {
      const P = await lib.pdfjs(), doc = await P.getDocument({ data: new Uint8Array(await lib.buffer(f)), fontExtraProperties: true, isEvalSupported: false, isOffscreenCanvasSupported: false }).promise.catch(() => { throw new Error(`Couldn't open “${f.name}”. If it has a password, unlock it first.`); }), idx = lib.parseRanges(o.pages, doc.numPages), outs = [];
      for (let k = 0; k < idx.length; k++) {
        ctx.check(); sub(k / idx.length, `Page ${idx[k] + 1}…`); const pg = await doc.getPage(idx[k] + 1), vp = pg.getViewport({ scale: 1 }), g = new P.SVGGraphics(pg.commonObjs, pg.objs, true); g.embedFonts = true; const svg = await g.getSVG(await pg.getOperatorList(), vp);
        const blobs = {}; for (const im of Array.from(svg.getElementsByTagName("*"))) for (const a of ["href", "xlink:href"]) { const v = im.getAttribute(a); if (v && v.startsWith("blob:")) { blobs[v] = blobs[v] || await (await fetch(v)).blob().then((b) => new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); })); im.setAttribute(a, blobs[v]); } }
        let s = new XMLSerializer().serializeToString(svg).replace(/<(\/?)svg:/g, "<$1").replace(/xmlns:svg=/, "xmlns:old="); if (!/<svg[^>]*\sxmlns="/.test(s)) s = s.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'); s = s.replace(/ xmlns:old="[^"]*"/, "");
        outs.push(K.text(`${K.base(f)}${idx.length > 1 || doc.numPages > 1 ? "-" + pad(idx[k] + 1, doc.numPages) : ""}.svg`, '<?xml version="1.0" encoding="UTF-8"?>\n' + s, "image/svg+xml")); pg.cleanup(); await ctx.tick();
      }
      doc.destroy(); return outs;
    })
  });

  /* ======================================================== TIFF */
  function packbits(row) { const o = []; let i = 0; while (i < row.length) { let r = 1; while (i + r < row.length && r < 128 && row[i + r] === row[i]) r++; if (r > 1) { o.push(257 - r, row[i]); i += r; } else { const s = i; while (i < row.length && i - s < 128 && row[i] !== row[i + 1]) i++; if (i === s) i++; o.push(i - s - 1, ...row.subarray(s, i)); } } return o; }
  function tiff(pages) { // multi-page little-endian TIFF: 24-bit / 8-bit grey with Deflate, 1-bit with PackBits
    const parts = []; let off = 8; const add = (u) => { parts.push(u); const at = off; off += u.length; if (off % 2) { parts.push(new Uint8Array(1)); off++; } return at; }, head = new Uint8Array(8), hv = new DataView(head.buffer); head[0] = head[1] = 73; hv.setUint16(2, 42, true); let prev = { v: hv, p: 4 };
    pages.forEach((g, n) => { const data = add(g.data), bps = g.spp === 3 ? (() => { const b = new Uint8Array(6); [8, 0, 8, 0, 8, 0].forEach((x, i) => (b[i] = x)); return add(b); })() : 0, rb = new Uint8Array(8), rv = new DataView(rb.buffer); rv.setUint32(0, g.dpi, true); rv.setUint32(4, 1, true); const res = add(rb);
      const T = [[254, 4, 1, 2], [256, 4, 1, g.w], [257, 4, 1, g.h], [258, 3, g.spp, g.spp === 3 ? bps : g.bits], [259, 3, 1, g.comp], [262, 3, 1, g.spp === 3 ? 2 : 1], [273, 4, 1, data], [277, 3, 1, g.spp], [278, 4, 1, g.h], [279, 4, 1, g.data.length], [282, 5, 1, res], [283, 5, 1, res], [284, 3, 1, 1], [296, 3, 1, 2], [297, 3, 2, n | (pages.length << 16)]], b = new Uint8Array(6 + T.length * 12), v = new DataView(b.buffer); v.setUint16(0, T.length, true); T.forEach(([t, ty, c, val], i) => { const p = 2 + i * 12; v.setUint16(p, t, true); v.setUint16(p + 2, ty, true); v.setUint32(p + 4, c, true); v.setUint32(p + 8, val, true); }); const at = add(b); prev.v.setUint32(prev.p, at, true); prev = { v, p: 2 + T.length * 12 }; });
    return new Blob([head, ...parts], { type: "image/tiff" });
  }
  YP.registerTool("pdf-to-tiff", {
    actionLabel: "Convert to TIFF", preload: () => Promise.all([lib.pdfjs(), K.load("pako.min.js")]),
    options: () => ui.seg("color", "Colour", [["rgb", "Colour"], ["gray", "Greyscale"], ["bw", "Black & white"]], "rgb", "Black & white is what most fax and court portals ask for.") + ui.seg("dpi", "Resolution", [["150", "150 DPI"], ["200", "200 DPI"], ["300", "300 DPI"]], "200") + ui.seg("split", "Output", [["multi", "One multi-page TIFF"], ["single", "One TIFF per page"]], "multi") + pagesField(),
    async process(files, o, ctx) {
      await K.load("pako.min.js");
      return K.each(files, ctx, "Converting", async (f, sub) => {
        const doc = await K.openPdf(f), idx = lib.parseRanges(o.pages, doc.numPages), pages = [];
        for (let k = 0; k < idx.length; k++) { ctx.check(); sub(k / idx.length, `Page ${idx[k] + 1}…`); const pg = await doc.getPage(idx[k] + 1), c = await lib.renderPage(pg, +o.dpi / 72), w = c.width, hh = c.height, p = c.getContext("2d").getImageData(0, 0, w, hh).data, lum = (i) => p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114; let g;
          if (o.color === "rgb") { const d = new Uint8Array(w * hh * 3); for (let i = 0, j = 0; i < p.length; i += 4) { d[j++] = p[i]; d[j++] = p[i + 1]; d[j++] = p[i + 2]; } g = { spp: 3, bits: 8, comp: 8, data: window.pako.deflate(d) }; }
          else if (o.color === "gray") { const d = new Uint8Array(w * hh); for (let i = 0, j = 0; i < p.length; i += 4) d[j++] = lum(i); g = { spp: 1, bits: 8, comp: 8, data: window.pako.deflate(d) }; }
          else { const rb = (w + 7) >> 3, d = []; for (let y = 0; y < hh; y++) { const row = new Uint8Array(rb); for (let x = 0; x < w; x++) if (lum((y * w + x) * 4) > 150) row[x >> 3] |= 128 >> (x & 7); packbits(row).forEach((b) => d.push(b)); } g = { spp: 1, bits: 1, comp: 32773, data: Uint8Array.from(d) }; }
          pages.push({ w, h: hh, dpi: +o.dpi, ...g }); c.width = c.height = 0; pg.cleanup(); await ctx.tick(); }
        doc.destroy(); return o.split === "multi" ? { name: K.base(f) + ".tiff", blob: tiff(pages) } : pages.map((g, k) => ({ name: `${K.base(f)}-${pad(idx[k] + 1, doc.numPages)}.tiff`, blob: tiff([g]) }));
      });
    }
  });
  const decodeTiff = async (f) => { await K.load("pako.min.js", "utif.js"); const b = await lib.buffer(f); let ifds; try { ifds = window.UTIF.decode(b); } catch (e) { ifds = []; } const out = []; for (const d of ifds) { try { window.UTIF.decodeImage(b, d); } catch (e) { continue; } if (!d.width || !d.data || !d.data.length) continue; const u = window.UTIF.toRGBA8(d), c = K.canvas(d.width, d.height), x = c.getContext("2d"), t = K.canvas(d.width, d.height, null); t.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(u.buffer, u.byteOffset, d.width * d.height * 4), d.width, d.height), 0, 0); x.drawImage(t, 0, 0); const unit = (d.t296 || [2])[0] === 3 ? 2.54 : 1, dpi = d.t282 && d.t282[0] > 20 ? d.t282[0] * unit : 0, dy = d.t283 && d.t283[0] > 20 ? d.t283[0] * unit : dpi; out.push({ c, dpi, dy, bw: (d.t258 || [8])[0] === 1 }); } if (!out.length) throw new Error(`Couldn't read “${f.name}”. It may be damaged or use an unusual TIFF format.`); return out; };
  YP.registerTool("tiff-to-pdf", {
    actionLabel: "Convert to PDF", sortable: true, preload: () => Promise.all([lib.pdfLib(), K.load("pako.min.js", "utif.js")]),
    options: () => ui.seg("out", "Output", [["one", "One combined PDF"], ["each", "One PDF per file"]], "one") + ui.select("size", "Page size", [["auto", "Same as the image"], ["a4", "A4"], ["letter", "Letter"]], "auto") + ui.seg("q", "Quality", [["0.8", "Small file"], ["0.92", "High"], ["png", "Lossless"]], "0.92") + ui.note("Multi-page TIFFs are supported: every page inside the file is included."),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib(); let doc = null, total = 0; const outs = [];
      for (let i = 0; i < files.length; i++) { ctx.check(); ctx.progress(i / files.length, `Reading ${files[i].name}…`); const pages = await decodeTiff(files[i]); if (!doc) doc = await PDFLib.PDFDocument.create();
        for (const p of pages) { const img = p.bw || o.q === "png" ? await doc.embedPng(await K.bytesOf(p.c, "image/png")) : await doc.embedJpg(await K.bytesOf(p.c, "image/jpeg", +o.q)); let w = p.dpi ? (p.c.width * 72) / p.dpi : (p.c.width * 72) / 150, hh = p.dy ? (p.c.height * 72) / p.dy : (p.c.height * 72) / 150; if (o.size === "auto") doc.addPage([w, hh]).drawImage(img, { x: 0, y: 0, width: w, height: hh }); else { let [W, H] = K.PAPER[o.size].map((m) => (m * 72) / 25.4); if (w > hh) [W, H] = [H, W]; const s = Math.min((W - 36) / w, (H - 36) / hh); w *= s; hh *= s; doc.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: (H - hh) / 2, width: w, height: hh }); } total++; p.c.width = p.c.height = 0; await ctx.tick(); }
        if (o.out === "each" || i === files.length - 1) { outs.push(await save(doc, (o.out === "each" || files.length === 1 ? K.base(files[i]) : "combined") + ".pdf")); doc = null; } }
      return { outputs: outs, title: "PDF ready!", summary: `${total} page${total > 1 ? "s" : ""} converted.` };
    }
  });
})();
