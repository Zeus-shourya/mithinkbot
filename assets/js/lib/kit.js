/* ==========================================================================
   MiThinkBot kit — shared engines for the Word / Excel / PowerPoint / PDF packs
   Everything runs in the browser; nothing is uploaded.
   ========================================================================== */
(function () {
  "use strict";
  const YP = window.YP, lib = YP.lib, { h, $, $$, esc, icon } = YP;
  const V = YP.root + "assets/vendor/";
  const K = (YP.kit = {});

  /* ---------------------------------------------------------------- basics */
  K.load = async (...files) => { for (const f of files) await YP.loadScript(V + f); };
  K.x = (s) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  K.parse = (s) => {
    const d = new DOMParser().parseFromString(s, "application/xml");
    if (d.getElementsByTagName("parsererror").length) throw new Error("The file contains damaged XML and can't be read.");
    return d;
  };
  K.ser = (d) => { const s = new XMLSerializer().serializeToString(d); return s.startsWith("<?xml") ? s : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + s; };
  K.text = (name, s, type = "text/plain") => ({ name, blob: new Blob([s], { type: type + ";charset=utf-8" }) });
  K.TYPES = {
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  };
  K.base = (f) => YP.baseName(f.name);
  K.by = (root, name) => Array.from(root.getElementsByTagName(name)); // prefixed tag name, e.g. "w:p"
  K.kids = (el, name) => Array.from(el.children).filter((c) => c.tagName === name);
  K.today = () => { const t = new Date(); return new Date(t - t.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  K.dmy = (s) => (/^\d{4}-\d\d-\d\d$/.test(s || "") ? s.split("-").reverse().join("-") : s || "");
  K.bytesOf = async (canvas, type = "image/jpeg", q = 0.9) => new Uint8Array(await (await lib.toBlob(canvas, type, q)).arrayBuffer());
  K.canvas = (w, hh, bg = "#fff") => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh)); if (bg) { const x = c.getContext("2d"); x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); } return c; };
  K.each = async (files, ctx, label, fn) => {
    const outs = [];
    for (let i = 0; i < files.length; i++) {
      ctx.check();
      const sub = (fr, t) => ctx.progress((i + Math.min(1, fr)) / files.length, (files.length > 1 ? `File ${i + 1}/${files.length} · ` : "") + (t || label));
      sub(0.02, `${label} ${files[i].name}…`);
      const r = await fn(files[i], sub, i);
      if (r) outs.push(...[].concat(r));
      await ctx.tick();
    }
    return outs;
  };
  K.resultText = (wrap, text, title = "Result") => {
    const box = h("div", { class: "card", style: { maxWidth: "900px", margin: "0 auto 22px" } });
    box.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:10px"><h3 style="margin:0">${esc(title)}</h3><button class="btn btn-sm btn-soft" type="button" data-copy>${icon("copy")} Copy</button></div><textarea class="input text-out" spellcheck="false" aria-label="${esc(title)}"></textarea>`;
    $("textarea", box).value = text.slice(0, 400000);
    $("[data-copy]", box).onclick = () => K.copy(text);
    wrap.insertBefore(box, wrap.querySelector(".result-list"));
  };
  K.copy = async (t) => { try { await navigator.clipboard.writeText(t); } catch (e) { const a = h("textarea", {}); a.value = t; document.body.appendChild(a); a.select(); document.execCommand("copy"); a.remove(); } YP.toast("Copied.", "ok"); };
  K.resultHtml = (wrap, html) => wrap.insertBefore(h("div", { class: "card", style: { margin: "0 auto 22px", overflowX: "auto" }, html }), wrap.querySelector(".result-list"));

  /* ---------------------------------------------------------------- Office packages (docx / xlsx / pptx are ZIPs) */
  K.openPkg = async (file, main) => {
    const JSZip = await lib.jszip();
    let z;
    try { z = await JSZip.loadAsync(await lib.buffer(file)); } catch (e) { throw new Error(`“${file.name}” isn't a modern Office file. Open it in Office and save it as .docx, .xlsx or .pptx first.`); }
    if (main && !z.file(main)) throw new Error(`“${file.name}” doesn't look like the right kind of file for this tool.`);
    return z;
  };
  K.xmlOf = async (z, path) => K.parse(await z.file(path).async("string"));
  K.savePkg = (z, kind) => z.generateAsync({ type: "blob", mimeType: K.TYPES[kind], compression: "DEFLATE", compressionOptions: { level: 9 } });
  K.relsPath = (p) => p.replace(/([^/]+)$/, "_rels/$1.rels");
  K.resolve = (from, target) => {
    if (target.startsWith("/")) return target.slice(1);
    const a = from.split("/").slice(0, -1);
    target.split("/").forEach((s) => (s === ".." ? a.pop() : s !== "." && a.push(s)));
    return a.join("/");
  };
  K.relative = (from, to) => {
    const a = from.split("/").slice(0, -1), b = to.split("/");
    while (a.length && b.length > 1 && a[0] === b[0]) { a.shift(); b.shift(); }
    return "../".repeat(a.length) + b.join("/");
  };
  K.rels = async (z, part) => {
    const p = K.relsPath(part);
    if (!z.file(p)) return [];
    return K.by(await K.xmlOf(z, p), "Relationship").map((r) => ({ id: r.getAttribute("Id"), type: r.getAttribute("Type"), target: r.getAttribute("Target"), ext: r.getAttribute("TargetMode") === "External", path: r.getAttribute("TargetMode") === "External" ? null : K.resolve(part, r.getAttribute("Target")) }));
  };
  K.writeRels = (z, part, rels) => z.file(K.relsPath(part), '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels.map((r) => `<Relationship Id="${r.id}" Type="${K.x(r.type)}" Target="${K.x(r.ext ? r.target : K.relative(part, r.path))}"${r.ext ? ' TargetMode="External"' : ""}/>`).join("") + "</Relationships>");
  /* content types */
  K.ctypes = async (z) => {
    const d = await K.xmlOf(z, "[Content_Types].xml"), root = d.documentElement, ns = root.namespaceURI;
    return {
      get(path) {
        const o = K.by(root, "Override").find((e) => e.getAttribute("PartName") === "/" + path);
        if (o) return { override: o.getAttribute("ContentType") };
        const e = K.by(root, "Default").find((x) => x.getAttribute("Extension").toLowerCase() === YP.ext(path));
        return { def: e ? e.getAttribute("ContentType") : null };
      },
      set(path, t) {
        if (t.override) { const e = d.createElementNS(ns, "Override"); e.setAttribute("PartName", "/" + path); e.setAttribute("ContentType", t.override); root.appendChild(e); }
        else if (t.def && !K.by(root, "Default").some((x) => x.getAttribute("Extension").toLowerCase() === YP.ext(path))) { const e = d.createElementNS(ns, "Default"); e.setAttribute("Extension", YP.ext(path)); e.setAttribute("ContentType", t.def); root.insertBefore(e, root.firstChild); }
      },
      drop(path) { K.by(root, "Override").filter((e) => e.getAttribute("PartName") === "/" + path).forEach((e) => e.remove()); },
      save() { z.file("[Content_Types].xml", K.ser(d)); }
    };
  };
  /* copy a part and everything it points to from package A into B with fresh names; returns the new path */
  K.copyPart = async (A, B, ctA, ctB, path, map, opts = {}) => {
    if (map[path]) return map[path];
    if (opts.skip && opts.skip(path)) return null;
    if (opts.reuse && opts.reuse(path)) return opts.reuse(path);
    if (!A.file(path)) return null;
    const m = path.match(/^(.*\/)([^/]*?)(\d*)(\.[^.]+)$/) || [null, "", path, "", ""];
    let n = 1, np;
    do { np = `${m[1]}${m[2]}${n++}${m[4]}`; } while (B.file(np) || Object.values(map).includes(np));
    map[path] = np;
    B.file(np, await A.file(path).async("uint8array"));
    ctB.set(np, ctA.get(path));
    const rels = await K.rels(A, path);
    if (rels.length) {
      const out = [];
      for (const r of rels) {
        if (r.ext) { out.push(r); continue; }
        const to = await K.copyPart(A, B, ctA, ctB, r.path, map, opts);
        if (to) out.push({ ...r, path: to });
      }
      K.writeRels(B, np, out);
    }
    return np;
  };
  /* delete parts nobody references any more (used after splitting) */
  K.prune = async (z) => {
    const keep = new Set(["[Content_Types].xml"]), q = (await K.rels(z, "")).map((r) => r.path).filter(Boolean);
    keep.add("_rels/.rels");
    while (q.length) {
      const p = q.pop();
      if (!p || keep.has(p) || !z.file(p)) continue;
      keep.add(p);
      if (z.file(K.relsPath(p))) { keep.add(K.relsPath(p)); (await K.rels(z, p)).forEach((r) => r.path && q.push(r.path)); }
    }
    const ct = await K.ctypes(z);
    Object.keys(z.files).forEach((p) => { if (!z.files[p].dir && !keep.has(p)) { z.remove(p); ct.drop(p); } });
    ct.save();
  };
  const origRels = K.rels;
  K.rels = async (z, part) => (part === "" ? K.by(await K.xmlOf(z, "_rels/.rels"), "Relationship").map((r) => ({ id: r.getAttribute("Id"), type: r.getAttribute("Type"), target: r.getAttribute("Target"), ext: r.getAttribute("TargetMode") === "External", path: r.getAttribute("TargetMode") === "External" ? null : r.getAttribute("Target").replace(/^\//, "") })) : origRels(z, part));

  /* shrink pictures inside an Office file; file names and types stay the same so nothing breaks */
  K.shrinkMedia = async (z, folder, { max, q }, sub) => {
    const pics = Object.keys(z.files).filter((p) => p.startsWith(folder) && /\.(jpe?g|png)$/i.test(p));
    let saved = 0;
    for (let i = 0; i < pics.length; i++) {
      sub(0.1 + (0.75 * i) / Math.max(1, pics.length), `Optimising picture ${i + 1} of ${pics.length}…`);
      const u8 = await z.file(pics[i]).async("uint8array"), png = /png$/i.test(pics[i]);
      if (u8.length < 12000) continue;
      let img; try { img = await createImageBitmap(new Blob([u8], { type: png ? "image/png" : "image/jpeg" })); } catch (e) { continue; }
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = K.canvas(img.width * s, img.height * s, png ? null : "#fff"), x = c.getContext("2d");
      x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height);
      let out = await K.bytesOf(c, png ? "image/png" : "image/jpeg", q);
      if (png) { // photos saved as PNG: fewer colours per channel compress far better and look the same
        const d = x.getImageData(0, 0, c.width, c.height), p = d.data, step = q < 0.6 ? 16 : 8;
        for (let k = 0; k < p.length; k++) if (k % 4 !== 3) p[k] = Math.min(255, Math.round(p[k] / step) * step);
        x.putImageData(d, 0, 0);
        const o2 = await K.bytesOf(c, "image/png"); if (o2.length < out.length) out = o2;
      }
      if (out.length < u8.length * 0.95) { z.file(pics[i], out); saved += u8.length - out.length; }
    }
    return saved;
  };

  /* ---------------------------------------------------------------- text diff (Myers, with a size guard) */
  K.diff = (a, b) => {
    let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++;
    let ea = a.length, eb = b.length; while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    const A = a.slice(s, ea), B = b.slice(s, eb), out = a.slice(0, s).map((t) => ["=", t]);
    const N = A.length, M = B.length;
    if (N * M > 2.5e7) { A.forEach((t) => out.push(["-", t])); B.forEach((t) => out.push(["+", t])); }
    else if (N || M) {
      const W = M + 1, L = new Uint32Array((N + 1) * W);
      for (let i = N - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--) L[i * W + j] = A[i] === B[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
      let i = 0, j = 0;
      while (i < N && j < M) { if (A[i] === B[j]) { out.push(["=", A[i]]); i++; j++; } else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) out.push(["-", A[i++]]); else out.push(["+", B[j++]]); }
      while (i < N) out.push(["-", A[i++]]);
      while (j < M) out.push(["+", B[j++]]);
    }
    a.slice(ea).forEach((t) => out.push(["=", t]));
    return out;
  };
  const tok = (s) => s.match(/\s+|[\p{L}\p{M}\p{N}_]+|[^\s\p{L}\p{M}\p{N}_]/gu) || [];
  const mark = (ops) => ops.map(([k, t]) => (k === "=" ? esc(t) : k === "-" ? `<del>${esc(t)}</del>` : `<ins>${esc(t)}</ins>`)).join("").replace(/<\/del><del>|<\/ins><ins>/g, "");
  /* compare two lists of paragraphs → {html, added, removed, changed} */
  K.compareParas = (a, b) => {
    const ops = K.diff(a, b); let html = "", added = 0, removed = 0, changed = 0;
    for (let i = 0; i < ops.length;) {
      if (ops[i][0] === "=") { html += `<p>${esc(ops[i][1]) || "&nbsp;"}</p>`; i++; continue; }
      const del = [], ins = [];
      while (i < ops.length && ops[i][0] !== "=") { (ops[i][0] === "-" ? del : ins).push(ops[i][1]); i++; }
      for (let k = 0; k < Math.max(del.length, ins.length); k++) {
        if (del[k] != null && ins[k] != null) {
          const w = K.diff(tok(del[k]), tok(ins[k])), same = w.filter((o) => o[0] === "=").reduce((n, o) => n + o[1].trim().length, 0);
          if (same > Math.min(del[k].length, ins[k].length) * 0.35) { changed++; html += `<p class="chg">${mark(w)}</p>`; continue; }
        }
        if (del[k] != null) { removed++; html += `<p class="rem"><del>${esc(del[k])}</del></p>`; }
        if (ins[k] != null) { added++; html += `<p class="add"><ins>${esc(ins[k])}</ins></p>`; }
      }
    }
    return { html, added, removed, changed };
  };
  K.page = (title, body, css = "") => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>\n<style>body{font:15px/1.6 Calibri,"Segoe UI",Arial,sans-serif;color:#1f1a3d;max-width:980px;margin:24px auto;padding:0 16px}ins{background:#c9f7dc;text-decoration:none;border-radius:3px}del{background:#ffd3dc;border-radius:3px}.chg{border-left:3px solid #ffae2b;padding-left:10px}.add{border-left:3px solid #12b886;padding-left:10px}.rem{border-left:3px solid #e5364f;padding-left:10px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}img{max-width:100%}${css}</style></head><body>\n${body}\n</body></html>`;
  K.diffCss = `<style>.diff ins{background:#c9f7dc;color:#0b3d26;text-decoration:none;border-radius:3px}.diff del{background:#ffd3dc;color:#5c0d1c;border-radius:3px}.diff p{margin:0 0 6px}.diff .chg{border-left:3px solid #ffae2b;padding-left:10px}.diff .add{border-left:3px solid #12b886;padding-left:10px}.diff .rem{border-left:3px solid #e5364f;padding-left:10px}.diff{max-height:560px;overflow:auto}</style>`;

  /* ---------------------------------------------------------------- HTML → paginated PDF (isolated frame, selectable text) */
  const PAPER = (K.PAPER = { a4: [210, 297], letter: [215.9, 279.4], a3: [297, 420], a5: [148, 210], legal: [215.9, 355.6] });
  K.BASECSS = `html,body{margin:0;background:#fff;color:#1c1c22}body{font:11pt/1.55 Calibri,"Segoe UI","Nirmala UI",Arial,sans-serif;overflow-wrap:anywhere}h1{font-size:22pt;line-height:1.2;margin:0 0 10pt}h2{font-size:16pt;line-height:1.25;margin:16pt 0 7pt}h3{font-size:13pt;margin:13pt 0 5pt}h4,h5,h6{font-size:11pt;margin:11pt 0 4pt}p,ul,ol,table,pre,blockquote{margin:0 0 9pt}ul,ol{padding-left:22pt}li{margin-bottom:3pt}table{border-collapse:collapse}td,th{border:1px solid #b9b5c8;padding:4pt 7pt;text-align:left;vertical-align:top}th{background:#f3effa}pre{background:#f5f3fa;padding:8pt 10pt;border-radius:4pt;white-space:pre-wrap;font:9.5pt/1.5 Consolas,"Courier New",monospace}code{font-family:Consolas,"Courier New",monospace;background:#f5f3fa;padding:0 3pt}pre code{padding:0;background:none}blockquote{border-left:3pt solid #8a3ffc;padding:2pt 0 2pt 12pt;color:#555;margin-left:0}img{max-width:100%;height:auto}hr{border:0;border-top:1px solid #ccc;margin:14pt 0}a{color:#1f4fbf}`;
  K.frame = async (html, widthPx, css = "") => {
    await K.load("purify.min.js");
    const clean = window.DOMPurify.sanitize(html, { WHOLE_DOCUMENT: true, ADD_TAGS: ["style"], FORBID_TAGS: ["script", "iframe", "object", "embed", "form"], ADD_ATTR: ["target"] });
    const f = h("iframe", { sandbox: "allow-same-origin", style: { position: "fixed", left: "-12000px", top: "0", width: widthPx + "px", height: "1200px", border: "0" } });
    document.body.appendChild(f);
    await new Promise((res) => { f.onload = res; f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>${K.BASECSS}${css}</style></head><body></body></html>`; });
    const d = f.contentDocument, src = new DOMParser().parseFromString(clean, "text/html");
    src.querySelectorAll("style").forEach((s) => d.head.appendChild(d.importNode(s, true)));
    Array.from(src.body.childNodes).forEach((n) => d.body.appendChild(d.importNode(n, true)));
    if (src.body.getAttribute("style")) d.body.setAttribute("style", src.body.getAttribute("style"));
    d.body.style.margin = "0"; d.body.style.width = widthPx + "px"; d.body.style.boxSizing = "border-box";
    await Promise.all(Array.from(d.images).map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 8000); }))));
    await YP.sleep(60);
    return f;
  };
  /* text lines with positions, used for page cuts and for the invisible selectable layer */
  const linesOf = (d) => {
    const out = [], w = d.createTreeWalker(d.body, 4), r = d.createRange();
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      let t = n.data; if (!t.trim()) continue; if (d.defaultView.getComputedStyle(n.parentElement).textTransform === "uppercase" && t.toUpperCase().length === t.length) t = t.toUpperCase();
      const re = /\S+/g; let m, cur = null;
      while ((m = re.exec(t))) {
        r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        const b = r.getBoundingClientRect(); if (!b.width || !b.height) continue;
        const y = b.top + d.defaultView.scrollY;
        if (cur && Math.abs(cur.y - y) < 3 && b.left >= cur.x) { cur.t += " " + m[0]; cur.w = b.right - cur.x; cur.h = Math.max(cur.h, b.height); }
        else { cur = { t: m[0], x: b.left, y, w: b.width, h: b.height }; out.push(cur); }
      }
    }
    return out;
  };
  K.htmlToPdf = async (html, { paper = "a4", land = false, margin = 15, scale = 2, title = "", css = "", sub = () => {}, ctx } = {}) => {
    await K.load("html2canvas.min.js"); const PDFLib = await lib.pdfLib();
    let [pw, ph] = Array.isArray(paper) ? paper : PAPER[paper]; if (land) [pw, ph] = [ph, pw];
    const px = 96 / 25.4, cw = Math.round((pw - margin * 2) * px), ch = Math.floor((ph - margin * 2) * px);
    const f = await K.frame(html, cw, css);
    try {
      const d = f.contentDocument, total = Math.ceil(d.documentElement.scrollHeight > d.body.scrollHeight ? Math.max(d.body.scrollHeight, d.body.offsetHeight) : d.body.scrollHeight);
      if (!d.body.textContent.trim() && !d.images.length) throw new Error("There's nothing to convert — the page is empty.");
      f.style.height = Math.max(1200, total) + "px"; await YP.sleep(30);
      const wide = Math.max(cw, d.body.scrollWidth), fit = cw / wide, pageH = ch / fit;
      const lines = linesOf(d), solid = lines.map((l) => [l.y, l.y + l.h]).concat(Array.from(d.querySelectorAll("img,tr,svg,canvas")).map((e) => { const b = e.getBoundingClientRect(); return [b.top, b.bottom]; })).filter((b) => b[1] - b[0] < pageH * 0.9);
      const forced = Array.from(d.querySelectorAll("[data-break]")).map((e) => e.getBoundingClientRect().top);
      const cuts = [0];
      while (cuts[cuts.length - 1] < total - 2 && cuts.length < 600) {
        const a = cuts[cuts.length - 1]; let e = Math.min(total, a + pageH);
        const fb = forced.find((y) => y > a + 2 && y < e); if (fb) e = fb;
        else if (e < total) for (let g = 0; g < 60; g++) { const hit = solid.find((b) => b[0] < e - 0.5 && b[1] > e + 0.5 && b[0] > a + 4); if (!hit) break; e = hit[0] - 0.5; }
        cuts.push(e > a + 4 ? e : Math.min(total, a + pageH));
      }
      const pdf = await PDFLib.PDFDocument.create(), font = await pdf.embedFont(PDFLib.StandardFonts.Helvetica), k = 0.75 * fit, mpt = margin * 72 / 25.4, W = pw * 72 / 25.4, H = ph * 72 / 25.4;
      for (let i = 0; i + 1 < cuts.length; i++) {
        ctx && ctx.check(); sub(0.1 + (0.85 * i) / (cuts.length - 1), `Drawing page ${i + 1} of ${cuts.length - 1}…`);
        const a = cuts[i], hh = cuts[i + 1] - a; if (hh < 3 && i) continue;
        const c = await window.html2canvas(d.body, { scale, y: a, height: hh, width: wide, windowWidth: wide, windowHeight: total, scrollX: 0, scrollY: 0, backgroundColor: "#ffffff", useCORS: true, logging: false });
        const page = pdf.addPage([W, H]), img = await pdf.embedJpg(await K.bytesOf(c, "image/jpeg", 0.93)); c.width = c.height = 0;
        page.drawImage(img, { x: mpt, y: H - mpt - hh * k, width: wide * k, height: hh * k });
        lines.forEach((l) => { const mid = l.y + l.h / 2; if (mid >= a && mid < a + hh) K.ghost(page, font, l.t, mpt + l.x * k, H - mpt - (l.y - a + l.h * 0.8) * k, l.w * k, l.h * k); });
        ctx && await ctx.tick();
      }
      pdf.setProducer("MiThinkBot"); if (title) pdf.setTitle(title);
      return { blob: lib.pdfBlob(await pdf.save()), pages: pdf.getPageCount() };
    } finally { f.remove(); }
  };
  /* invisible but selectable text (skipped for scripts the standard PDF fonts can't encode) */
  K.ghost = (page, font, t, x, y, w, hh) => {
    t = t.replace(/₹\s*/g, "Rs ").replace(/[^\x20-\x7e\xa0-\xff–—‘’“”•…€™]/g, ""); // the built-in PDF font has only Latin letters
    try { const u = font.widthOfTextAtSize(t, 1); if (!u || !t.trim()) return; page.drawText(t, { x, y, size: Math.max(1, Math.min(hh * 1.2, w / u)), font, opacity: 0 }); } catch (e) { /* not encodable */ }
  };

  /* ---------------------------------------------------------------- Word → page images */
  /* docx-preview mixes "linked" character styles into paragraphs and ignores automatic spacing; Word does neither */
  const docxFix = async (file) => {
    const z = await (await lib.jszip()).loadAsync(await lib.buffer(file));
    for (const p of ["word/styles.xml", "word/document.xml"]) {
      if (!z.file(p)) continue; let s = await z.file(p).async("string");
      if (p === "word/styles.xml") s = s.replace(/<w:link w:val="[^"]*"\s*\/>/g, "");
      if (p === "word/document.xml") { // no automatic space between items of the same list
        const P = s.split(/(<w:p[ >][\s\S]*?<\/w:p>)/), num = P.map((x, i) => (i % 2 ? (/<w:numId w:val="(\d+)"/.exec(x.split("</w:pPr>")[0]) || [])[1] : null));
        for (let i = 1; i < P.length; i += 2) if (num[i]) [["before", -2], ["after", 2]].forEach(([d, j]) => { if (num[i + j] === num[i] && !P[i + j / 2].trim()) P[i] = P[i].replace(new RegExp(` w:${d}Autospacing="(1|true|on)"`), "").replace(new RegExp(` w:${d}="[^"]*"`), ` w:${d}="0"`); });
        s = P.join("");
      }
      s = s.replace(/<w:spacing [^>]*Autospacing="(1|true|on)"[^>]*>/g, (m) => ["before", "after"].reduce((v, d) => (new RegExp(`w:${d}Autospacing="(1|true|on)"`).test(v) ? v.replace(new RegExp(` w:${d}="[^"]*"`), "").replace("<w:spacing", `<w:spacing w:${d}="280"`) : v), m));
      z.file(p, s);
    }
    const app = z.file("docProps/app.xml") ? +(/<Pages>(\d+)</.exec(await z.file("docProps/app.xml").async("string")) || [])[1] || 0 : 0; // page count saved by Word
    return { data: await z.generateAsync({ type: "arraybuffer" }), pages: app };
  };
  K.docxPages = async (file, S, sub, ctx, onPage) => {
    await lib.jszip(); await K.load("docx-preview.min.js", "html2canvas.min.js");
    const host = h("div", { class: "docx-host", style: { position: "fixed", left: "-10000px", top: "0", width: "1100px", background: "#fff", color: "#000" } });
    document.body.appendChild(host);
    try {
      let saved = 0;
      try { const fx = await docxFix(file); saved = fx.pages; await window.docx.renderAsync(fx.data, host, null, { className: "docx", inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false, renderHeaders: true, renderFooters: true, renderFootnotes: true, useBase64URL: true }); }
      catch (e) { throw new Error(`Couldn't read “${file.name}”. Make sure it's a .docx file (not .doc), then try again.`); }
      await document.fonts.ready; await YP.sleep(60);
      const secs = $$("section.docx", host); let n = 0;
      const over = saved && secs.reduce((t, e) => t + Math.ceil(e.offsetHeight / (parseFloat(getComputedStyle(e).minHeight) || 1e9) - 0.01), 0) > saved; // more pages than Word counted
      if (!secs.length) throw new Error("This document appears to be empty.");
      for (let s = 0; s < secs.length; s++) {
        ctx && ctx.check(); sub(0.05 + (0.9 * s) / secs.length, `Rendering page ${n + 1}…`);
        const sec = secs[s], st = getComputedStyle(sec), wpx = sec.offsetWidth, hpx = parseFloat(st.minHeight) || wpx * 1.414;
        const c = await window.html2canvas(sec, { scale: S, backgroundColor: "#ffffff", useCORS: true, logging: false });
        const PH = Math.round(hpx * S), pt = (parseFloat(st.paddingTop) || 0) * S, pb = (parseFloat(st.paddingBottom) || 0) * S;
        let y = 0, k = 0;
        // a page that runs over by a few lines (browser fonts are slightly taller than Word's) is eased to fit, so the page count stays Word's
        if (over && c.height > PH + 2 && c.height <= PH * 1.12) {
          const p = K.canvas(c.width, PH), r = PH / c.height; p.getContext("2d").drawImage(c, (c.width * (1 - r)) / 2, 0, c.width * r, PH);
          await onPage(p, n++, wpx * 0.75, hpx * 0.75); p.width = p.height = 0; y = c.height;
        }
        while (y < c.height - 2 && k < 200) {
          const all = k === 0 && c.height <= PH + 2; let end = all ? c.height : Math.min(c.height, y + (k === 0 ? PH - pb : PH - pt - pb));
          if (!all && end < c.height) end = K.blankRow(c, end, y + (end - y) * 0.7);
          const p = K.canvas(c.width, PH); p.getContext("2d").drawImage(c, 0, y, c.width, end - y, 0, k ? pt : 0, c.width, end - y);
          await onPage(p, n++, wpx * 0.75, hpx * 0.75); p.width = p.height = 0;
          y = end; k++;
        }
        c.width = c.height = 0; ctx && await ctx.tick();
      }
      return n;
    } finally { host.remove(); }
  };
  K.blankRow = (c, y, minY) => {
    const a = Math.max(0, Math.floor(minY)), b = Math.floor(y), d = c.getContext("2d").getImageData(0, a, c.width, b - a + 1).data;
    for (let r = b - a; r >= 0; r--) { let ok = true; for (let i = r * c.width * 4, e = i + c.width * 4; i < e; i += 12) if (d[i] < 240 || d[i + 1] < 240 || d[i + 2] < 240) { ok = false; break; } if (ok) return a + r; }
    return b;
  };

  /* ---------------------------------------------------------------- HTML (DOM) → .docx */
  const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const color = (v) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v || ""); if (m) return [1, 2, 3].map((i) => (+m[i]).toString(16).padStart(2, "0")).join("").toUpperCase(); const x = /^#([0-9a-f]{6})$/i.exec(v || ""); return x ? x[1].toUpperCase() : null; };
  K.htmlToDocx = async (html, { title = "Document", font = "Calibri", size = 11, paper = "a4" } = {}) => {
    const JSZip = await lib.jszip(); await K.load("purify.min.js");
    const doc = new DOMParser().parseFromString(window.DOMPurify.sanitize(html, { WHOLE_DOCUMENT: true }), "text/html");
    const rels = [], media = [], nums = [0]; let pid = 1;
    const [pw, ph] = PAPER[paper].map((m) => Math.round(m * 56.6929)), maxPx = (pw - 2880) / 15;
    const rel = (type, target, ext) => { const id = "rId" + (rels.length + 10); rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${K.x(target)}"${ext ? ' TargetMode="External"' : ""}/>`); return id; };
    const BLOCK = /^(P|DIV|H[1-6]|UL|OL|LI|TABLE|PRE|BLOCKQUOTE|HR|SECTION|ARTICLE|HEADER|FOOTER|MAIN|NAV|ASIDE|FIGURE|FIGCAPTION|DL|DT|DD|ADDRESS|DETAILS|SUMMARY)$/;
    const rpr = (p) => `<w:rPr>${p.link ? '<w:rStyle w:val="Hyperlink"/>' : ""}${p.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : ""}${p.b ? "<w:b/>" : ""}${p.i ? "<w:i/>" : ""}${p.s ? "<w:strike/>" : ""}${p.color ? `<w:color w:val="${p.color}"/>` : ""}${p.sz ? `<w:sz w:val="${p.sz}"/>` : ""}${p.u ? '<w:u w:val="single"/>' : ""}${p.hl ? `<w:shd w:val="clear" w:color="auto" w:fill="${p.hl}"/>` : ""}${p.va ? `<w:vertAlign w:val="${p.va}"/>` : ""}</w:rPr>`;
    const run = (t, p) => (t ? `<w:r>${rpr(p)}<w:t xml:space="preserve">${K.x(t)}</w:t></w:r>` : "");
    const picture = async (el) => {
      const src = el.getAttribute("src") || ""; let blob;
      try { blob = await (await fetch(src)).blob(); } catch (e) { return run(`[${el.alt || "image"}]`, { i: 1 }); }
      let img; try { img = await lib.loadImage(blob); } catch (e) { return ""; }
      let ext = { "image/png": "png", "image/jpeg": "jpeg", "image/gif": "gif" }[blob.type];
      if (!ext) { const c = K.canvas(img.naturalWidth || 300, img.naturalHeight || 150, null); c.getContext("2d").drawImage(img, 0, 0); blob = await lib.toBlob(c, "image/png"); ext = "png"; }
      const n = media.length + 1, name = `image${n}.${ext}`; media.push([name, blob]);
      let w = +el.getAttribute("width") || img.naturalWidth || 300, hh = +el.getAttribute("height") || w * (img.naturalHeight / img.naturalWidth); if (w > maxPx) { hh *= maxPx / w; w = maxPx; }
      const cx = Math.round(w * 9525), cy = Math.round(hh * 9525), id = rel("image", "media/" + name);
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${pid++}" name="${name}" descr="${K.x(el.alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${pid++}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    };
    const inline = async (nodes, p) => {
      let out = "";
      for (const n of nodes) {
        if (n.nodeType === 3) { if (p.pre) out += n.data.replace(/\n$/, "").split("\n").map((l) => run(l, p)).join("<w:r><w:br/></w:r>"); else out += run(n.data.replace(/[ \t\r\n\f]+/g, " "), p); continue; }
        if (n.nodeType !== 1) continue;
        const t = n.tagName, s = n.style || {}, q = { ...p };
        if (t === "BR") { out += "<w:r><w:br/></w:r>"; continue; }
        if (t === "IMG") { out += await picture(n); continue; }
        if (/^(STYLE|SCRIPT|TITLE|META|LINK|HEAD)$/.test(t)) continue;
        if (/^(B|STRONG|TH)$/.test(t) || /^(bold|[6-9]00)$/.test(s.fontWeight)) q.b = 1;
        if (/^(I|EM|CITE)$/.test(t) || s.fontStyle === "italic") q.i = 1;
        if (/^(U|INS)$/.test(t) || /underline/.test(s.textDecoration)) q.u = 1;
        if (/^(S|DEL|STRIKE)$/.test(t) || /line-through/.test(s.textDecoration)) q.s = 1;
        if (/^(CODE|KBD|SAMP|TT)$/.test(t)) q.code = 1;
        if (t === "MARK") q.hl = "FFF3A3"; if (t === "SUB") q.va = "subscript"; if (t === "SUP") q.va = "superscript";
        if (color(s.color)) q.color = color(s.color); if (color(s.backgroundColor)) q.hl = color(s.backgroundColor);
        const fs = /^([\d.]+)(pt|px)$/.exec(s.fontSize || ""); if (fs) q.sz = Math.round(fs[1] * (fs[2] === "pt" ? 2 : 1.5));
        if (t === "A" && /^(https?:|mailto:|tel:)/i.test(n.getAttribute("href") || "")) { q.link = 1; out += `<w:hyperlink r:id="${rel("hyperlink", n.getAttribute("href"), true)}">${await inline(n.childNodes, q)}</w:hyperlink>`; continue; }
        out += await inline(n.childNodes, q);
      }
      return out;
    };
    const para = (runs, ppr = "") => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}${runs}</w:p>`;
    const blocks = async (nodes, c) => {
      let out = "", buf = [];
      const flush = async (ppr) => { const r = await inline(buf, c.p || {}); buf = []; if (r.replace(/<w:t[^>]*>\s*<\/w:t>/g, "").match(/<w:(t|drawing|br)/)) out += para(r, ppr || c.ppr); };
      for (const n of nodes) {
        if (n.nodeType !== 1 || !BLOCK.test(n.tagName)) { if (n.nodeType === 3 && !n.data.trim() && !buf.length) continue; buf.push(n); continue; }
        await flush();
        const t = n.tagName, al = (n.style && n.style.textAlign) || n.getAttribute("align"), jc = { center: "center", right: "right", justify: "both" }[al];
        const brk = n.hasAttribute("data-break") || /page|always/.test(n.style.breakBefore + n.style.pageBreakBefore) ? "<w:pageBreakBefore/>" : "";
        const J = jc ? `<w:jc w:val="${jc}"/>` : "";
        if (/^H[1-6]$/.test(t)) out += para(await inline(n.childNodes, {}), `<w:pStyle w:val="Heading${t[1]}"/>${brk}${J}`);
        else if (t === "HR") out += para("", '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BBBBBB"/></w:pBdr>');
        else if (t === "PRE") out += para(await inline(n.childNodes, { pre: 1, code: 1, sz: 19 }), '<w:shd w:val="clear" w:color="auto" w:fill="F5F3FA"/>');
        else if (t === "UL" || t === "OL") {
          const lv = Math.min(8, (c.level ?? -1) + 1); let id = 1; if (t === "OL") { nums.push(+n.getAttribute("start") || 1); id = nums.length; }
          for (const li of n.children) if (li.tagName === "LI") out += await blocks(li.childNodes, { ...c, level: lv, ppr: `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${lv}"/><w:numId w:val="${id}"/></w:numPr>` });
        } else if (t === "TABLE") {
          const rows = Array.from(n.rows), cols = Math.max(1, ...rows.map((r) => Array.from(r.cells).reduce((a, x) => a + x.colSpan, 0))), cw = Math.floor((pw - 2880) / cols), open = {};
          out += `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${cw}"/>`.repeat(cols)}</w:tblGrid>`;
          for (const r of rows) {
            let tr = "", col = 0; const cells = Array.from(r.cells);
            while (col < cols) {
              if (open[col] && open[col].n > 0) { const o = open[col]; o.n--; tr += `<w:tc><w:tcPr><w:tcW w:w="${cw * o.s}" w:type="dxa"/>${o.s > 1 ? `<w:gridSpan w:val="${o.s}"/>` : ""}<w:vMerge/></w:tcPr><w:p/></w:tc>`; col += o.s; continue; }
              const x = cells.shift(); if (!x) { tr += `<w:tc><w:tcPr><w:tcW w:w="${cw}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`; col++; continue; }
              const sp = Math.min(x.colSpan, cols - col), th = x.tagName === "TH"; if (x.rowSpan > 1) open[col] = { n: x.rowSpan - 1, s: sp };
              const bg = color(x.style.backgroundColor) || (th ? "F3EFFA" : null), j2 = { center: "center", right: "right" }[x.style.textAlign || x.getAttribute("align")];
              const body = await blocks(x.childNodes, { p: th ? { b: 1 } : {}, ppr: `<w:spacing w:after="0"/>${j2 ? `<w:jc w:val="${j2}"/>` : ""}` });
              tr += `<w:tc><w:tcPr><w:tcW w:w="${cw * sp}" w:type="dxa"/>${sp > 1 ? `<w:gridSpan w:val="${sp}"/>` : ""}${x.rowSpan > 1 ? '<w:vMerge w:val="restart"/>' : ""}${bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : ""}</w:tcPr>${body && !/<\/w:tbl>$/.test(body) ? body : body + "<w:p/>"}</w:tc>`; col += sp;
            }
            out += `<w:tr>${tr}</w:tr>`;
          }
          out += "</w:tbl>" + para("", '<w:spacing w:after="60"/>');
        } else if (t === "BLOCKQUOTE") out += await blocks(n.childNodes, { ...c, ppr: '<w:pStyle w:val="Quote"/>' });
        else if (t === "P" || Array.from(n.childNodes).every((k) => k.nodeType !== 1 || !BLOCK.test(k.tagName))) { const r = await inline(n.childNodes, c.p || {}); if (r || t === "P") out += para(r, (c.ppr || "") + brk + (c.ppr && /jc/.test(c.ppr) ? "" : J)); }
        else out += (brk ? para("", brk) : "") + await blocks(n.childNodes, c);
      }
      await flush();
      return out;
    };
    const body = await blocks(doc.body.childNodes, {});
    const z = new JSZip(), R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/", HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const hs = [32, 26, 24, 22, 22, 22].map((z2, i) => `<w:style w:type="paragraph" w:styleId="Heading${i + 1}"><w:name w:val="heading ${i + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${i}"/></w:pPr><w:rPr><w:b/><w:color w:val="2E294E"/><w:sz w:val="${z2}"/></w:rPr></w:style>`).join("");
    const lvl = (ol) => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${ol ? ["decimal", "lowerLetter", "lowerRoman"][i % 3] : "bullet"}"/><w:lvlText w:val="${ol ? `%${i + 1}.` : ["•", "◦", "▪"][i % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join("");
    z.file("[Content_Types].xml", HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>');
    z.file("_rels/.rels", HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
    z.file("docProps/core.xml", HEAD + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${K.x(title)}</dc:title></cp:coreProperties>`);
    z.file("word/document.xml", HEAD + `<w:document ${W_NS}><w:body>${body || "<w:p/>"}<w:sectPr><w:pgSz w:w="${pw}" w:h="${ph}"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`);
    z.file("word/_rels/document.xml.rels", HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}numbering" Target="numbering.xml"/>${rels.join("")}</Relationships>`);
    z.file("word/numbering.xml", HEAD + `<w:numbering ${W_NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${lvl(false)}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${lvl(true)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${nums.slice(1).map((st, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/>${Array.from({ length: 9 }, (_, l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="${st}"/></w:lvlOverride>`).join("")}</w:num>`).join("")}</w:numbering>`);
    z.file("word/styles.xml", HEAD + `<w:styles ${W_NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="Nirmala UI"/><w:sz w:val="${size * 2}"/><w:szCs w:val="${size * 2}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>${hs}<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:ind w:left="720"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="8A3FFC"/></w:pBdr><w:ind w:left="360"/></w:pPr><w:rPr><w:i/><w:color w:val="555555"/></w:rPr></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="AAAAAA"/>`).join("")}</w:tblBorders></w:tblPr></w:style></w:styles>`);
    media.forEach(([n, b]) => z.file("word/media/" + n, b));
    return K.savePkg(z, "docx");
  };

  /* ---------------------------------------------------------------- PDF helpers */
  K.openPdf = async (file) => { try { return await lib.openPdfjs(file); } catch (e) { throw new Error(e.name === "PasswordException" ? `“${file.name}” is password-protected. Unlock it first with Unlock PDF.` : `“${file.name}” doesn't look like a valid PDF. Try Repair PDF.`); } };
  K.vbox = (page) => {
    let b; try { b = page.getCropBox(); } catch (e) {} if (!b || !b.width) { const s = page.getSize(); b = { x: 0, y: 0, width: s.width, height: s.height }; }
    const R = ((page.getRotation().angle % 360) + 360) % 360, w = b.width, hh = b.height;
    return { R, w, h: hh, box: b, W: R % 180 ? hh : w, H: R % 180 ? w : hh, map: (x, y) => { const p = R === 90 ? [w - y, x] : R === 180 ? [w - x, hh - y] : R === 270 ? [y, hh - x] : [x, y]; return [p[0] + b.x, p[1] + b.y]; } };
  };
  /* a page of another PDF as a reusable vector stamp, rotation and crop respected */
  K.stamp = async (PDFLib, out, page) => {
    const B = K.vbox(page), b = B.box; let e = null;
    try { e = await out.embedPage(page, { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height }); } catch (err) { /* blank page without contents */ }
    return { W: B.W, H: B.H, draw(pg, x, y, s) {
      if (!e) return; const w = B.w * s, hh = B.h * s, R = B.R;
      const [px, py] = R === 90 ? [x, y + w] : R === 180 ? [x + w, y + hh] : R === 270 ? [x + hh, y] : [x, y];
      pg.drawPage(e, { x: px, y: py, width: w, height: hh, rotate: PDFLib.degrees(R === 90 ? -90 : R === 270 ? 90 : R) });
    } };
  };
  /* render pages, change the picture, rebuild the PDF with an invisible selectable text layer */
  K.rasterPdf = async (file, { dpi = 150, q = 0.85, paint, pages, text = true, sub, ctx }) => {
    const P = await lib.pdfjs(), PDFLib = await lib.pdfLib(), src = await K.openPdf(file), out = await PDFLib.PDFDocument.create(), font = await out.embedFont(PDFLib.StandardFonts.Helvetica);
    const idx = lib.parseRanges(pages, src.numPages), keep = pages ? await lib.openPdfLib(file) : null;
    for (let i = 0; i < src.numPages; i++) {
      ctx.check(); sub(i / src.numPages, `Page ${i + 1} of ${src.numPages}…`);
      if (!idx.includes(i)) { out.addPage((await out.copyPages(keep, [i]))[0]); continue; }
      const pg = await src.getPage(i + 1), vp = pg.getViewport({ scale: 1 }), c = await lib.renderPage(pg, dpi / 72);
      if (paint) await paint(c, pg);
      const page = out.addPage([vp.width, vp.height]); page.drawImage(await out.embedJpg(await K.bytesOf(c, "image/jpeg", q)), { x: 0, y: 0, width: vp.width, height: vp.height });
      if (text) (await pg.getTextContent()).items.forEach((it) => { if (!it.str || !it.str.trim()) return; const m = P.Util.transform(vp.transform, it.transform); if (Math.abs(m[1]) < 0.01) K.ghost(page, font, it.str, m[4], vp.height - m[5], it.width, Math.hypot(m[2], m[3])); });
      c.width = c.height = 0; pg.cleanup(); await ctx.tick();
    }
    src.destroy(); out.setProducer("MiThinkBot");
    return out.save();
  };
  /* lines of text on a PDF page with box, size and weight */
  K.pdfLines = async (page) => {
    const P = await lib.pdfjs(), vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent(), its = [];
    tc.items.forEach((it) => { if (!it.str || !it.str.trim()) return; const m = P.Util.transform(vp.transform, it.transform), st = tc.styles[it.fontName] || {}; let nm = "", t3 = false; try { const fo = page.commonObjs.get(it.fontName); nm = fo.name || ""; t3 = !!fo.isType3Font; } catch (e) {} its.push({ t: it.str, x: m[4], y: m[5], w: it.width, h: Math.hypot(m[2], m[3]), rot: Math.abs(m[1]) > 0.01 || m[0] < 0, t3, bold: /bold|black|heavy/i.test(nm), italic: /italic|oblique/i.test(nm), fam: st.fontFamily || "sans-serif" }); });
    its.sort((a, b) => (Math.abs(a.y - b.y) < Math.min(a.h, b.h) * 0.5 ? a.x - b.x : a.y - b.y));
    const out = [];
    its.forEach((i) => { const L = out[out.length - 1], gap = L ? i.x - (L.x + L.w) : 0; if (L && !i.rot && !L.rot && Math.abs(L.y - i.y) < Math.min(L.h, i.h) * 0.5 && gap < i.h * 1.6 && gap > -i.h && L.bold === i.bold) { L.t += (gap > i.h * 0.15 && !/\s$/.test(L.t) && !/^\s/.test(i.t) ? " " : "") + i.t; L.w = i.x + i.w - L.x; L.h = Math.max(L.h, i.h); } else out.push({ ...i }); });
    return { lines: out, W: vp.width, H: vp.height };
  };
  /* page picture with the text left out (so real text can be laid on top) */
  K.renderNoText = async (page, scale) => {
    const vp = page.getViewport({ scale }), c = K.canvas(vp.width, vp.height), x = c.getContext("2d", { alpha: false });
    ["fillText", "strokeText"].forEach((k) => { const o = x[k].bind(x); x[k] = (...a) => { const m = x.getTransform(); if (Math.abs(m.b) > Math.abs(m.a) * 0.02 || m.a < 0) o(...a); }; });
    await page.render({ canvasContext: x, viewport: vp }).promise;
    return c;
  };
  /* page browser used by the visual tools: canvas + overlay layer, page n of N */
  K.pager = (main, doc, { title = "", onShow }) => {
    const box = h("div", { class: "pager" });
    box.innerHTML = `<div class="ws-files-head"><h3>${esc(title)}</h3><div class="row" style="gap:6px"><button class="icon-btn sm" type="button" data-p="-1" aria-label="Previous page"><span style="display:inline-grid;transform:rotate(180deg)">${icon("arrow")}</span></button><span class="muted" data-n style="font-size:.86rem;min-width:88px;text-align:center"></span><button class="icon-btn sm" type="button" data-p="1" aria-label="Next page">${icon("arrow")}</button></div></div><div class="pager-stage"><div class="pager-page"><canvas></canvas><div class="pager-layer"></div></div></div>`;
    main.appendChild(box);
    const P = { i: 0, canvas: $("canvas", box), layer: $(".pager-layer", box), pageEl: $(".pager-page", box), doc };
    P.show = async (i) => {
      P.i = Math.max(0, Math.min(doc.numPages - 1, i)); $("[data-n]", box).textContent = `Page ${P.i + 1} of ${doc.numPages}`;
      const pg = await doc.getPage(P.i + 1), vp = pg.getViewport({ scale: 1 }); P.W = vp.width; P.H = vp.height;
      await lib.renderPage(pg, Math.min(1400 / vp.width, 1400 / vp.height, 2), P.canvas); await onShow(P);
    };
    $$("[data-p]", box).forEach((b) => (b.onclick = () => P.show(P.i + +b.dataset.p)));
    P.ready = Promise.resolve().then(() => P.show(0));
    return P;
  };
  /* drag helper: calls fn(x, y) in 0..1 of the page layer */
  K.drag = (e, layer, fn, end) => {
    e.preventDefault(); const r = layer.getBoundingClientRect(), f = (v) => Math.max(0, Math.min(1, v));
    const mv = (ev) => fn(f((ev.clientX - r.left) / r.width), f((ev.clientY - r.top) / r.height));
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); end && end(); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  };
  /* paste a text OR pick files */
  K.pasteView = (ws, main, { label, placeholder, exts, rows = 16 }) => {
    ws.txt = ws.txt || ""; const n = ws.files.length;
    main.innerHTML = `<div class="ws-files-head"><h3>${n ? `${n} file${n > 1 ? "s" : ""} loaded` : esc(label)}</h3><div class="row" style="gap:6px"><button class="btn btn-sm btn-soft" type="button" data-pick>${icon("upload")} ${n ? "Add files" : "Open file"}</button>${n ? `<button class="btn btn-sm btn-ghost" type="button" data-clr>${icon("trash")} Clear</button>` : ""}</div></div>`;
    $("[data-pick]", main).onclick = () => ws.input.click();
    if (n) { $("[data-clr]", main).onclick = () => { ws.files = []; ws.renderFiles(); }; const l = h("div", { class: "file-list" }); ws.files.forEach((f, i) => l.appendChild(ws.fileCard(f, i))); main.appendChild(l); return; }
    const t = h("textarea", { class: "input text-out", spellcheck: "false", "aria-label": label, placeholder, style: { minHeight: rows * 24 + "px" } });
    t.value = ws.txt; t.oninput = () => { ws.txt = t.value; ws.onText && ws.onText(); }; main.appendChild(t);
    main.appendChild(h("p", { class: "hint", text: `Paste or type here, or drop ${exts} files.` }));
  };
  K.readText = async (f) => {
    const b = new Uint8Array(await lib.buffer(f));
    if (b[0] === 255 && b[1] === 254) return new TextDecoder("utf-16le").decode(b.subarray(2));
    if (b[0] === 254 && b[1] === 255) return new TextDecoder("utf-16be").decode(b.subarray(2));
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch (e) { return new TextDecoder("windows-1252").decode(b); }
  };
  K.sources = async (ws, files, name) => (files.length ? Promise.all(files.map(async (f) => ({ name: f.name, text: await K.readText(f) }))) : [{ name, text: ws.txt || "" }]);
  K.needText = (files, o, ws) => (files.length || (ws.txt || "").trim() ? null : "Paste something first, or add a file.");
  K.rgb = (PDFLib, hex) => { const n = parseInt(hex.slice(1), 16); return PDFLib.rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
  K.tokens = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m));
  /* stamp text in visual page space; scripts the PDF fonts can't encode are drawn as a small picture */
  K.drawText = async (PDFLib, doc, page, font, t, { x, y, size, color = "#1F1A3D", align = "left", cache = {} }) => {
    if (!t) return; const B = K.vbox(page), rot = PDFLib.degrees(B.R); let w, pic;
    try { w = font.widthOfTextAtSize(t, size); } catch (e) {
      const k = t + size + color; if (!cache[k]) { const S = 4, c = K.canvas(4, 4, null), g = c.getContext("2d"), f = `${size * S}px "Nirmala UI","Noto Sans","Segoe UI",Arial,sans-serif`; g.font = f; c.width = Math.ceil(g.measureText(t).width) + 4; c.height = Math.ceil(size * S * 1.5); g.font = f; g.fillStyle = color; g.textBaseline = "alphabetic"; g.fillText(t, 2, size * S * 1.1); cache[k] = { img: await doc.embedPng(await K.bytesOf(c, "image/png")), w: c.width / S, h: c.height / S }; }
      pic = cache[k]; w = pic.w;
    }
    const vx = align === "center" ? x - w / 2 : align === "right" ? x - w : x, [ux, uy] = B.map(vx, pic ? y - size * 0.4 : y);
    if (pic) page.drawImage(pic.img, { x: ux, y: uy, width: pic.w, height: pic.h, rotate: rot }); else page.drawText(t, { x: ux, y: uy, size, font, color: K.rgb(PDFLib, color), rotate: rot });
  };

  /* ---------------------------------------------------------------- Excel: one way in, formatting kept */
  K.book = async (file) => {
    await K.load("exceljs.min.js");
    const wb = new window.ExcelJS.Workbook(), ext = YP.ext(file.name);
    try {
      if (ext === "xlsx" || ext === "xlsm") await wb.xlsx.load(await lib.buffer(file));
      else if ((ext === "csv" || ext === "tsv") && K.csvBook) return await K.csvBook(file); // keeps leading zeros, long IDs and Indian dates
      else { await K.load("xlsx-0.20.3.full.min.js"); const X = window.XLSX, src = ext === "csv" ? X.read(await file.text(), { type: "string", raw: false, cellDates: false }) : X.read(await lib.buffer(file), { type: "array", cellDates: false }); await wb.xlsx.load(X.write(src, { type: "array", bookType: "xlsx" })); }
    } catch (e) { console.warn(e); throw new Error(`Couldn't read “${file.name}” as a spreadsheet. Password-protected or damaged files can't be opened.`); }
    if (!wb.worksheets.length) throw new Error(`“${file.name}” has no worksheets.`);
    return wb;
  };
  K.saveBook = async (wb) => new Blob([await wb.xlsx.writeBuffer()], { type: K.TYPES.xlsx });
  K.val = (c) => { // plain value of an ExcelJS cell
    let v = c.value; if (v && typeof v === "object" && !(v instanceof Date)) { if ("result" in v || "formula" in v || "sharedFormula" in v) v = v.result ?? ""; else if (v.richText) v = v.richText.map((r) => r.text).join(""); else if (v.hyperlink) v = v.text && v.text.richText ? v.text.richText.map((r) => r.text).join("") : v.text ?? v.hyperlink; } if (v && v.error) v = v.error; return v == null ? "" : v;
  };
  K.freeze = (ws) => ws.eachRow((r) => r.eachCell((c) => { const v = c.value; if (v && typeof v === "object" && ("formula" in v || "sharedFormula" in v)) c.value = v.result == null ? null : v.result.error ? String(v.result.error) : v.result; })); // formulas → values
  K.copySheet = (src, wb, name) => {
    let n = name.replace(/[\\/*?:[\]]/g, " ").slice(0, 31) || "Sheet", k = 2; const b = n; while (wb.worksheets.some((w) => w.name.toLowerCase() === n.toLowerCase())) n = b.slice(0, 27) + ` (${k++})`;
    const ws = wb.addWorksheet(n, { views: src.views, pageSetup: src.pageSetup, properties: src.properties });
    (src.columns || []).forEach((c, i) => { if (c && c.width) ws.getColumn(i + 1).width = c.width; if (c && c.hidden) ws.getColumn(i + 1).hidden = true; });
    src.eachRow({ includeEmpty: true }, (r, i) => { const t = ws.getRow(i); if (r.height) t.height = r.height; if (r.hidden) t.hidden = true; r.eachCell({ includeEmpty: true }, (c, j) => { if (c.isMerged && c.master !== c) return; const d = t.getCell(j); d.value = c.value && c.value.sharedFormula ? { formula: c.formula, result: c.result } : c.value; if (c.style) d.style = JSON.parse(JSON.stringify(c.style)); }); });
    Object.keys(src._merges || {}).forEach((m) => { try { ws.mergeCells(src._merges[m].range || m); } catch (e) {} });
    return ws;
  };
  /* worksheet → HTML table with the look kept (bold, colours, widths, merges, number formats) */
  K.sheetHtml = (ws, fmt) => {
    const argb = (c) => (c && c.argb ? "#" + c.argb.slice(-6) : null), show = (c) => { try { return fmt(c); } catch (e) { return String(K.val(c)); } };
    let rows = 0, cols = 0; ws.eachRow((r, i) => r.eachCell((c, j) => { if (K.val(c) !== "" || (c.fill && c.fill.pattern === "solid")) { rows = Math.max(rows, i); cols = Math.max(cols, j); } }));
    if (!rows) return null; let h2 = `<table class="sheet"><colgroup>${Array.from({ length: cols }, (_, j) => `<col style="width:${Math.round((ws.getColumn(j + 1).width || 9) * 7.2 + 5)}px">`).join("")}</colgroup>`;
    const spans = {}; Object.values(ws._merges || {}).forEach((m) => (spans[m.tl] = [m.bottom - m.top + 1, m.right - m.left + 1]));
    for (let i = 1; i <= rows; i++) {
      h2 += "<tr>";
      for (let j = 1; j <= cols; j++) {
        const c = ws.getRow(i).getCell(j); if (c.isMerged && c.master !== c) continue; const f = c.font || {}, a = c.alignment || {}, v = K.val(c), s = [];
        if (f.bold) s.push("font-weight:700"); if (f.italic) s.push("font-style:italic"); if (f.underline) s.push("text-decoration:underline"); if (f.size) s.push(`font-size:${f.size}pt`); if (argb(f.color)) s.push("color:" + argb(f.color));
        if (c.fill && c.fill.type === "pattern" && c.fill.pattern === "solid" && argb(c.fill.fgColor)) s.push("background:" + argb(c.fill.fgColor)); s.push("text-align:" + (a.horizontal || (typeof v === "number" || v instanceof Date ? "right" : "left")));
        const sp = spans[c.address]; h2 += `<td${sp ? ` rowspan="${sp[0]}" colspan="${sp[1]}"` : ""} style="${s.join(";")}">${esc(show(c)).replace(/\n/g, "<br>")}</td>`;
      }
      h2 += "</tr>";
    }
    return { html: h2 + "</table>", rows, cols };
  };
  K.SHEETCSS = "table.sheet{border-collapse:collapse;table-layout:fixed;font:11pt Calibri,'Segoe UI',Arial,sans-serif;background:#fff;color:#000}table.sheet td{border:1px solid #d4d4d4;padding:2px 5px;height:19px;overflow:hidden;vertical-align:bottom;white-space:pre-wrap;overflow-wrap:break-word}";
  /* display text like Excel shows it, using SheetJS' number formatter */
  K.fmt = async () => { await K.load("xlsx-0.20.3.full.min.js"); const S = { format: (f, v) => YP.numText(f, v) }; return (c) => { const v = K.val(c); if (v === "") return ""; if (v instanceof Date) { const n = (v.getTime() - Date.UTC(1899, 11, 30)) / 864e5; return S.format(c.numFmt && c.numFmt !== "General" ? c.numFmt : "dd-mmm-yyyy", n); } if (typeof v === "number") return S.format(c.numFmt || "General", v); return String(v); }; };
  K.styleHead = (row) => row.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF541388" } }; });
  K.fitCols = (ws) => ws.columns.forEach((c) => { let m = 8; c.eachCell({ includeEmpty: false }, (x) => { m = Math.max(m, Math.min(60, String(x.value && x.value.formula ? x.value.result ?? "" : K.val(x)).length + 2)); }); c.width = m; });

  /* ---------------------------------------------------------------- rupees in words (Indian system) */
  const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"], TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : ""));
  const intWords = (n) => { if (!n) return "Zero"; const p = []; const cr = Math.floor(n / 1e7), lk = Math.floor(n / 1e5) % 100, th = Math.floor(n / 1e3) % 100, hd = Math.floor(n / 100) % 10, r = n % 100; if (cr) p.push(intWords(cr) + " Crore"); if (lk) p.push(two(lk) + " Lakh"); if (th) p.push(two(th) + " Thousand"); if (hd) p.push(ONES[hd] + " Hundred"); if (r) p.push(two(r)); return p.join(" "); };
  K.words = (v) => { const s = String(v).replace(/[,₹\s]/g, ""), m = /^(-?)(\d*)(?:\.(\d+))?$/.exec(s); if (!m || (!m[2] && !m[3])) return null; let r = +(m[2] || 0), p = Math.round(+("0." + (m[3] || 0)) * 100); if (p === 100) { r++; p = 0; } if (!Number.isSafeInteger(r)) return null; return (m[1] && (r || p) ? "Minus " : "") + (r || !p ? intWords(r) + (r === 1 ? " Rupee" : " Rupees") : "") + (p ? (r ? " and " : "") + two(p) + " Paise" : "") + " Only"; };
  K.inr = (v) => (+v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
})();
