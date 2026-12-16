/* ==========================================================================
   MiThinkBot — Word tools (.docx), all in the browser
   ========================================================================== */
(function () {
  "use strict";
  const YP = window.YP, lib = YP.lib, ui = YP.ui, K = YP.kit, { h, $, $$, icon, esc } = YP;
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main", DOC = "word/document.xml";
  const pad = (i, n) => String(i).padStart(String(n).length, "0");
  const wa = (el, n) => (el ? el.getAttributeNS(W, n) ?? el.getAttribute("w:" + n) : null);
  const ptext = (p) => Array.from(p.getElementsByTagName("*")).map((e) => (e.tagName === "w:t" ? e.textContent : e.tagName === "w:tab" && e.parentNode.tagName === "w:r" ? "\t" : e.tagName === "w:br" || e.tagName === "w:cr" ? " " : "")).join("");
  const open = (f) => K.openPkg(f, DOC);

  /* ======================================================== Word → JPG / PNG */
  const toImg = (fmt) => ({
    actionLabel: "Convert to " + fmt.toUpperCase(), multiple: true, preload: () => lib.jszip().then(() => K.load("docx-preview.min.js", "html2canvas.min.js")),
    options: () => ui.seg("s", "Picture size", [["1.5", "Standard"], ["2", "Sharp"], ["3", "Print"]], "2") + (fmt === "jpg" ? ui.range("q", "JPG quality", 60, 100, 5, 90, "%") : "") + ui.input("pages", "Pages", "", 'placeholder="All pages — or e.g. 1-3"') + ui.note("Works with .docx files. Each page becomes one picture. If a font isn't on this device, a similar one is used, so page breaks can move slightly."),
    process: (files, o, ctx) => K.each(files, ctx, "Opening", async (f, sub) => {
      const all = []; await K.docxPages(f, +o.s, sub, ctx, async (c) => all.push(await lib.toBlob(c, fmt === "jpg" ? "image/jpeg" : "image/png", (o.q || 90) / 100)));
      return lib.parseRanges(o.pages, all.length).map((i) => ({ name: `${K.base(f)}${all.length > 1 ? "-" + pad(i + 1, all.length) : ""}.${fmt}`, blob: all[i] }));
    })
  });
  YP.registerTool("word-to-jpg", toImg("jpg"));
  YP.registerTool("word-to-png", toImg("png"));

  /* ---------------------------------------------------------------- docx → clean HTML */
  async function toHtml(f, pics = true) {
    await K.load("mammoth.min.js"); await open(f);
    const r = await window.mammoth.convertToHtml({ arrayBuffer: await lib.buffer(f) }, { styleMap: ["u => u", "strike => s", "p[style-name='Title'] => h1.title:fresh", "p[style-name='Subtitle'] => p.subtitle:fresh", "p[style-name='Quote'] => blockquote > p:fresh", "p[style-name='Intense Quote'] => blockquote > p:fresh"], convertImage: pics ? window.mammoth.images.dataUri : window.mammoth.images.imgElement(() => Promise.resolve({ src: "" })) });
    const d = new DOMParser().parseFromString(r.value, "text/html"); if (!pics) d.querySelectorAll("img").forEach((i) => i.remove());
    d.querySelectorAll("table").forEach((t) => { if (!t.querySelector("th") && t.rows.length > 1) Array.from(t.rows[0].cells).forEach((c) => { const th = d.createElement("th"); th.innerHTML = c.innerHTML; Array.from(c.attributes).forEach((a) => th.setAttribute(a.name, a.value)); c.replaceWith(th); }); });
    return d;
  }
  function domText(d, bullets = true) {
    const walk = (n, c) => {
      if (n.nodeType === 3) return n.data.replace(/\s+/g, " "); if (n.nodeType !== 1) return ""; const t = n.tagName, kids = (cc) => Array.from(n.childNodes).map((k) => walk(k, cc)).join("");
      if (t === "BR") return "\n"; if (t === "IMG") return ""; if (t === "TABLE") return Array.from(n.rows).map((r) => Array.from(r.cells).map((x) => walk(x, c).trim().replace(/\s*\n\s*/g, " ")).join("\t")).join("\n") + "\n\n";
      if (t === "UL" || t === "OL") { let i = 0; return Array.from(n.children).map((li) => "  ".repeat(c.d || 0) + (bullets ? (t === "OL" ? `${++i}. ` : "• ") : "") + Array.from(li.childNodes).map((k) => (/^(UL|OL)$/.test(k.tagName || "") ? "\n" + walk(k, { d: (c.d || 0) + 1 }).replace(/\n+$/, "") : walk(k, c))).join("").trim()).join("\n") + "\n\n"; }
      if (/^(P|H[1-6]|BLOCKQUOTE|DIV|LI)$/.test(t)) return kids(c).trim() + "\n\n"; return kids(c);
    };
    return walk(d.body, {}).replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }
  YP.registerTool("word-to-text", {
    actionLabel: "Convert to text", multiple: true, preload: () => K.load("mammoth.min.js"),
    options: () => ui.check("bul", "Keep bullets and numbers on lists", true) + ui.seg("eol", "Line endings", [["crlf", "Windows"], ["lf", "Mac / Linux"]], "crlf") + ui.note("Headings, paragraphs, lists and tables (tab-separated) are kept in order. Headers, footers and pictures are left out."),
    async process(files, o, ctx) { let first = ""; const outputs = await K.each(files, ctx, "Reading", async (f) => { const t = domText(await toHtml(f, false), o.bul); if (!t.trim()) throw new Error(`“${f.name}” contains no text.`); first = first || t; return K.text(K.base(f) + ".txt", o.eol === "crlf" ? t.replace(/\n/g, "\r\n") : t); }); return { outputs, prev: files.length === 1 ? first : "" }; },
    resultView: (ws, w, r) => r.prev && K.resultText(w, r.prev, "Extracted text")
  });
  YP.registerTool("word-to-html", {
    actionLabel: "Convert to HTML", multiple: true, preload: () => K.load("mammoth.min.js"),
    options: () => ui.seg("kind", "Output", [["page", "Full web page"], ["body", "Only the content code"]], "page", "Content code is what you paste into WordPress or an email editor.") + ui.check("pics", "Include pictures", true) + ui.note("You get clean code: real headings, lists, tables and links, without Word's clutter. Colours, columns and text boxes are simplified."),
    async process(files, o, ctx) { let first = ""; const outputs = await K.each(files, ctx, "Converting", async (f) => { const d = await toHtml(f, o.pics), b = d.body.innerHTML.replace(/(<\/(?:p|h[1-6]|ul|ol|table|tr|li|blockquote)>|<(?:ul|ol|table|tbody|thead)>)/g, "$1\n"); first = first || b; return K.text(K.base(f) + ".html", o.kind === "page" ? K.page(K.base(f), b, "body{max-width:820px}th{background:#f3effa}") : b, "text/html"); }); return { outputs, prev: files.length === 1 ? first.replace(/src="data:[^"]{200,}"/g, 'src="(picture)"') : "" }; },
    resultView: (ws, w, r) => r.prev && K.resultText(w, r.prev, "HTML code")
  });
  YP.registerTool("word-to-markdown", {
    actionLabel: "Convert to Markdown", multiple: true, preload: () => K.load("mammoth.min.js", "turndown.js", "turndown-gfm.js"),
    options: () => ui.seg("pics", "Pictures", [["zip", "Separate files"], ["none", "Leave out"]], "zip") + ui.seg("bul", "Bullets", [["-", "-"], ["*", "*"]], "-") + ui.note("Headings, bold, italics, lists, links and tables become standard (GitHub) Markdown."),
    async process(files, o, ctx) {
      await K.load("mammoth.min.js", "turndown.js", "turndown-gfm.js"); let first = "";
      const outputs = await K.each(files, ctx, "Converting", async (f) => {
        const d = await toHtml(f, o.pics === "zip"), outs = []; let k = 0;
        for (const im of Array.from(d.images)) { if (!im.src.startsWith("data:")) { im.remove(); continue; } const b = await (await fetch(im.src)).blob(), n = `${K.base(f)}-image-${++k}.${(b.type.split("/")[1] || "png").replace("jpeg", "jpg").replace(/\W.*/, "")}`; outs.push({ name: n, blob: b }); im.setAttribute("src", encodeURI(n)); }
        d.querySelectorAll("td p, th p").forEach((p) => { if (p.nextElementSibling) p.append(" "); p.replaceWith(...p.childNodes); });
        const T = new window.TurndownService({ headingStyle: "atx", bulletListMarker: o.bul, codeBlockStyle: "fenced", emDelimiter: "*" }); T.use(window.turndownPluginGfm.gfm);
        const md = T.turndown(d.body).replace(/^(\s*)([-*]|\d+\.) {2,3}/gm, "$1$2 ") + "\n"; first = first || md; return [K.text(K.base(f) + ".md", md, "text/markdown"), ...outs];
      });
      return { outputs, prev: files.length === 1 ? first : "" };
    },
    resultView: (ws, w, r) => r.prev && K.resultText(w, r.prev, "Markdown")
  });

  /* ======================================================== Text / HTML → Word */
  const fonts = () => ui.select("font", "Font", ["Calibri", "Arial", "Times New Roman", "Georgia", "Verdana", "Courier New", "Nirmala UI"].map((f) => [f, f]), "Calibri") + `<div class="opt-2">${ui.input("size", "Text size", "11", 'type="number" min="7" max="30"')}${ui.select("paper", "Page size", [["a4", "A4"], ["letter", "Letter"], ["legal", "Legal"]], "a4")}</div>`;
  YP.registerTool("text-to-word", {
    actionLabel: "Make Word file", noFiles: true, multiple: true, preload: lib.jszip,
    mainView: (ws, main) => K.pasteView(ws, main, { label: "Your text", placeholder: "Type or paste your text here…", exts: ".txt" }),
    options: () => ui.seg("mode", "Line breaks", [["para", "Every line is a paragraph"], ["blank", "Blank line starts a paragraph"]], "para") + ui.check("smart", "Turn ‘# Title’ and ‘- item’ lines into headings and bullets", true) + fonts(),
    validate: K.needText,
    async process(files, o, ctx) {
      const S = await K.sources(ctx.ws, files, "document.txt"), outs = [];
      for (const s of S) {
        const lines = s.text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n"); let html = "", list = null, buf = []; const flush = () => { if (buf.length) html += `<p>${buf.map((l) => esc(l).replace(/^ +/, (m) => "&nbsp;".repeat(m.length))).join("<br>")}</p>`; buf = []; }, end = () => { if (list) html += `</${list}>`; list = null; };
        lines.forEach((l) => { const m = o.smart && /^(#{1,4})\s+(.+)/.exec(l), b = o.smart && /^\s*(?:([-*•])|(\d+)[.)])\s+(.+)/.exec(l); if (m) { flush(); end(); html += `<h${m[1].length}>${esc(m[2])}</h${m[1].length}>`; } else if (b) { flush(); const t = b[1] ? "ul" : "ol"; if (list !== t) { end(); html += t === "ol" ? `<ol start="${b[2]}">` : "<ul>"; list = t; } html += `<li>${esc(b[3])}</li>`; } else { end(); if (o.mode === "para") html += `<p>${esc(l).replace(/^ +/, (q) => "&nbsp;".repeat(q.length)).replace(/\t/g, "&nbsp;&nbsp;&nbsp;&nbsp;")}</p>`; else if (l.trim()) buf.push(l); else flush(); } }); flush(); end();
        outs.push({ name: YP.baseName(s.name) + ".docx", blob: await K.htmlToDocx(html, { title: YP.baseName(s.name), font: o.font, size: +o.size || 11, paper: o.paper }) });
      }
      return outs;
    }
  });
  YP.registerTool("html-to-word", {
    actionLabel: "Convert to Word", noFiles: true, multiple: true, preload: () => Promise.all([lib.jszip(), K.load("purify.min.js")]),
    mainView: (ws, main) => K.pasteView(ws, main, { label: "Your HTML", placeholder: "<h1>Title</h1>\n<p>Paste your HTML here…</p>", exts: ".html" }),
    options: () => fonts() + ui.note("Headings, bold and coloured text, links, lists, tables and embedded pictures become real, editable Word content. Page layouts made with CSS columns or floats are simplified to one column."),
    validate: K.needText, async process(files, o, ctx) { const outs = []; for (const s of await K.sources(ctx.ws, files, "page.html")) outs.push({ name: YP.baseName(s.name) + ".docx", blob: await K.htmlToDocx(s.text, { title: YP.baseName(s.name), font: o.font, size: +o.size || 11, paper: o.paper }) }); return outs; }
  });

  /* ======================================================== merge */
  const RT = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
  async function mergeInto(A, B, brk) {
    const ctA = await K.ctypes(A), ctB = await K.ctypes(B), da = await K.xmlOf(A, DOC), db = await K.xmlOf(B, DOC), ra = da.documentElement, rb = db.documentElement, body = K.kids(ra, "w:body")[0], bb = K.kids(rb, "w:body")[0];
    const relsA = await K.rels(A, DOC), relsB = await K.rels(B, DOC), partA = (t) => (relsA.find((r) => r.type.endsWith("/" + t)) || {}).path, partB = (t) => (relsB.find((r) => r.type.endsWith("/" + t)) || {}).path; let rid = relsA.reduce((m, r) => Math.max(m, +(/\d+$/.exec(r.id) || [0])[0]), 0) + 1;
    const addRel = (o) => { const id = "rId" + rid++; relsA.push({ id, ...o }); return id; }, take = (tp, other) => { const p = partB(tp); if (!p) return null; B.file(p) && A.file(p, ""); return p; };
    // prefixes used by the second file must be declared (and stay ignorable) in the first
    Array.from(rb.attributes).forEach((a) => { if (a.name.startsWith("xmlns:") && !ra.hasAttribute(a.name)) ra.setAttributeNS("http://www.w3.org/2000/xmlns/", a.name, a.value); });
    const ig = [...new Set(((ra.getAttribute("mc:Ignorable") || "") + " " + (rb.getAttribute("mc:Ignorable") || "")).split(/\s+/).filter(Boolean))]; if (ig.length && ra.hasAttribute("xmlns:mc")) ra.setAttributeNS("http://schemas.openxmlformats.org/markup-compatibility/2006", "mc:Ignorable", ig.join(" "));
    const ensure = async (tp, ct, root) => { let p = partA(tp); if (!p) { p = `word/${tp}.xml`; A.file(p, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:${root} xmlns:w="${W}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${/notes/.test(tp) ? `<w:${tp.slice(0, -1)} w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:${tp.slice(0, -1)}><w:${tp.slice(0, -1)} w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:${tp.slice(0, -1)}>` : ""}</w:${root}>`); ctA.set(p, { override: `application/vnd.openxmlformats-officedocument.wordprocessingml.${ct}+xml` }); addRel({ type: RT + tp, target: "", path: p }); } return p; };
    // numbering
    const numMap = {}, pnB = partB("numbering"); let dn = null, pn = null;
    if (pnB && B.file(pnB)) {
      pn = await ensure("numbering", "numbering", "numbering"); dn = await K.xmlOf(A, pn); const nb = await K.xmlOf(B, pnB), root = dn.documentElement, max = (n, a) => K.by(root, n).reduce((m, e) => Math.max(m, +wa(e, a)), -1), abs = {}; let ai = max("w:abstractNum", "abstractNumId") + 1, ni = Math.max(0, max("w:num", "numId")) + 1; const firstNum = K.kids(root, "w:num")[0] || null;
      K.kids(nb.documentElement, "w:abstractNum").forEach((e) => { const c = dn.importNode(e, true); abs[wa(e, "abstractNumId")] = ai; c.setAttributeNS(W, "w:abstractNumId", ai++); K.by(c, "w:lvlPicBulletId").forEach((x) => x.remove()); K.by(c, "w:nsid").forEach((x) => x.setAttributeNS(W, "w:val", Math.floor(Math.random() * 0x7fffffff).toString(16).toUpperCase().padStart(8, "0"))); root.insertBefore(c, firstNum); });
      const tail = K.kids(root, "w:numIdMacAtCleanup")[0] || null; K.kids(nb.documentElement, "w:num").forEach((e) => { const c = dn.importNode(e, true); numMap[wa(e, "numId")] = ni; c.setAttributeNS(W, "w:numId", ni++); const a = K.kids(c, "w:abstractNumId")[0]; a.setAttributeNS(W, "w:val", abs[wa(a, "val")] ?? 0); root.insertBefore(c, tail); });
    }
    const fixNum = (root) => K.by(root, "w:numId").forEach((e) => { const v = wa(e, "val"); if (numMap[v]) e.setAttributeNS(W, "w:val", numMap[v]); });
    // styles: identical ones are shared, different ones are kept under a new name
    const sMap = {}, psB = partB("styles"), psA = partA("styles");
    if (psB && psA && B.file(psB)) {
      const sa = await K.xmlOf(A, psA), sb = await K.xmlOf(B, psB), ro = sa.documentElement, have = {}, names = new Set(); K.kids(ro, "w:style").forEach((s) => { have[wa(s, "styleId")] = s; names.add(wa(K.kids(s, "w:name")[0], "val")); });
      const norm = (s) => new XMLSerializer().serializeToString(s).replace(/ xmlns:\w+="[^"]*"/g, "").replace(/ w:rsid\w*="[^"]*"/g, "").replace(/<w:rsid[^>]*\/>/g, ""), add = [];
      K.kids(sb.documentElement, "w:style").forEach((s) => { const id = wa(s, "styleId"); if (have[id] && norm(have[id]) === norm(s)) return; let nid = id, k = 2; if (have[id]) { while (have[nid] || add.some((a) => a[1] === nid)) nid = id + "_" + k++; sMap[id] = nid; } add.push([s, nid, id]); });
      add.forEach(([s, nid, id]) => { const c = sa.importNode(s, true); c.setAttributeNS(W, "w:styleId", nid); if (nid !== id) { c.removeAttributeNS(W, "default"); const n = K.kids(c, "w:name")[0]; let nm = wa(n, "val") + " (2)", k = 3; while (names.has(nm)) nm = wa(n, "val") + ` (${k++})`; names.add(nm); n.setAttributeNS(W, "w:val", nm); K.kids(c, "w:aliases").forEach((x) => x.remove()); } ["w:basedOn", "w:next", "w:link"].forEach((t) => K.kids(c, t).forEach((e) => { const v = wa(e, "val"); if (sMap[v]) e.setAttributeNS(W, "w:val", sMap[v]); })); fixNum(c); ro.appendChild(c); });
      // the second file's "Normal" may differ: paragraphs without a style must point at the renamed default
      const def = K.kids(sb.documentElement, "w:style").find((s) => wa(s, "type") === "paragraph" && /^(1|true|on)$/.test(wa(s, "default") || "")), did = def && wa(def, "styleId"); if (did && sMap[did]) sMap.__p = sMap[did];
      A.file(psA, K.ser(sa)); if (dn) K.by(dn, "w:pStyle").forEach((e) => {});
    }
    const fixStyle = (root) => { [["w:pStyle"], ["w:rStyle"], ["w:tblStyle"]].forEach(([t]) => K.by(root, t).forEach((e) => { const v = wa(e, "val"); if (sMap[v]) e.setAttributeNS(W, "w:val", sMap[v]); })); if (sMap.__p) K.by(root, "w:p").forEach((p) => { let pp = K.kids(p, "w:pPr")[0]; if (pp && K.kids(pp, "w:pStyle").length) return; const d = p.ownerDocument; if (!pp) { pp = d.createElementNS(W, "w:pPr"); p.insertBefore(pp, p.firstChild); } const s = d.createElementNS(W, "w:pStyle"); s.setAttributeNS(W, "w:val", sMap.__p); pp.insertBefore(s, pp.firstChild); }); };
    if (dn) A.file(pn, K.ser(dn));
    // parts (pictures, headers, charts…)
    const map = {}, skip = (p) => /comments|people|settings|styles\.xml|numbering|fontTable|theme\/|glossary/i.test(p);
    const copyRel = async (r, part) => { if (r.ext) return { type: r.type, target: r.target, ext: true }; const p = await K.copyPart(B, A, ctB, ctA, r.path, map, { skip }); if (p && /(header|footer)\d*\.xml$/.test(p)) { const hd = await K.xmlOf(A, p); fixStyle(hd); fixNum(hd); A.file(p, K.ser(hd)); } return p ? { type: r.type, target: "", path: p } : null; };
    const RN = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const fixRels = async (root, list, adder) => { const m = {}; for (const el of [root, ...Array.from(root.getElementsByTagName("*"))]) for (const a of Array.from(el.attributes)) if (a.namespaceURI === RN) { if (!(a.value in m)) { const r = list.find((x) => x.id === a.value), c = r && (await copyRel(r)); m[a.value] = c ? adder(c) : null; } if (m[a.value]) a.value = m[a.value]; } };
    // foot/endnotes
    for (const tp of ["footnotes", "endnotes"]) {
      const p = partB(tp), one = tp.slice(0, -1), refs = K.by(bb, `w:${one}Reference`); if (!p || !refs.length || !B.file(p)) continue; const pa = await ensure(tp, tp, tp), fa = await K.xmlOf(A, pa), fb = await K.xmlOf(B, p), lb = await K.rels(B, p), la = await K.rels(A, pa); let next = K.by(fa, "w:" + one).reduce((m, e) => Math.max(m, +wa(e, "id")), 0) + 1, k = la.length + 900; const ids = {};
      for (const e of K.kids(fb.documentElement, "w:" + one)) { if (wa(e, "type") && wa(e, "type") !== "normal") continue; ids[wa(e, "id")] = next; const c = fa.importNode(e, true); c.setAttributeNS(W, "w:id", next++); fixStyle(c); fixNum(c); await fixRels(c, lb, (r) => { const id = "rId" + k++; la.push({ id, ...r }); return id; }); fa.documentElement.appendChild(c); }
      refs.forEach((e) => { const v = ids[wa(e, "id")]; if (v) e.setAttributeNS(W, "w:id", v); else e.remove(); }); A.file(pa, K.ser(fa)); if (la.length) K.writeRels(A, pa, la);
    }
    ["w:commentRangeStart", "w:commentRangeEnd", "w:commentReference"].forEach((t) => K.by(bb, t).forEach((e) => e.remove()));
    fixStyle(bb); fixNum(bb); await fixRels(bb, relsB, addRel);
    const top = (root, t, a) => K.by(root, t).reduce((m, e) => Math.max(m, +(a === "id" ? e.getAttribute("id") : wa(e, "id")) || 0), 0), bo = top(body, "w:bookmarkStart") + 1, po = top(body, "wp:docPr", "id") + 1;
    ["w:bookmarkStart", "w:bookmarkEnd"].forEach((t) => K.by(bb, t).forEach((e) => e.setAttributeNS(W, "w:id", +wa(e, "id") + bo))); K.by(bb, "wp:docPr").forEach((e, i) => e.setAttribute("id", po + i));
    Array.from(bb.getElementsByTagName("*")).forEach((e) => ["w14:paraId", "w14:textId"].forEach((a) => e.removeAttribute(a)));
    // sections: the first file's last section closes with a paragraph, the new file brings its own page setup
    let last = K.kids(body, "w:sectPr")[0]; const mk = (n) => da.createElementNS(W, n), endB = K.kids(bb, "w:sectPr")[0];
    if (brk !== "none" && last) { const p = mk("w:p"), pp = mk("w:pPr"), sp = mk("w:spacing"); sp.setAttributeNS(W, "w:after", "0"); sp.setAttributeNS(W, "w:line", "20"); sp.setAttributeNS(W, "w:lineRule", "exact"); pp.appendChild(sp); pp.appendChild(last); p.appendChild(pp); body.appendChild(p); }
    const firstSect = K.by(bb, "w:sectPr")[0];
    if (brk !== "none" && firstSect) {
      const hasHF = K.by(body, "w:headerReference").length || K.by(body, "w:footerReference").length;
      if (hasHF) for (const t of ["header", "footer"]) if (!K.kids(firstSect, `w:${t}Reference`).some((e) => wa(e, "type") === "default")) { let n = 1; while (A.file(`word/${t}${n}.xml`)) n++; const path = `word/${t}${n}.xml`; A.file(path, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:${t === "header" ? "hdr" : "ftr"} xmlns:w="${W}"><w:p/></w:${t === "header" ? "hdr" : "ftr"}>`); ctA.set(path, { override: `application/vnd.openxmlformats-officedocument.wordprocessingml.${t}+xml` }); const e = db.createElementNS(W, `w:${t}Reference`); e.setAttributeNS(W, "w:type", "default"); e.setAttributeNS(RN, "r:id", addRel({ type: RT + t, target: "", path })); firstSect.insertBefore(e, firstSect.firstChild); }
      let ty = K.kids(firstSect, "w:type")[0]; if (ty) ty.setAttributeNS(W, "w:val", "nextPage");
    }
    if (brk === "none") { if (last) last.remove(); Array.from(bb.childNodes).forEach((n) => { if (n !== endB) body.appendChild(da.importNode(n, true)); }); if (last) body.appendChild(last); }
    else Array.from(bb.childNodes).forEach((n) => body.appendChild(da.importNode(n, true)));
    A.file(DOC, K.ser(da)); K.writeRels(A, DOC, relsA); ctA.save();
  }
  YP.registerTool("merge-word", {
    actionLabel: "Merge Word files", multiple: true, minFiles: 2, sortable: true, preload: lib.jszip,
    options: () => ui.seg("brk", "Between files", [["page", "Start on a new page"], ["none", "Continue straight on"]], "page", "A new page also keeps each file's own page size, margins, header and footer.") + ui.input("name", "File name", "merged", 'maxlength="80"') + ui.note("Formatting, pictures, tables, lists, links and footnotes are kept. Comments are left out. Drag the files to set the order."),
    async process(files, o, ctx) {
      const A = await open(files[0]); for (let i = 1; i < files.length; i++) { ctx.check(); ctx.progress(i / files.length, `Adding ${files[i].name}…`); await mergeInto(A, await open(files[i]), o.brk); await ctx.tick(); }
      return { outputs: [{ name: (o.name.trim().replace(/[\\/:*?"<>|]/g, "-") || "merged") + ".docx", blob: await K.savePkg(A, "docx") }], title: "Files merged!", summary: `${files.length} documents in one Word file. If it has a table of contents, right-click it in Word and choose Update Field.` };
    }
  });

  /* ======================================================== split */
  async function headingIds(z) { const p = (await K.rels(z, DOC)).find((r) => /\/styles$/.test(r.type)), out = { 1: new Set(), 2: new Set() }; if (!p || !z.file(p.path)) return out; K.by(await K.xmlOf(z, p.path), "w:style").forEach((s) => { const n = (wa(K.kids(s, "w:name")[0], "val") || "").toLowerCase(), o = wa(K.by(s, "w:outlineLvl")[0], "val"); [1, 2].forEach((l) => { if (n === "heading " + l || o === String(l - 1)) out[l].add(wa(s, "styleId")); }); }); return out; }
  YP.registerTool("split-word", {
    actionLabel: "Split Word file", multiple: true, preload: lib.jszip,
    options: () => ui.seg("by", "Split at", [["h1", "Every main heading"], ["h2", "Heading 1 and 2"], ["page", "Page breaks"], ["sec", "Sections"]], "h1", "Headings must use Word's Heading styles. Page breaks means the ones added with Ctrl+Enter.") + ui.check("names", "Name each file after its heading", true) + ui.note("Every part keeps the original styles, pictures, header and footer."),
    async process(files, o, ctx) {
      return K.each(files, ctx, "Splitting", async (f, sub) => {
        const z = await open(f), d = await K.xmlOf(z, DOC), body = K.kids(d.documentElement, "w:body")[0], kids = Array.from(body.children), ids = await headingIds(z), end = kids[kids.length - 1].tagName === "w:sectPr" ? kids.pop() : null, groups = []; let cur = { items: [], title: "" };
        const push = () => { if (cur.items.length) groups.push(cur); cur = { items: [], title: "" }; };
        kids.forEach((n, i) => {
          if (n.tagName === "w:p") {
            const pp = K.kids(n, "w:pPr")[0], st = pp && wa(K.kids(pp, "w:pStyle")[0], "val"), ol = pp && wa(K.kids(pp, "w:outlineLvl")[0], "val"), lv = ids[1].has(st) || ol === "0" ? 1 : ids[2].has(st) || ol === "1" ? 2 : 0, t = ptext(n).trim();
            if (lv && t && (o.by === "h1" ? lv === 1 : o.by === "h2")) push(); else if (o.by === "page") { const br = K.by(n, "w:br").filter((b) => wa(b, "type") === "page"), before = pp && K.kids(pp, "w:pageBreakBefore").length; if (before) push(); if (br.length) { const all = Array.from(n.getElementsByTagName("*")), at = all.indexOf(br[0]), prior = all.slice(0, at).some((e) => e.tagName === "w:t" && e.textContent.trim()); br.forEach((b) => b.remove()); if (!prior) { push(); if (!ptext(n).trim() && !K.by(n, "w:drawing").length) return; } else { cur.items.push(n); push(); return; } } }
            if (!cur.title && (lv || o.by === "page" || o.by === "sec") && t) cur.title = t; cur.items.push(n); if (o.by === "sec" && pp && K.kids(pp, "w:sectPr").length) push(); return;
          }
          cur.items.push(n);
        }); push();
        const real = groups.filter((g) => g.items.some((n) => n.textContent.trim() || n.getElementsByTagName("w:drawing").length || n.tagName === "w:tbl")); if (real.length < 2) throw new Error({ h1: "No place to split was found. This document has fewer than two Heading 1 titles. Try “Page breaks”.", h2: "No place to split was found. This document has no headings made with Word's Heading styles.", page: "No page breaks were found. Only breaks added with Ctrl+Enter count, not pages that simply fill up.", sec: "This document has only one section." }[o.by]);
        const buf = await lib.buffer(f), outs = [];
        for (let g = 0; g < real.length; g++) {
          ctx.check(); sub(g / real.length, `Part ${g + 1} of ${real.length}…`); const q = await (await lib.jszip()).loadAsync(buf), it = real[g].items, nd = d.cloneNode(false), root = nd.importNode(d.documentElement, false); nd.appendChild(root); Array.from(d.documentElement.children).forEach((c) => c !== body && root.appendChild(nd.importNode(c, true))); const b = nd.importNode(body, false); root.appendChild(b); it.forEach((n) => b.appendChild(nd.importNode(n, true)));
          let sect = K.by(b, "w:sectPr"); const lastP = b.lastElementChild; let fin = null; if (lastP && K.by(lastP, "w:sectPr").length && lastP.tagName === "w:p") { fin = K.by(lastP, "w:sectPr")[0]; fin.remove(); } else { const all = K.by(body, "w:sectPr"), lastN = it[it.length - 1], nx = all.find((s) => lastN.compareDocumentPosition(s) & 4) || end; fin = nx ? nd.importNode(nx, true) : null; } if (fin) b.appendChild(fin);
          q.file(DOC, K.ser(nd)); const x = new XMLSerializer().serializeToString(root), rl = (await K.rels(q, DOC)).filter((r) => !/\/(image|hyperlink|header|footer|chart|oleObject|package|diagram\w*)$/.test(r.type) || x.includes(`"${r.id}"`)); K.writeRels(q, DOC, rl); await K.prune(q);
          const title = o.names && real[g].title.replace(/[\\/:*?"<>|\t]/g, " ").replace(/\s+/g, " ").slice(0, 60).trim(); outs.push({ name: `${pad(g + 1, real.length)} ${title || K.base(f) + " part " + (g + 1)}.docx`, blob: await K.savePkg(q, "docx") }); await ctx.tick();
        }
        return outs;
      });
    }
  });

  /* ======================================================== compare */
  const paras = async (f) => { const d = await K.xmlOf(await open(f), DOC); return K.by(d, "w:p").filter((p) => !K.by(p, "w:p").length).map((p) => { Array.from(K.by(p, "w:del")).forEach((x) => x.remove()); return ptext(p).replace(/\s+/g, " ").trim(); }).filter(Boolean); };
  YP.registerTool("compare-word", {
    actionLabel: "Compare files", multiple: true, minFiles: 2, sortable: true, limits: { maxFiles: 2 }, preload: lib.jszip,
    options: () => ui.check("nocase", "Ignore capital letters", false) + ui.check("only", "Show only the parts that changed", false) + ui.note("The first file is the <b>old</b> version and the second is the <b>new</b> one. Wording is compared, not fonts or colours."),
    async process(files, o, ctx) {
      ctx.progress(0.2, "Reading both files…"); let [a, b] = [await paras(files[0]), await paras(files[1])]; if (o.nocase) { a = a.map((s) => s.toLowerCase()); b = b.map((s) => s.toLowerCase()); } ctx.progress(0.5, "Finding the changes…"); await ctx.tick(); const d = K.compareParas(a, b), n = d.added + d.removed + d.changed; let html = d.html; if (o.only) html = (html.match(/<p class="(?:chg|add|rem)">[\s\S]*?<\/p>/g) || []).join("");
      const s = n ? `${d.changed} paragraph${d.changed === 1 ? "" : "s"} changed, ${d.added} added, ${d.removed} removed` : "No differences in the wording", head = `<h1>Changes</h1><p>${esc(files[0].name)} → ${esc(files[1].name)}</p><p>${s}.</p>`, w = html.replace(/<ins>/g, '<ins style="color:#0b7a46">').replace(/<del>/g, '<del style="color:#c4002f">');
      return { outputs: [{ name: "changes.docx", blob: await K.htmlToDocx(head + w, { title: "Changes" }) }, K.text("changes.html", K.page("Changes", head + html), "text/html")], title: n ? "Changes found!" : "The wording is identical", summary: s, cmp: n ? K.diffCss + `<div class="diff">${html}</div>` : "" };
    },
    resultView: (ws, w, r) => r.cmp && K.resultHtml(w, r.cmp)
  });

  /* ======================================================== compress */
  YP.registerTool("compress-word", {
    actionLabel: "Compress Word file", multiple: true, preload: lib.jszip,
    options: () => ui.seg("lv", "Compression", [["2000:0.82", "Light"], ["1400:0.7", "Balanced"], ["960:0.5", "Smallest"]], "1400:0.7", "Pictures take most of the space in a Word file, so they are what gets smaller.") + ui.note("Text, tables and layout aren't touched."),
    process: (files, o, ctx) => K.each(files, ctx, "Compressing", async (f, sub) => { const [m, q] = o.lv.split(":"), z = await open(f); await K.shrinkMedia(z, "word/media/", { max: +m, q: +q }, sub); const b = await K.savePkg(z, "docx"); return { name: K.base(f) + "-compressed.docx", before: f.size, blob: b.size < f.size ? b : f.slice(0, f.size, K.TYPES.docx) }; })
  });

  /* ======================================================== page counter */
  YP.registerTool("word-page-counter", {
    actionLabel: "Count pages", multiple: true, preload: lib.jszip,
    options: () => ui.note("Shows pages, words, characters, paragraphs, tables and pictures for every file, with a total."),
    async process(files, o, ctx) {
      const rows = []; await K.each(files, ctx, "Counting", async (f, sub) => {
        const z = await open(f), d = await K.xmlOf(z, DOC), app = z.file("docProps/app.xml") ? await K.xmlOf(z, "docProps/app.xml") : null, g = (n) => { const e = app && app.getElementsByTagName(n)[0]; return e ? +e.textContent : 0; }, byWord = app && /Microsoft.*Word/i.test((app.getElementsByTagName("Application")[0] || {}).textContent || ""), t = K.by(d, "w:p").filter((p) => !K.by(p, "w:p").length).map(ptext), all = t.join("\n"), words = all.split(/\s+/).filter(Boolean).length; let pages = byWord ? g("Pages") : 0, how = "counted by Word"; if (!pages || (pages === 1 && words > 900)) { pages = await K.docxPages(f, 0.5, sub, ctx, async () => {}); how = "measured here"; }
        rows.push([f.name, pages, words, all.replace(/\n/g, "").length, t.filter((s) => s.trim()).length, K.by(d, "w:tbl").length, K.by(d, "w:drawing").length + K.by(d, "w:pict").length, how]);
      });
      const H = ["File", "Pages", "Words", "Characters", "Paragraphs", "Tables", "Pictures", "Page count"], sum = H.map((_, i) => (i ? (i < 7 ? rows.reduce((a, r) => a + r[i], 0) : "") : "Total")), list = rows.length > 1 ? [...rows, sum] : rows, n = (v) => (typeof v === "number" ? v.toLocaleString("en-IN") : esc(v));
      return { outputs: [K.text("word-count.csv", "﻿" + [H, ...list].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n"), "text/csv")], title: `${sum[1]} page${sum[1] === 1 ? "" : "s"}`, summary: `${n(sum[2])} words · about ${Math.max(1, Math.round(sum[2] / 220))} min to read`, html: `<div class="table-wrap" style="margin-bottom:20px"><table class="data"><tr>${H.map((c) => `<th>${c}</th>`).join("")}</tr>${list.map((r) => `<tr>${r.map((c) => `<td>${n(c)}</td>`).join("")}</tr>`).join("")}</table></div>` };
    }
  });
})();
