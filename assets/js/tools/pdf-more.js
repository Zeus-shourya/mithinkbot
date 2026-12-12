/* ==========================================================================
   MiThinkBot — more PDF tools: Organize / Delete pages, PDF to Text,
   PDF metadata, Text to PDF  (pdf-lib + PDF.js, all in-browser)
   ========================================================================== */
(function () {
  "use strict";
  const YP = window.YP, lib = YP.lib, ui = YP.ui, { h, $, $$, icon, esc } = YP;
  const pdfPreload = () => Promise.all([lib.pdfLib(), lib.pdfjs()]);
  const pdfOut = (bytes, name) => ({ name, blob: lib.pdfBlob(bytes) });

  /* ======================================================== organize / delete pages */
  function organizer(mode) {
    const del = mode === "delete";
    return {
      actionLabel: del ? "Delete pages & save" : "Save PDF", preload: pdfPreload, optionsTitle: del ? "Pages to delete" : "Page order",
      async onFiles(ws) { ws.org = null; ws.thumbs = {}; },
      mainView(ws, main) {
        const f = ws.files[0];
        main.innerHTML = `<div class="ws-files-head"><h3>${esc(f.name)} <span class="muted" style="font-weight:500;font-size:.85rem" data-info></span></h3>
          <div class="row" style="gap:6px">${del ? "" : `<button class="btn btn-sm btn-soft" type="button" data-act="blank">${icon("plus")} Blank page</button><button class="btn btn-sm btn-ghost" type="button" data-act="reverse">Reverse</button>`}
          <button class="btn btn-sm btn-ghost" type="button" data-act="reset">Reset</button><button class="btn btn-sm btn-ghost" type="button" data-act="change">${icon("refresh")} Change file</button></div></div>
          <div class="page-grid org-grid"><div class="muted" style="padding:30px;grid-column:1/-1;text-align:center"><span class="loader-dots"><i></i><i></i><i></i></span><br>Loading pages…</div></div>`;
        const grid = $(".org-grid", main);
        main.onclick = (e) => {
          const b = e.target.closest("[data-act]"); if (!b || !ws.org) return;
          const a = b.dataset.act;
          if (a === "change") return ws.input.click();
          if (a === "reset") ws.org = ws.orig.map((p) => ({ ...p }));
          if (a === "reverse") ws.org.reverse();
          if (a === "blank") ws.org.push({ blank: true, rot: 0, id: Math.random() });
          draw();
        };
        const draw = () => {
          const live = ws.org.filter((p) => !p.del).length;
          $("[data-info]", main).textContent = `· ${live} page${live === 1 ? "" : "s"}${del ? ` · ${ws.org.length - live} marked for deletion` : " · drag to reorder"}`;
          grid.innerHTML = "";
          ws.org.forEach((p, i) => {
            const tile = h("div", { class: "page-tile" + (p.del ? " deleted" : ""), draggable: true, "data-i": i });
            const pv = h("div", { class: "pv" });
            if (p.blank) pv.innerHTML = `<span class="muted" style="font-size:.8rem;font-weight:600">Blank page</span>`;
            else if (ws.thumbs[p.src]) { const img = h("img", { src: ws.thumbs[p.src], alt: "Page " + (p.src + 1) }); img.style.transform = `rotate(${p.rot}deg) scale(${p.rot % 180 ? 0.75 : 1})`; pv.appendChild(img); }
            else pv.innerHTML = '<span class="loader-dots"><i></i><i></i><i></i></span>';
            tile.appendChild(pv);
            tile.appendChild(h("div", { class: "pn", text: p.blank ? `${i + 1} · blank` : `${i + 1} · p.${p.src + 1}` }));
            const btn = (ic, label, fn) => h("button", { class: "icon-btn sm", type: "button", "aria-label": label + " page " + (i + 1), title: label, html: icon(ic), onclick: (e) => { e.stopPropagation(); fn(); draw(); } });
            const bar = h("div", { class: "org-btns" });
            if (del) bar.append(btn(p.del ? "undo" : "trash", p.del ? "Keep" : "Delete", () => (p.del = !p.del)));
            else bar.append(
              btn("up", "Move earlier", () => i > 0 && ws.org.splice(i - 1, 0, ws.org.splice(i, 1)[0])),
              btn("rotr", "Rotate", () => (p.rot = (p.rot + 90) % 360)),
              btn("copy", "Duplicate", () => ws.org.splice(i + 1, 0, { ...p, id: Math.random() })),
              btn("trash", "Delete", () => ws.org.splice(i, 1)),
              btn("down", "Move later", () => i < ws.org.length - 1 && ws.org.splice(i + 1, 0, ws.org.splice(i, 1)[0])));
            tile.appendChild(bar);
            if (del) tile.addEventListener("click", () => { p.del = !p.del; draw(); });
            tile.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/yp-page", i); tile.classList.add("dragging"); });
            tile.addEventListener("dragend", () => tile.classList.remove("dragging"));
            tile.addEventListener("dragover", (e) => { if (Array.from(e.dataTransfer.types).includes("text/yp-page")) { e.preventDefault(); tile.classList.add("sel"); } });
            tile.addEventListener("dragleave", () => tile.classList.remove("sel"));
            tile.addEventListener("drop", (e) => {
              const from = +e.dataTransfer.getData("text/yp-page"); if (isNaN(from)) return;
              e.preventDefault(); e.stopPropagation();
              ws.org.splice(i, 0, ws.org.splice(from, 1)[0]); draw();
            });
            grid.appendChild(tile);
          });
          if (ws.form) { const n = $("[data-delcount]", ws.form); if (n) n.textContent = ws.org.filter((p) => p.del).map((p) => p.src + 1).join(", ") || "none"; }
        };
        ws.orgDraw = draw;
        lib.openPdfjs(f.file).then(async (doc) => {
          if (!ws.org || ws.org.filter((p) => !p.blank).length > doc.numPages) {
            ws.orig = Array.from({ length: doc.numPages }, (_, i) => ({ src: i, rot: 0, id: i }));
            ws.org = ws.orig.map((p) => ({ ...p }));
          }
          ws.pageCount = doc.numPages;
          draw();
          for (let i = 0; i < doc.numPages; i++) {
            if (ws.thumbs[i]) continue;
            const c = await lib.renderPage(await doc.getPage(i + 1), 0.3);
            ws.thumbs[i] = c.toDataURL("image/jpeg", 0.7);
            const img = grid.querySelectorAll(".page-tile");
            ws.org.forEach((p, k) => { if (p.src === i && !p.blank && img[k]) { const pv = img[k].querySelector(".pv"); const im = h("img", { src: ws.thumbs[i], alt: "Page " + (i + 1) }); im.style.transform = `rotate(${p.rot}deg) scale(${p.rot % 180 ? 0.75 : 1})`; pv.replaceChildren(im); } });
          }
        }).catch((e) => { grid.innerHTML = `<p class="opt-note warn">${e.name === "PasswordException" ? "This PDF is password-protected — unlock it first." : "Couldn't read this PDF."}</p>`; });
      },
      options: () => del
        ? ui.input("ranges", "Type pages to delete", "", 'placeholder="e.g. 2, 5-7"', "Or click pages on the left.") + `<button class="btn btn-sm btn-soft" type="button" data-mark>Mark these pages</button><p class="hint" style="margin-top:10px">Marked: <b data-delcount>none</b></p>`
        : ui.note("Drag pages to reorder, or use the buttons on each page. Nothing changes until you save."),
      bind(ws, form) {
        const m = $("[data-mark]", form);
        if (m) m.onclick = () => {
          try {
            const idx = lib.parseRanges(form.ranges.value, ws.pageCount || 1);
            ws.org.forEach((p) => { if (!p.blank && idx.includes(p.src)) p.del = true; });
            ws.orgDraw && ws.orgDraw();
          } catch (e) { YP.toast(e.message, "err"); }
        };
      },
      validate(f, o, ws) {
        if (!ws.org) return "Pages are still loading — one moment.";
        const keep = ws.org.filter((p) => !p.del);
        if (!keep.length) return "You can't delete every page — keep at least one.";
        if (del && keep.length === ws.org.length) return "Mark at least one page to delete.";
      },
      async process(files, o, ctx) {
        const PDFLib = await lib.pdfLib();
        const src = await lib.openPdfLib(files[0]);
        const out = await PDFLib.PDFDocument.create();
        const keep = ctx.ws.org.filter((p) => !p.del);
        const srcPages = src.getPages();
        for (let k = 0; k < keep.length; k++) {
          ctx.check();
          ctx.progress(k / keep.length, `Building page ${k + 1} of ${keep.length}…`);
          const p = keep[k];
          if (p.blank) {
            const ref = srcPages[(keep.slice(0, k).reverse().find((x) => !x.blank) || keep.find((x) => !x.blank) || { src: 0 }).src].getSize();
            out.addPage([ref.width, ref.height]);
            continue;
          }
          const [pg] = await out.copyPages(src, [p.src]);
          if (p.rot) pg.setRotation(PDFLib.degrees((((pg.getRotation().angle + p.rot) % 360) + 360) % 360));
          out.addPage(pg);
        }
        out.setProducer("MiThinkBot");
        const t = src.getTitle(); if (t) out.setTitle(t);
        const name = YP.baseName(files[0].name) + (del ? "-pages-removed.pdf" : "-organized.pdf");
        return { outputs: [pdfOut(await out.save(), name)], summary: `${keep.length} page${keep.length === 1 ? "" : "s"}` };
      }
    };
  }
  YP.registerTool("organize-pdf", organizer("organize"));
  YP.registerTool("delete-pdf-pages", organizer("delete"));

  /* ======================================================== PDF → text */
  async function pageText(page) {
    const tc = await page.getTextContent({ normalizeWhitespace: true });
    const items = tc.items.filter((it) => it.str !== undefined).map((it) => ({ s: it.str, x: it.transform[4], y: it.transform[5], h: Math.hypot(it.transform[2], it.transform[3]) || 10, eol: it.hasEOL }));
    items.sort((a, b) => (Math.abs(a.y - b.y) < Math.min(a.h, b.h) * 0.5 ? a.x - b.x : b.y - a.y));
    const lines = [];
    let cur = null;
    for (const it of items) {
      if (cur && Math.abs(cur.y - it.y) < Math.min(cur.h, it.h) * 0.5) { cur.t += (cur.t && !/\s$/.test(cur.t) && !/^\s/.test(it.s) && it.x - cur.x1 > it.h * 0.15 ? " " : "") + it.s; cur.x1 = it.x + it.s.length * it.h * 0.45; }
      else { if (cur) lines.push(cur); cur = { y: it.y, h: it.h, t: it.s, x1: it.x + it.s.length * it.h * 0.45 }; }
    }
    if (cur) lines.push(cur);
    let out = "";
    lines.forEach((L, i) => { const prev = lines[i - 1]; if (prev && prev.y - L.y > L.h * 1.9) out += "\n"; out += L.t.replace(/\s+$/, "") + "\n"; });
    return out.trim();
  }
  YP.registerTool("pdf-to-text", {
    actionLabel: "Extract text", preload: lib.pdfjs,
    options: () => ui.check("markers", "Add page markers (--- Page 1 ---)", true) + ui.input("pages", "Pages", "", 'placeholder="All pages — or e.g. 1-3"'),
    async process(files, o, ctx) {
      const outs = [];
      let preview = "", chars = 0;
      for (let fi = 0; fi < files.length; fi++) {
        const f = files[fi];
        let doc;
        try { doc = await lib.openPdfjs(f); } catch (e) { throw new Error(e.name === "PasswordException" ? `“${f.name}” is password-protected. Unlock it first.` : `“${f.name}” doesn't look like a valid PDF.`); }
        const idx = lib.parseRanges(o.pages, doc.numPages);
        const parts = [];
        for (let k = 0; k < idx.length; k++) {
          ctx.check();
          ctx.progress((fi + k / idx.length) / files.length, `Reading page ${idx[k] + 1} of ${doc.numPages}…`);
          const t = await pageText(await doc.getPage(idx[k] + 1));
          parts.push((o.markers ? `--- Page ${idx[k] + 1} ---\n` : "") + t);
        }
        doc.destroy();
        const text = parts.join("\n\n");
        chars += text.replace(/--- Page \d+ ---/g, "").trim().length;
        if (!preview) preview = text;
        outs.push({ name: YP.baseName(f.name) + ".txt", blob: new Blob([text], { type: "text/plain;charset=utf-8" }) });
      }
      if (chars < 5) throw new Error("No selectable text was found — this looks like a scanned PDF. Use OCR Image to Text instead.");
      return { outputs: outs, zipName: "mithinkbot-text.zip", title: "Text extracted!", summary: `${chars.toLocaleString()} characters`, text: preview };
    },
    resultView(ws, wrap, res) {
      const box = h("div", { class: "card", style: { maxWidth: "900px", margin: "0 auto 22px" } });
      box.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:10px"><h3 style="margin:0">Preview${ws.outputs.length > 1 ? " (first file)" : ""}</h3><button class="btn btn-sm btn-soft" type="button" data-copy>${icon("copy")} Copy all</button></div><textarea class="input text-out" spellcheck="false" aria-label="Extracted text"></textarea>`;
      $("textarea", box).value = res.text;
      $("[data-copy]", box).onclick = async () => { try { await navigator.clipboard.writeText($("textarea", box).value); YP.toast("Copied to clipboard.", "ok"); } catch (e) { $("textarea", box).select(); document.execCommand("copy"); } };
      wrap.insertBefore(box, $(".result-list", wrap));
    }
  });

  /* ======================================================== metadata */
  const META = [["title", "Title"], ["author", "Author"], ["subject", "Subject"], ["keywords", "Keywords"], ["creator", "Creator (app)"], ["producer", "Producer"]];
  YP.registerTool("edit-pdf-metadata", {
    actionLabel: "Save metadata", preload: lib.pdfLib, optionsTitle: "Document properties",
    async onFiles(ws) {
      const d = await lib.openPdfLib(ws.files[0].file);
      ws.meta = { title: d.getTitle() || "", author: d.getAuthor() || "", subject: d.getSubject() || "", keywords: d.getKeywords() || "", creator: d.getCreator() || "", producer: d.getProducer() || "" };
      const cd = d.getCreationDate(), md = d.getModificationDate();
      ws.metaDates = { created: cd ? cd.toLocaleString() : "—", modified: md ? md.toLocaleString() : "—", pages: d.getPageCount() };
    },
    mainView(ws, main) {
      const f = ws.files[0], m = ws.meta, d = ws.metaDates;
      const rows = META.map(([k, l]) => `<tr><th>${l}</th><td>${m[k] ? esc(m[k]) : '<span class="muted">empty</span>'}</td></tr>`).join("");
      main.innerHTML = `<div class="ws-files-head"><h3>${esc(f.name)}</h3><button class="btn btn-sm btn-soft" type="button" data-change>${icon("refresh")} Change file</button></div>
        <div class="table-wrap"><table class="data"><tbody>${rows}<tr><th>Created</th><td>${esc(d.created)}</td></tr><tr><th>Modified</th><td>${esc(d.modified)}</td></tr><tr><th>Pages</th><td>${d.pages}</td></tr></tbody></table></div>
        <p class="hint" style="margin-top:10px">Edit the fields on the right, or wipe everything before sharing.</p>`;
      $("[data-change]", main).onclick = () => ws.input.click();
    },
    options: (ws) => META.map(([k, l]) => ui.input(k, l, ws.meta[k], 'maxlength="300"')).join("") + ui.check("wipe", "Remove all metadata (privacy clean)", false),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib();
      const d = await lib.openPdfLib(files[0]);
      if (o.wipe) {
        const info = d.getInfoDict();
        info.keys().forEach((k) => info.delete(k));
        d.catalog.delete(PDFLib.PDFName.of("Metadata"));
      } else {
        d.setTitle(o.title.trim()); d.setAuthor(o.author.trim()); d.setSubject(o.subject.trim());
        d.setKeywords(o.keywords.split(/[,;]/).map((s) => s.trim()).filter(Boolean));
        d.setCreator(o.creator.trim()); d.setProducer(o.producer.trim());
        d.setModificationDate(new Date());
      }
      ctx.progress(0.8, "Saving…");
      return { outputs: [pdfOut(await d.save({ updateFieldAppearances: false }), YP.baseName(files[0].name) + (o.wipe ? "-clean.pdf" : ".pdf"))], title: o.wipe ? "Metadata removed!" : "Metadata updated!" };
    }
  });

  /* ======================================================== text → PDF */
  const SIZES = { a4: [595.28, 841.89], letter: [612, 792] };
  const FONTS = { sans: ["Helvetica", '"Noto Sans", "Nirmala UI", "Segoe UI", Arial, sans-serif'], serif: ["TimesRoman", '"Noto Serif", Georgia, "Times New Roman", serif'], mono: ["Courier", '"Cascadia Code", Consolas, "Courier New", monospace'] };
  function wrap(text, maxW, measure) {
    const out = [];
    text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n").forEach((para) => {
      if (!para.trim()) { out.push(""); return; }
      let line = "";
      para.split(/(\s+)/).forEach((word) => {
        const test = line + word;
        if (measure(test) <= maxW || !line.trim()) {
          if (measure(test) > maxW && !line.trim()) { // single very long word: hard-break it
            let chunk = "";
            for (const ch of word) { if (measure(chunk + ch) > maxW) { out.push(chunk); chunk = ""; } chunk += ch; }
            line = chunk;
          } else line = test;
        } else { out.push(line.replace(/\s+$/, "")); line = word.replace(/^\s+/, ""); }
      });
      out.push(line.replace(/\s+$/, ""));
    });
    return out;
  }
  YP.registerTool("text-to-pdf", {
    actionLabel: "Create PDF", noFiles: true, preload: lib.pdfLib, optionsTitle: "Page setup",
    async onFiles(ws) { const f = ws.files[0]; if (f) ws.draft = await f.file.text(); },
    mainView(ws, main) {
      main.innerHTML = `<div class="field"><label for="ttp-title">Title (optional)</label><input class="input" id="ttp-title" placeholder="e.g. Physics notes — Chapter 4" maxlength="140"></div>
        <div class="field"><div class="row" style="justify-content:space-between"><label for="ttp-text">Your text</label><span class="row" style="gap:8px"><span class="muted" data-count style="font-size:.8rem"></span><button class="btn btn-sm btn-soft" type="button" data-open>${icon("upload")} Open .txt</button></span></div>
        <textarea class="input" id="ttp-text" style="min-height:420px;font-size:.95rem" placeholder="Type or paste anything here — notes, a letter, a list… Hindi and other languages work too."></textarea></div>`;
      const ta = $("#ttp-text", main), ti = $("#ttp-title", main), cnt = $("[data-count]", main);
      ta.value = ws.draft || ""; ti.value = ws.draftTitle || "";
      const upd = () => { ws.draft = ta.value; ws.draftTitle = ti.value; const w = ta.value.trim().split(/\s+/).filter(Boolean).length; cnt.textContent = `${w.toLocaleString()} words · ${ta.value.length.toLocaleString()} characters`; };
      ta.addEventListener("input", upd); ti.addEventListener("input", upd); upd();
      $("[data-open]", main).onclick = () => ws.input.click();
    },
    options: () =>
      ui.seg("size", "Page size", [["a4", "A4"], ["letter", "Letter"]], "a4") +
      ui.seg("font", "Font", [["sans", "Sans"], ["serif", "Serif"], ["mono", "Mono"]], "sans") +
      ui.range("fs", "Font size", 8, 20, 1, 11, "pt") +
      ui.seg("margin", "Margins", [["36", "Narrow"], ["54", "Normal"], ["72", "Wide"]], "54") +
      ui.check("nums", "Add page numbers", true),
    validate: (f, o, ws) => (!(ws.draft || "").trim() ? "Type or paste some text first." : null),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib();
      const ws = ctx.ws, text = ws.draft, title = (ws.draftTitle || "").trim();
      const [pw, ph] = SIZES[o.size], m = +o.margin, fs = +o.fs, lh = fs * 1.45, maxW = pw - m * 2;
      const doc = await PDFLib.PDFDocument.create();
      const font = await doc.embedFont(PDFLib.StandardFonts[FONTS[o.font][0]]);
      const bold = await doc.embedFont(PDFLib.StandardFonts[o.font === "serif" ? "TimesRomanBold" : o.font === "mono" ? "CourierBold" : "HelveticaBold"]);
      // line breaks/tabs aren't drawable glyphs, so test only the visible characters
      const vector = (() => { try { font.encodeText((text + " " + title).replace(/[\r\n\t]+/g, " ")); return true; } catch (e) { return false; } })();
      const css = FONTS[o.font][1];
      const cx = document.createElement("canvas").getContext("2d");
      const measure = vector ? (s) => font.widthOfTextAtSize(s, fs) : (s) => { cx.font = `${fs}px ${css}`; return cx.measureText(s).width; };
      const lines = wrap(text, maxW, measure);
      const perPage = Math.floor((ph - m * 2 - (o.nums ? 18 : 0)) / lh);
      const pages = [];
      let first = true, i = 0;
      while (i < lines.length || first) {
        const room = first && title ? perPage - 2 : perPage;
        pages.push(lines.slice(i, i + room)); i += room; first = false;
        if (pages.length > 2000) break;
      }
      const S = 2.5; // raster scale for non-Latin scripts
      for (let p = 0; p < pages.length; p++) {
        ctx.check();
        ctx.progress(p / pages.length, `Laying out page ${p + 1} of ${pages.length}…`);
        const page = doc.addPage([pw, ph]);
        let y = ph - m - fs;
        if (vector) {
          if (p === 0 && title) { page.drawText(title, { x: m, y: y - 4, size: fs * 1.6, font: bold, color: PDFLib.rgb(0.12, 0.1, 0.24), maxWidth: maxW }); y -= lh * 2; }
          pages[p].forEach((L) => { if (L) page.drawText(L, { x: m, y, size: fs, font, color: PDFLib.rgb(0.1, 0.1, 0.12) }); y -= lh; });
        } else {
          const c = document.createElement("canvas"); c.width = Math.round(pw * S); c.height = Math.round(ph * S);
          const x = c.getContext("2d"); x.scale(S, S); x.fillStyle = "#1a1a1f"; x.textBaseline = "alphabetic";
          let yy = m + fs;
          if (p === 0 && title) { x.font = `700 ${fs * 1.6}px ${css}`; x.fillStyle = "#1f1a3d"; x.fillText(title, m, yy + 2, maxW); yy += lh * 2; x.fillStyle = "#1a1a1f"; }
          x.font = `${fs}px ${css}`;
          pages[p].forEach((L) => { x.fillText(L, m, yy); yy += lh; });
          const png = await doc.embedPng(new Uint8Array(await (await lib.toBlob(c, "image/png")).arrayBuffer()));
          page.drawImage(png, { x: 0, y: 0, width: pw, height: ph });
          c.width = c.height = 0;
        }
        if (o.nums) { const s = `${p + 1} / ${pages.length}`; page.drawText(s, { x: pw / 2 - font.widthOfTextAtSize(s, 9) / 2, y: m / 2, size: 9, font, color: PDFLib.rgb(0.5, 0.48, 0.6) }); }
        if (p % 5 === 4) await ctx.tick();
      }
      if (title) doc.setTitle(title);
      doc.setProducer("MiThinkBot");
      const name = (title ? title.replace(/[\\/:*?"<>|]+/g, "").slice(0, 60) : files[0] ? YP.baseName(files[0].name) : "mithinkbot-text") + ".pdf";
      return { outputs: [pdfOut(await doc.save(), name)], summary: `${pages.length} page${pages.length === 1 ? "" : "s"}${vector ? " · selectable text" : " · rendered for your language"}` };
    }
  });
})();
