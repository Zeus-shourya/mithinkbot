/* ==========================================================================
   MiThinkBot — PowerPoint tools (.pptx), all in the browser
   ========================================================================== */
(function () {
  "use strict";
  const YP = window.YP, lib = YP.lib, ui = YP.ui, K = YP.kit, { h, $, $$, icon, esc } = YP;
  const PRES = "ppt/presentation.xml", RN = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const pad = (i, n) => String(i).padStart(String(n).length, "0");
  const open = (f) => K.openPkg(f, PRES);
  /* slides in show order: [{path, relId, el}] */
  async function slides(z) { const d = await K.xmlOf(z, PRES), rels = await K.rels(z, PRES); return { d, rels, list: K.by(d, "p:sldId").map((el) => { const id = el.getAttributeNS(RN, "id") || el.getAttribute("r:id"); return { el, id, path: (rels.find((r) => r.id === id) || {}).path }; }).filter((s) => s.path && z.file(s.path)) }; }
  const paraText = (root) => K.by(root, "a:p").map((p) => Array.from(p.getElementsByTagName("*")).map((e) => (e.tagName === "a:t" ? e.textContent : e.tagName === "a:br" ? "\n" : "")).join("")).filter((t) => t.trim());
  /* text boxes of a slide, title first, then top to bottom */
  function boxes(d) { return K.by(d, "p:sp").concat(K.by(d, "p:graphicFrame")).map((s) => { const ph = K.by(s, "p:ph")[0], t = ph && ph.getAttribute("type"), o = K.by(s, "a:off")[0]; return { title: t === "title" || t === "ctrTitle", skip: /^(sldNum|dt|ftr)$/.test(t || ""), y: o ? +o.getAttribute("y") : ph ? 1 : 0, table: s.tagName === "p:graphicFrame", lines: s.tagName === "p:graphicFrame" ? K.by(s, "a:tr").map((r) => K.by(r, "a:tc").map((c) => paraText(c).join(" ")).join("\t")) : paraText(s) }; }).filter((b) => b.lines.length && !b.skip).sort((a, b) => b.title - a.title || a.y - b.y); }

  /* keep only `keep` (array of indexes, in the new order) */
  async function pick(z, keep) {
    const S = await slides(z), list = K.by(S.d, "p:sldIdLst")[0], gone = S.list.filter((_, i) => !keep.includes(i)), paths = new Set(gone.map((g) => g.path)); S.list.forEach((s) => s.el.remove()); keep.forEach((i) => list.appendChild(S.list[i].el));
    K.by(S.d, "p:custShowLst").forEach((e) => e.remove()); K.by(S.d, "p:ext").forEach((e) => { if (e.getElementsByTagName("p14:sectionLst").length) e.remove(); }); K.by(S.d, "p:extLst").forEach((e) => { if (!e.children.length) e.remove(); });
    z.file(PRES, K.ser(S.d)); K.writeRels(z, PRES, S.rels.filter((r) => !gone.some((g) => g.id === r.id)));
    for (const i of keep) { const p = S.list[i].path, r = await K.rels(z, p), bad = r.filter((x) => x.path && paths.has(x.path)); if (!bad.length) continue; const d = await K.xmlOf(z, p), ids = bad.map((b) => b.id); Array.from(d.getElementsByTagName("*")).forEach((e) => { if (/^a:hlink/.test(e.tagName) && ids.includes(e.getAttributeNS(RN, "id"))) e.remove(); }); z.file(p, K.ser(d)); K.writeRels(z, p, r.filter((x) => !bad.includes(x))); }
    if (gone.length) await K.prune(z);
  }

  /* ======================================================== compress */
  YP.registerTool("compress-powerpoint", {
    actionLabel: "Compress PowerPoint", multiple: true, preload: lib.jszip,
    options: () => ui.seg("lv", "Compression", [["2200:0.85", "Light"], ["1600:0.72", "Balanced"], ["1100:0.5", "Smallest"]], "1600:0.72", "Balanced still looks sharp on a projector.") + ui.note("Only the pictures get smaller. Text, animations, videos and layout aren't touched."),
    process: (files, o, ctx) => K.each(files, ctx, "Compressing", async (f, sub) => { const [m, q] = o.lv.split(":"), z = await open(f); await K.shrinkMedia(z, "ppt/media/", { max: +m, q: +q }, sub); const b = await K.savePkg(z, "pptx"); return { name: K.base(f) + "-compressed.pptx", before: f.size, blob: b.size < f.size ? b : f.slice(0, f.size, K.TYPES.pptx) }; })
  });

  /* ======================================================== merge */
  async function mergeInto(A, B) {
    const SA = await slides(A), SB = await slides(B), ctA = await K.ctypes(A), ctB = await K.ctypes(B), d = SA.d, root = d.documentElement, P = root.namespaceURI, map = {}, nmA = (SA.rels.find((r) => /\/notesMaster$/.test(r.type)) || {}).path;
    let rid = SA.rels.reduce((m, r) => Math.max(m, +(/\d+$/.exec(r.id) || [0])[0]), 0) + 1; const addRel = (type, path) => { const id = "rId" + rid++; SA.rels.push({ id, type, target: "", path }); return id; };
    const opts = { skip: (p) => /comment|persons?\//i.test(p), reuse: (p) => (/notesMasters\//.test(p) && nmA ? nmA : null) }, lst = K.by(d, "p:sldIdLst")[0] || (() => { const e = d.createElementNS(P, "p:sldIdLst"), m = K.by(d, "p:sldMasterIdLst")[0]; root.insertBefore(e, m.nextSibling); return e; })();
    let sid = K.by(d, "p:sldId").reduce((m, e) => Math.max(m, +e.getAttribute("id")), 255) + 1;
    for (const s of SB.list) { const p = await K.copyPart(B, A, ctB, ctA, s.path, map, opts), e = d.createElementNS(P, "p:sldId"); e.setAttribute("id", sid++); e.setAttributeNS(RN, "r:id", addRel(RN + "/slide", p)); lst.appendChild(e); }
    // masters and layouts need ids that are unique in the whole file
    const ml = K.by(d, "p:sldMasterIdLst")[0]; let id = 2147483648; const bump = (v) => { if (+v >= id) id = +v + 1; }; K.by(ml, "p:sldMasterId").forEach((e) => bump(e.getAttribute("id") || 0)); for (const r of SA.rels.filter((x) => /\/slideMaster$/.test(x.type))) K.by(await K.xmlOf(A, r.path), "p:sldLayoutId").forEach((e) => bump(e.getAttribute("id") || 0));
    for (const [from, to] of Object.entries(map)) {
      if (/slideMasters\/[^/]+\.xml$/.test(from)) { const e = d.createElementNS(P, "p:sldMasterId"); e.setAttribute("id", id++); e.setAttributeNS(RN, "r:id", addRel(RN + "/slideMaster", to)); ml.appendChild(e); const m = await K.xmlOf(A, to), ok = new Set((await K.rels(A, to)).map((r) => r.id)); K.by(m, "p:sldLayoutId").forEach((l) => { if (!ok.has(l.getAttributeNS(RN, "id"))) l.remove(); else l.setAttribute("id", id++); }); A.file(to, K.ser(m)); }
      if (/notesMasters\/[^/]+\.xml$/.test(from) && to !== nmA) { const l = d.createElementNS(P, "p:notesMasterIdLst"), e = d.createElementNS(P, "p:notesMasterId"); e.setAttributeNS(RN, "r:id", addRel(RN + "/notesMaster", to)); l.appendChild(e); root.insertBefore(l, ml.nextSibling); }
    }
    K.by(d, "p:ext").forEach((e) => { if (e.getElementsByTagName("p14:sectionLst").length) e.remove(); }); K.by(d, "p:extLst").forEach((e) => { if (!e.children.length) e.remove(); });
    A.file(PRES, K.ser(d)); K.writeRels(A, PRES, SA.rels); ctA.save(); return SB.list.length;
  }
  const size = async (z) => { const e = K.by(await K.xmlOf(z, PRES), "p:sldSz")[0]; return e ? (+e.getAttribute("cx") / +e.getAttribute("cy")).toFixed(2) : ""; };
  YP.registerTool("merge-powerpoint", {
    actionLabel: "Merge presentations", multiple: true, minFiles: 2, sortable: true, preload: lib.jszip,
    options: () => ui.input("name", "File name", "merged-presentation", 'maxlength="80"') + ui.note("Every slide keeps its own design, pictures, animations and speaker notes. Comments are left out. Drag the files to set the order."),
    async process(files, o, ctx) {
      const A = await open(files[0]), s0 = await size(A); let n = (await slides(A)).list.length, odd = []; for (let i = 1; i < files.length; i++) { ctx.check(); ctx.progress(i / files.length, `Adding ${files[i].name}…`); const B = await open(files[i]); if ((await size(B)) !== s0) odd.push(files[i].name); n += await mergeInto(A, B); await ctx.tick(); }
      return { outputs: [{ name: (o.name.trim().replace(/[\\/:*?"<>|]/g, "-") || "merged") + ".pptx", blob: await K.savePkg(A, "pptx") }], title: "Presentations merged!", summary: `${n} slides in one file.${odd.length ? ` ${esc(odd.join(", "))} used a different slide shape, so check those slides' layout.` : ""}` };
    }
  });

  /* ======================================================== split */
  YP.registerTool("split-powerpoint", {
    actionLabel: "Split presentation", multiple: true, preload: lib.jszip,
    options: () => ui.seg("by", "Split into", [["one", "One file per slide"], ["n", "Every few slides"], ["range", "My own ranges"]], "one") + `<div data-n hidden>${ui.input("n", "Slides in each file", "5", 'type="number" min="1"')}</div><div data-r hidden>${ui.input("ranges", "Slide ranges", "", 'placeholder="1-3, 4-6, 9"', "Each comma starts a new file.")}</div>` + ui.note("Design, notes and animations stay. Links to slides that aren't in the same part are removed."),
    bind: (ws, form) => form.addEventListener("change", () => { const v = form.elements.by.value; $("[data-n]", form).hidden = v !== "n"; $("[data-r]", form).hidden = v !== "range"; }),
    process: (files, o, ctx) => K.each(files, ctx, "Splitting", async (f, sub) => {
      const J = await lib.jszip(), buf = await lib.buffer(f), n = (await slides(await open(f))).list.length; let g; if (o.by === "range") { if (!o.ranges.trim()) throw new Error("Type the slide ranges first, for example 1-3, 4-6."); g = o.ranges.split(/[,;]+/).filter((s) => s.trim()).map((s) => lib.parseRanges(s.trim().replace(/\s/g, ""), n)); } else { const k = o.by === "one" ? 1 : Math.max(1, +o.n || 1); g = Array.from({ length: Math.ceil(n / k) }, (_, i) => Array.from({ length: Math.min(k, n - i * k) }, (_, j) => i * k + j)); }
      if (g.length < 2 && o.by !== "range") throw new Error(`“${f.name}” has only ${n} slide${n === 1 ? "" : "s"}, so there is nothing to split this way.`); const outs = [];
      for (let i = 0; i < g.length; i++) { ctx.check(); sub(i / g.length, `Part ${i + 1} of ${g.length}…`); const z = await J.loadAsync(buf); await pick(z, g[i]); const a = g[i][0] + 1, b = g[i][g[i].length - 1] + 1; outs.push({ name: `${K.base(f)}-slide${a === b ? "-" + pad(a, n) : `s-${pad(a, n)}-${pad(b, n)}`}.pptx`, blob: await K.savePkg(z, "pptx") }); await ctx.tick(); } return outs;
    })
  });

  /* add a real copy of slide `i` (with its notes and charts) at the end of the show */
  async function addCopy(z, i) {
    const S = await slides(z), ct = await K.ctypes(z), p = await K.copyPart(z, z, ct, ct, S.list[i].path, {}, { skip: (x) => /comment/i.test(x), reuse: (x) => (/\/(slides|notesSlides|charts|embeddings|diagrams|drawings)\//.test(x) ? null : x) }); ct.save();
    const list = K.by(S.d, "p:sldIdLst")[0], e = S.d.createElementNS(S.d.documentElement.namespaceURI, "p:sldId"), rid = "rId" + (S.rels.reduce((m, r) => Math.max(m, +(/\d+$/.exec(r.id) || [0])[0]), 0) + 1);
    e.setAttribute("id", K.by(S.d, "p:sldId").reduce((m, x) => Math.max(m, +x.getAttribute("id")), 255) + 1); e.setAttributeNS(RN, "r:id", rid); list.appendChild(e); S.rels.push({ id: rid, type: RN + "/slide", target: "", path: p }); z.file(PRES, K.ser(S.d)); K.writeRels(z, PRES, S.rels); return S.list.length;
  }

  /* ======================================================== reorder */
  YP.registerTool("powerpoint-slide-reorder", {
    actionLabel: "Save new order", multiple: false, preload: lib.jszip,
    async onFiles(ws) {
      const z = await open(ws.files[0].file), S = await slides(z); ws.sl = [];
      for (let i = 0; i < S.list.length; i++) { const p = S.list[i].path, b = boxes(await K.xmlOf(z, p)), im = (await K.rels(z, p)).find((r) => /\/image$/.test(r.type) && /\.(png|jpe?g|gif)$/i.test(r.path || "")); ws.sl.push({ i, title: b[0] ? b[0].lines[0] : "(no text)", more: b.flatMap((x) => x.lines).slice(1, 5), img: im && z.file(im.path) ? URL.createObjectURL(new Blob([await z.file(im.path).async("uint8array")], { type: "image/" + YP.ext(im.path).replace("jpg", "jpeg") })) : null }); }
    },
    mainView(ws, main) {
      const draw = () => {
        main.innerHTML = `<div class="ws-files-head"><h3>${ws.sl.length} slides</h3><button class="btn btn-sm btn-ghost" type="button" data-reset>${icon("undo")} Original order</button></div><p class="hint">Drag the slides, or use the arrows. Copy or remove any slide.</p>`; const g = h("div", { class: "slide-grid" }); main.appendChild(g);
        ws.sl.forEach((s, k) => { const c = h("div", { class: "slide-card", draggable: "true", html: `<div class="slide-face">${s.img ? `<img alt="" src="${s.img}">` : ""}<b>${esc(s.title)}</b>${s.more.map((t) => `<span>${esc(t)}</span>`).join("")}</div><div class="row slide-bar"><span class="muted">${k + 1}. was ${s.i + 1}</span><span class="row" style="gap:2px"><button class="icon-btn sm" type="button" data-m="-1" aria-label="Move earlier">${icon("up")}</button><button class="icon-btn sm" type="button" data-m="1" aria-label="Move later">${icon("down")}</button><button class="icon-btn sm" type="button" data-c aria-label="Copy slide">${icon("copy")}</button><button class="icon-btn sm" type="button" data-x aria-label="Remove slide">${icon("trash")}</button></span></div>` }); g.appendChild(c);
          $$("[data-m]", c).forEach((b) => (b.onclick = () => { const j = k + +b.dataset.m; if (j < 0 || j >= ws.sl.length) return; [ws.sl[k], ws.sl[j]] = [ws.sl[j], ws.sl[k]]; draw(); })); $("[data-c]", c).onclick = () => { ws.sl.splice(k + 1, 0, { ...s }); draw(); }; $("[data-x]", c).onclick = () => { if (ws.sl.length < 2) return YP.toast("Keep at least one slide.", "err"); ws.sl.splice(k, 1); draw(); };
          c.ondragstart = (e) => { e.dataTransfer.setData("text/yp-slide", k); c.classList.add("dragging"); }; c.ondragend = () => c.classList.remove("dragging"); c.ondragover = (e) => { if ([...e.dataTransfer.types].includes("text/yp-slide")) { e.preventDefault(); c.classList.add("drop-target"); } }; c.ondragleave = () => c.classList.remove("drop-target"); c.ondrop = (e) => { const a = e.dataTransfer.getData("text/yp-slide"); if (a === "") return; e.preventDefault(); e.stopPropagation(); const [m] = ws.sl.splice(+a, 1); ws.sl.splice(k, 0, m); draw(); }; });
        $("[data-reset]", main).onclick = () => { ws.def.onFiles(ws).then(draw); };
      }; draw();
    },
    options: () => ui.note("Cards show each slide's text and first picture, not the full design. The saved file keeps the design exactly as it was."),
    async process(files, o, ctx) { const z = await open(files[0]), k = [], used = new Set(); for (const s of ctx.ws.sl) { if (used.has(s.i)) k.push(await addCopy(z, s.i)); else { used.add(s.i); k.push(s.i); } } ctx.progress(0.5, "Saving…"); await pick(z, k); return { outputs: [{ name: K.base(files[0]) + "-reordered.pptx", blob: await K.savePkg(z, "pptx") }], title: "New order saved!", summary: `${k.length} slide${k.length > 1 ? "s" : ""} in the file.` }; }
  });

  /* ======================================================== text */
  YP.registerTool("powerpoint-to-text", {
    actionLabel: "Extract text", multiple: true, preload: lib.jszip,
    options: () => ui.check("notes", "Include speaker notes", true) + ui.seg("fmt", "Save as", [["txt", "Plain text"], ["md", "Markdown outline"]], "txt"),
    async process(files, o, ctx) {
      let first = ""; const outputs = await K.each(files, ctx, "Reading", async (f) => { const z = await open(f), S = await slides(z); let t = ""; const md = o.fmt === "md";
        for (let i = 0; i < S.list.length; i++) { const p = S.list[i].path, b = boxes(await K.xmlOf(z, p)), hd = b[0] && b[0].title ? b.shift().lines.join(" ") : ""; t += md ? `## ${i + 1}. ${hd || "Slide " + (i + 1)}\n\n` : `--- Slide ${i + 1} ---\n${hd ? hd + "\n" : ""}`; b.forEach((x) => { t += x.lines.map((l) => (md && !x.table ? "- " : "") + l).join("\n") + "\n"; });
          if (o.notes) { const n = (await K.rels(z, p)).find((r) => /\/notesSlide$/.test(r.type)); if (n && z.file(n.path)) { const d = await K.xmlOf(z, n.path), l = K.by(d, "p:sp").filter((s) => { const q = K.by(s, "p:ph")[0]; return q && q.getAttribute("type") === "body"; }).flatMap(paraText); if (l.length) t += md ? `\n> ${l.join("\n> ")}\n` : `[Notes] ${l.join("\n        ")}\n`; } } t += "\n"; }
        first = first || t; return K.text(`${K.base(f)}.${o.fmt}`, t.replace(/\n/g, md ? "\n" : "\r\n")); }); return { outputs, prev: files.length === 1 ? first : "" };
    },
    resultView: (ws, w, r) => r.prev && K.resultText(w, r.prev, "Slide text")
  });

  /* ======================================================== images */
  YP.registerTool("extract-images-from-powerpoint", {
    actionLabel: "Extract images", multiple: true, preload: lib.jszip,
    options: () => ui.seg("fmt", "Save as", [["orig", "Original files"], ["png", "PNG"], ["jpg", "JPG"]], "orig", "Original keeps the exact file that was put into the presentation.") + ui.check("bg", "Include pictures from the design (logos, backgrounds)", false) + ui.select("min", "Skip pictures smaller than", [["1", "Keep everything"], ["50", "50 px"], ["200", "200 px"]], "1"),
    async process(files, o, ctx) {
      let other = 0; const outs = await K.each(files, ctx, "Looking through", async (f) => {
        const z = await open(f), S = await slides(z), done = new Set(), res = []; const grab = async (part, tag) => { let k = 0; for (const r of await K.rels(z, part)) if (/\/image$/.test(r.type) && r.path && z.file(r.path) && !done.has(r.path)) { done.add(r.path); let ext = YP.ext(r.path).toLowerCase(), blob = new Blob([await z.file(r.path).async("uint8array")], { type: { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", bmp: "image/bmp", webp: "image/webp" }[ext] || "application/octet-stream" }), im = null; try { im = await lib.loadImage(blob); } catch (e) { /* emf, wmf, tiff */ } if (im && Math.min(im.naturalWidth || 999, im.naturalHeight || 999) < +o.min) continue; if (o.fmt !== "orig" && im) { const c = K.canvas(im.naturalWidth || 1200, im.naturalHeight || 800, o.fmt === "jpg" ? "#fff" : null); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); blob = await lib.toBlob(c, o.fmt === "jpg" ? "image/jpeg" : "image/png", 0.94); ext = o.fmt; } else if (!im) other++; res.push({ name: `${K.base(f)}-${tag}-${++k}.${ext}`, blob }); } };
        for (let i = 0; i < S.list.length; i++) await grab(S.list[i].path, "slide" + pad(i + 1, S.list.length)); if (o.bg) for (const p of Object.keys(z.files).filter((x) => /ppt\/(slideMasters|slideLayouts)\/[^/]+\.xml$/.test(x))) await grab(p, "design"); return res;
      });
      if (!outs.length) throw new Error("No pictures were found on the slides. Tick “Include pictures from the design” to look in the template too."); return { outputs: outs, title: `${outs.length} picture${outs.length > 1 ? "s" : ""} extracted!`, summary: other && o.fmt !== "orig" ? `${other} drawing file${other > 1 ? "s" : ""} (EMF/WMF) can't be converted in a browser, so ${other > 1 ? "they were" : "it was"} saved as is.` : "Saved in slide order." };
    }
  });
})();
