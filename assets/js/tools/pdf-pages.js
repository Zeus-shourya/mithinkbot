/* ==========================================================================
   MiThinkBot — PDF page tools: crop, page size, margins, n-up, booklet,
   header & footer, background, Bates numbers, blank pages, contents page,
   flatten, repair, grayscale
   ========================================================================== */
(function () {
  "use strict";
  const YP = window.YP, lib = YP.lib, ui = YP.ui, K = YP.kit, { h, $, $$, icon, esc } = YP;
  const MM = 72 / 25.4;
  const pagesField = (label = "Pages") => ui.input("pages", label, "", 'placeholder="All pages — or e.g. 1-3, 5"');
  const PAPERS = [["a4", "A4"], ["letter", "Letter"], ["legal", "Legal"], ["a3", "A3"], ["a5", "A5"]];
  const ptSize = (id) => K.PAPER[id].map((m) => m * MM);
  const save = async (doc, f, suffix) => { doc.setProducer("MiThinkBot"); return { name: K.base(f) + suffix + ".pdf", blob: lib.pdfBlob(await doc.save()) }; };
  const POS = [["bc", "Bottom centre"], ["br", "Bottom right"], ["bl", "Bottom left"], ["tc", "Top centre"], ["tr", "Top right"], ["tl", "Top left"]];
  const openFirst = async (ws) => { if (ws.doc) ws.doc.destroy(); ws.doc = await K.openPdf(ws.files[0].file); };
  const table = (head, rows) => `<div class="table-wrap" style="margin-bottom:20px"><table class="data"><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table></div>`;

  /* make the visual rectangle r (points, before scaling) the whole page, content scaled by s — links and forms survive */
  function reframe(P, page, r, s = 1) {
    const B = K.vbox(page), b = B.box, c = page.doc.context, start = [P.pushGraphicsState()];
    if (s !== 1) start.push(P.scale(s, s));
    start.push(P.rectangle(b.x, b.y, b.width, b.height), P.clip(), P.endPath());
    page.node.normalize();
    page.node.wrapContentStreams(c.register(c.contentStream(start)), c.register(c.contentStream([P.popGraphicsState()])));
    if (s !== 1) page.scaleAnnotations(s, s);
    const p = B.map(r.x0, r.y0), q = B.map(r.x1, r.y1), x = Math.min(p[0], q[0]) * s, y = Math.min(p[1], q[1]) * s, w = Math.abs(p[0] - q[0]) * s, hh = Math.abs(p[1] - q[1]) * s;
    ["setMediaBox", "setCropBox", "setBleedBox", "setTrimBox", "setArtBox"].forEach((m) => page[m](x, y, w, hh));
  }
  /* form fields and notes must be part of the page before it is placed on a sheet */
  async function flat(file) {
    const PDFLib = await lib.pdfLib(), doc = await lib.openPdfLib(file);
    if (!doc.getPages().some((p) => p.node.Annots() && p.node.Annots().size())) return doc;
    try { const r = await YP.qpdf(["--generate-appearances", "--flatten-annotations=all", "IN", "OUT"], new Uint8Array(await lib.buffer(file))); if (r.out) return await PDFLib.PDFDocument.load(r.out); } catch (e) { console.warn(e); }
    return doc;
  }

  /* ======================================================== crop */
  YP.registerTool("crop-pdf", {
    actionLabel: "Crop PDF", multiple: true, preload: () => Promise.all([lib.pdfjs(), lib.pdfLib()]),
    async onFiles(ws) { await openFirst(ws); ws.crop = ws.crop || { l: 0.08, t: 0.08, r: 0.08, b: 0.08 }; },
    mainView(ws, main) {
      main.innerHTML = "";
      const R = h("div", { class: "crop-rect", html: ["nw", "n", "ne", "e", "se", "s", "sw", "w"].map((d) => `<i data-d="${d}"></i>`).join("") });
      ws.cropPaint = () => { const c = ws.crop; Object.assign(R.style, { left: c.l * 100 + "%", top: c.t * 100 + "%", right: c.r * 100 + "%", bottom: c.b * 100 + "%" }); };
      const P = (ws.pager = K.pager(main, ws.doc, {
        title: ws.files.length > 1 ? `${ws.files[0].name} (+${ws.files.length - 1} more)` : ws.files[0].name,
        onShow(pg) { pg.layer.replaceChildren(R); ws.cropPaint(); ws.cropSync && ws.cropSync(); }
      }));
      main.appendChild(h("p", { class: "hint", text: "Drag the frame or its handles. Everything inside the frame stays." }));
      R.onpointerdown = (e) => {
        const d = e.target.dataset.d, c = ws.crop, b = P.layer.getBoundingClientRect(), sx = (e.clientX - b.left) / b.width, sy = (e.clientY - b.top) / b.height, o = { ...c };
        K.drag(e, P.layer, (x, y) => {
          if (d) {
            if (/w/.test(d)) c.l = Math.min(x, 0.97 - c.r);
            if (/e/.test(d)) c.r = Math.min(1 - x, 0.97 - c.l);
            if (/n/.test(d)) c.t = Math.min(y, 0.97 - c.b);
            if (/s/.test(d)) c.b = Math.min(1 - y, 0.97 - c.t);
          } else {
            const dx = Math.max(-o.l, Math.min(o.r, x - sx)), dy = Math.max(-o.t, Math.min(o.b, y - sy));
            c.l = o.l + dx; c.r = o.r - dx; c.t = o.t + dy; c.b = o.b - dy;
          }
          ws.cropPaint(); ws.cropSync && ws.cropSync();
        });
      };
    },
    options: () =>
      ui.group("Cut from each side (mm)", `<div class="opt-2">${[["t", "Top"], ["b", "Bottom"], ["l", "Left"], ["r", "Right"]].map(([k, l]) => ui.input("m" + k, l, "", 'type="number" min="0" step="0.5"')).join("")}</div>`) +
      `<button class="btn btn-sm btn-soft" type="button" data-auto style="margin-bottom:14px">${icon("wand")} Find white margins for me</button>` +
      ui.seg("scope", "Apply to", [["all", "All pages"], ["this", "This page"], ["range", "Some pages"]], "all") + `<div data-range hidden>${pagesField()}</div>` +
      ui.note("Cropping hides what is outside the frame; it isn't erased from the file. To remove private details for good, use Redact PDF."),
    bind(ws, form) {
      const side = { t: "H", b: "H", l: "W", r: "W" }, opp = { t: "b", b: "t", l: "r", r: "l" };
      ws.cropSync = () => Object.keys(side).forEach((k) => { const el = form.elements["m" + k]; if (document.activeElement !== el) el.value = ((ws.crop[k] * ws.pager[side[k]]) / MM).toFixed(1); });
      form.addEventListener("input", (e) => {
        const m = /^m([tblr])$/.exec(e.target.name || "");
        if (m) { const k = m[1]; ws.crop[k] = Math.max(0, Math.min(0.97 - ws.crop[opp[k]], (+e.target.value * MM) / ws.pager[side[k]])); ws.cropPaint(); }
        $("[data-range]", form).hidden = form.elements.scope.value !== "range";
      });
      $("[data-auto]", form).onclick = () => {
        const c = ws.pager.canvas, d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
        for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) { const i = (y * c.width + x) * 4; if (d[i] < 240 || d[i + 1] < 240 || d[i + 2] < 240) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
        if (x1 <= x0) return YP.toast("This page looks blank.", "err");
        const p = 0.012;
        ws.crop = { l: Math.max(0, x0 / c.width - p), t: Math.max(0, y0 / c.height - p), r: Math.max(0, 1 - x1 / c.width - p), b: Math.max(0, 1 - y1 / c.height - p) };
        ws.cropPaint(); ws.cropSync();
      };
      ws.pager.ready.then(() => ws.cropSync());
    },
    validate: (f, o, ws) => (Math.max(...Object.values(ws.crop)) < 0.001 ? "Drag the frame in first — right now nothing would be cropped." : null),
    async process(files, o, ctx) {
      await lib.pdfLib(); const c = ctx.ws.crop;
      return K.each(files, ctx, "Cropping", async (f) => {
        const doc = await lib.openPdfLib(f), pages = doc.getPages();
        const idx = o.scope === "this" ? [ctx.ws.pager.i].filter((i) => i < pages.length) : lib.parseRanges(o.scope === "range" ? o.pages : "", pages.length);
        idx.forEach((i) => { const B = K.vbox(pages[i]), p = B.map(c.l * B.W, c.b * B.H), q = B.map((1 - c.r) * B.W, (1 - c.t) * B.H); pages[i].setCropBox(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])); });
        return save(doc, f, "-cropped");
      });
    }
  });

  /* ======================================================== page size */
  YP.registerTool("change-pdf-page-size", {
    actionLabel: "Change page size", preload: lib.pdfLib,
    options: () =>
      ui.select("size", "New page size", [...PAPERS, ["custom", "Custom size…"]], "a4") +
      `<div class="opt-2" data-custom hidden>${ui.input("cw", "Width (mm)", "210", 'type="number" min="20" max="2000"')}${ui.input("ch", "Height (mm)", "297", 'type="number" min="20" max="2000"')}</div>` +
      ui.seg("orient", "Orientation", [["auto", "Match page"], ["p", "Portrait"], ["l", "Landscape"]], "auto") +
      ui.seg("fit", "Content", [["fit", "Fit inside"], ["fill", "Fill page"], ["keep", "Keep size"]], "fit", "Fill can cut the edges. Keep size only changes the paper around the content.") +
      pagesField() + ui.note("Text stays selectable and links keep working."),
    bind: (ws, form) => form.addEventListener("change", () => { $("[data-custom]", form).hidden = form.elements.size.value !== "custom"; }),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib(), base = o.size === "custom" ? [o.cw * MM, o.ch * MM] : ptSize(o.size);
      if (!(base[0] > 20 && base[1] > 20)) throw new Error("Enter a width and height in millimetres.");
      return K.each(files, ctx, "Resizing", async (f) => {
        const doc = await lib.openPdfLib(f), pages = doc.getPages();
        lib.parseRanges(o.pages, pages.length).forEach((i) => {
          const B = K.vbox(pages[i]);
          let [W, H] = base;
          if (!(o.orient === "auto" && o.size === "custom")) { const land = o.orient === "auto" ? B.W > B.H : o.orient === "l"; if (land !== W > H) [W, H] = [H, W]; }
          const s = o.fit === "keep" ? 1 : Math[o.fit === "fill" ? "max" : "min"](W / B.W, H / B.H), w = W / s, hh = H / s;
          reframe(PDFLib, pages[i], { x0: (B.W - w) / 2, y0: (B.H - hh) / 2, x1: (B.W + w) / 2, y1: (B.H + hh) / 2 }, s);
        });
        return save(doc, f, "-" + (o.size === "custom" ? "resized" : o.size));
      });
    }
  });

  /* ======================================================== margins */
  YP.registerTool("pdf-margin-adjuster", {
    actionLabel: "Adjust margins", preload: lib.pdfLib,
    options: () =>
      ui.seg("mode", "What to do", [["shrink", "Add, same page size"], ["grow", "Add, bigger page"], ["trim", "Cut margins"]], "shrink") +
      `<div class="opt-2">${[["t", "Top"], ["b", "Bottom"], ["l", "Left"], ["r", "Right"]].map(([k, l]) => ui.input(k, l + " (mm)", "10", 'type="number" min="0" max="200" step="0.5"')).join("")}</div>` +
      ui.check("mirror", "Swap left and right on even pages (for binding)", false) + pagesField() +
      ui.note("“Same page size” shrinks the content a little to make room. Links keep working."),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib();
      if (![o.t, o.b, o.l, o.r].some((v) => +v > 0)) throw new Error("Enter at least one margin above 0 mm.");
      return K.each(files, ctx, "Adjusting", async (f) => {
        const doc = await lib.openPdfLib(f), pages = doc.getPages();
        lib.parseRanges(o.pages, pages.length).forEach((i) => {
          const B = K.vbox(pages[i]), m = { t: o.t * MM, b: o.b * MM, l: o.l * MM, r: o.r * MM };
          if (o.mirror && i % 2) [m.l, m.r] = [m.r, m.l];
          if (o.mode === "trim") {
            if (m.l + m.r > B.W * 0.9 || m.t + m.b > B.H * 0.9) throw new Error("Those margins are bigger than the page.");
            return reframe(PDFLib, pages[i], { x0: m.l, y0: m.b, x1: B.W - m.r, y1: B.H - m.t });
          }
          if (o.mode === "grow") return reframe(PDFLib, pages[i], { x0: -m.l, y0: -m.b, x1: B.W + m.r, y1: B.H + m.t });
          const aw = B.W - m.l - m.r, ah = B.H - m.t - m.b;
          if (aw < B.W * 0.1 || ah < B.H * 0.1) throw new Error("Those margins leave no room for the content.");
          const s = Math.min(aw / B.W, ah / B.H), ox = (m.l + (aw - B.W * s) / 2) / s, oy = (m.b + (ah - B.H * s) / 2) / s;
          reframe(PDFLib, pages[i], { x0: -ox, y0: -oy, x1: B.W / s - ox, y1: B.H / s - oy }, s);
        });
        return save(doc, f, "-margins");
      });
    }
  });

  /* ======================================================== several pages on one sheet */
  YP.registerTool("n-up-pdf", {
    actionLabel: "Put pages on sheets", preload: lib.pdfLib,
    options: () =>
      ui.seg("n", "Pages on each sheet", [2, 3, 4, 6, 8, 9, 16].map((n) => [n, n]), 2) + ui.select("size", "Sheet size", PAPERS, "a4") +
      ui.seg("orient", "Sheet direction", [["auto", "Best fit"], ["p", "Portrait"], ["l", "Landscape"]], "auto") +
      ui.seg("order", "Order", [["row", "Left to right"], ["col", "Top to bottom"]], "row") +
      `<div class="opt-2">${ui.input("gap", "Gap (mm)", "4", 'type="number" min="0" max="40"')}${ui.input("margin", "Edge (mm)", "6", 'type="number" min="0" max="60"')}</div>` +
      ui.check("border", "Draw a thin border around each page", true) + pagesField(),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib(), n = +o.n, gap = o.gap * MM, mg = o.margin * MM;
      return K.each(files, ctx, "Arranging", async (f, sub) => {
        const src = await flat(f), idx = lib.parseRanges(o.pages, src.getPageCount()), out = await PDFLib.PDFDocument.create(), stamps = [];
        for (const i of idx) stamps.push(await K.stamp(PDFLib, out, src.getPage(i)));
        const A = stamps[0]; let best = null;
        for (const land of o.orient === "auto" ? [false, true] : [o.orient === "l"]) for (let c = 1; c <= n; c++) {
          const r = Math.ceil(n / c); let [W, H] = ptSize(o.size); if (land) [W, H] = [H, W];
          const cw = (W - 2 * mg - gap * (c - 1)) / c, ch = (H - 2 * mg - gap * (r - 1)) / r, s = Math.min(cw / A.W, ch / A.H);
          if (cw > 0 && ch > 0 && (!best || s > best.s + 1e-6)) best = { s, c, r, W, H, cw, ch };
        }
        if (!best) throw new Error("The gap and edge are too big for this sheet size.");
        for (let k = 0; k < stamps.length; k += n) {
          const pg = out.addPage([best.W, best.H]); sub(k / stamps.length);
          stamps.slice(k, k + n).forEach((st, j) => {
            const col = o.order === "row" ? j % best.c : Math.floor(j / best.r), row = o.order === "row" ? Math.floor(j / best.c) : j % best.r, s = Math.min(best.cw / st.W, best.ch / st.H);
            const x = mg + col * (best.cw + gap) + (best.cw - st.W * s) / 2, y = best.H - mg - row * (best.ch + gap) - best.ch + (best.ch - st.H * s) / 2;
            st.draw(pg, x, y, s);
            if (o.border) pg.drawRectangle({ x, y, width: st.W * s, height: st.H * s, borderWidth: 0.6, borderColor: PDFLib.rgb(0.6, 0.6, 0.65) });
          });
        }
        return save(out, f, `-${n}-per-sheet`);
      });
    }
  });

  /* ======================================================== booklet */
  YP.registerTool("pdf-booklet-maker", {
    actionLabel: "Make booklet", preload: lib.pdfLib,
    options: () =>
      ui.select("size", "Paper you'll print on", PAPERS, "a4", "An A4 sheet folds into an A5 booklet.") + ui.seg("bind", "Reads from", [["l", "Left to right"], ["r", "Right to left"]], "l") +
      ui.input("gutter", "Space at the fold (mm)", "4", 'type="number" min="0" max="30"') + ui.check("marks", "Draw a light fold line", false) +
      ui.note("Print on both sides and choose <b>Flip on short edge</b>, then fold the stack in half. Blank pages are added so the count is a multiple of 4."),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib();
      return K.each(files, ctx, "Building", async (f) => {
        const src = await flat(f), n = src.getPageCount(), N = Math.ceil(n / 4) * 4, out = await PDFLib.PDFDocument.create(), st = [];
        for (let i = 0; i < n; i++) st.push(await K.stamp(PDFLib, out, src.getPage(i)));
        const [H, W] = ptSize(o.size), g = o.gutter * MM, hw = W / 2;
        const side = (a, b) => {
          const pg = out.addPage([W, H]); if (o.bind === "r") [a, b] = [b, a];
          [a, b].forEach((i, right) => { const p = st[i]; if (!p) return; const aw = hw - g, s = Math.min(aw / p.W, H / p.H), w = p.W * s; p.draw(pg, right ? hw + g + (aw - w) / 2 : (aw - w) / 2, (H - p.H * s) / 2, s); });
          if (o.marks) pg.drawLine({ start: { x: hw, y: 0 }, end: { x: hw, y: H }, thickness: 0.4, color: PDFLib.rgb(0.8, 0.8, 0.8), dashArray: [3, 3] });
        };
        for (let k = 0; k < N / 4; k++) { side(N - 1 - 2 * k, 2 * k); side(2 * k + 1, N - 2 - 2 * k); }
        return save(out, f, "-booklet");
      });
    }
  });

  /* ======================================================== header & footer */
  YP.registerTool("pdf-header-footer", {
    actionLabel: "Add header & footer", preload: lib.pdfLib,
    options: () =>
      ui.group("Header", `<div class="opt-3">${ui.input("hl", "Left")}${ui.input("hc", "Centre", "", 'placeholder="Company"')}${ui.input("hr", "Right")}</div>`) +
      ui.group("Footer", `<div class="opt-3">${ui.input("fl", "Left", "{date}")}${ui.input("fc", "Centre")}${ui.input("fr", "Right", "Page {page} of {pages}")}</div>`, "Use {page}, {pages}, {date} and {file} where you want them filled in.") +
      `<div class="opt-3">${ui.input("size", "Text size", "9", 'type="number" min="5" max="40"')}${ui.input("margin", "Edge (mm)", "9", 'type="number" min="2" max="60"')}${ui.color("color", "Colour", "#4A4560")}</div>` +
      ui.seg("font", "Font", [["Helvetica", "Clean"], ["TimesRoman", "Classic"], ["Courier", "Typewriter"]], "Helvetica") +
      ui.check("line", "Thin line under the header and above the footer", false) + ui.check("skip", "Skip the first page", false) + pagesField(),
    validate: (f, o) => (["hl", "hc", "hr", "fl", "fc", "fr"].some((k) => (o[k] || "").trim()) ? null : "Type something for the header or footer first."),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib(), m = o.margin * MM, date = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
      return K.each(files, ctx, "Stamping", async (f) => {
        const doc = await lib.openPdfLib(f), font = await doc.embedFont(PDFLib.StandardFonts[o.font]), pages = doc.getPages(), cache = {};
        for (const i of lib.parseRanges(o.pages, pages.length)) {
          if (o.skip && !i) continue;
          const pg = pages[i], B = K.vbox(pg), v = { page: i + 1, pages: pages.length, date, file: K.base(f) }, X = { l: [m * 1.4, "left"], c: [B.W / 2, "center"], r: [B.W - m * 1.4, "right"] };
          for (const z of ["h", "f"]) {
            const y = z === "h" ? B.H - m - o.size * 0.75 : m; let any = false;
            for (const a of ["l", "c", "r"]) { const t = K.tokens((o[z + a] || "").trim(), v); if (t) { any = true; await K.drawText(PDFLib, doc, pg, font, t, { x: X[a][0], y, size: +o.size, color: o.color, align: X[a][1], cache }); } }
            if (o.line && any) { const ly = z === "h" ? y - o.size * 0.6 : y + o.size * 1.3, p = B.map(m * 1.4, ly), q = B.map(B.W - m * 1.4, ly); pg.drawLine({ start: { x: p[0], y: p[1] }, end: { x: q[0], y: q[1] }, thickness: 0.5, color: K.rgb(PDFLib, o.color) }); }
          }
        }
        return save(doc, f, "-header-footer");
      });
    }
  });

  /* ======================================================== background */
  YP.registerTool("pdf-background-changer", {
    actionLabel: "Change background", preload: lib.pdfLib,
    options: () =>
      ui.seg("type", "Background", [["color", "Colour"], ["image", "Picture / letterhead"]], "color") +
      `<div data-c>${ui.color("color", "Page colour", "#FFF6E0")}</div><div data-i hidden><div class="field"><label>Picture (JPG or PNG)</label><input class="input" type="file" name="img" accept="image/png,image/jpeg"></div></div>` +
      ui.range("op", "Strength", 10, 100, 5, 100, "%") +
      ui.seg("mode", "Placement", [["behind", "Behind the content"], ["tint", "Tint over (scans)"]], "behind", "Scanned pages are one big picture, so choose Tint for them.") + pagesField(),
    bind: (ws, form) => form.addEventListener("change", () => { const i = form.elements.type.value === "image"; $("[data-c]", form).hidden = i; $("[data-i]", form).hidden = !i; }),
    validate: (f, o) => (o.type === "image" && !(o.img && o.img[0]) ? "Choose a background picture first." : null),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib();
      const pic = o.type === "image" ? await K.bytesOf(await lib.imageCanvas(o.img[0]), "image/png") : null;
      return K.each(files, ctx, "Painting", async (f) => {
        const doc = await lib.openPdfLib(f), img = pic ? await doc.embedPng(pic) : null, pages = doc.getPages();
        lib.parseRanges(o.pages, pages.length).forEach((i) => {
          const pg = pages[i], B = K.vbox(pg), b = B.box, common = { opacity: o.op / 100 };
          if (o.mode === "tint") common.blendMode = PDFLib.BlendMode.Multiply;
          pg.node.normalize();
          const c = doc.context, A = pg.node.Contents();
          if (A && A.size()) pg.node.wrapContentStreams(c.register(c.contentStream([PDFLib.pushGraphicsState()])), c.register(c.contentStream([PDFLib.popGraphicsState()])));
          pg.contentStream = undefined; pg.contentStreamRef = undefined;
          if (img) { const [x, y] = B.map(0, 0); pg.drawImage(img, { x, y, width: B.W, height: B.H, rotate: PDFLib.degrees(B.R), ...common }); }
          else pg.drawRectangle({ x: b.x, y: b.y, width: b.width, height: b.height, color: K.rgb(PDFLib, o.color), ...common });
          if (o.mode === "behind") { const a = pg.node.Contents(), last = a.get(a.size() - 1); a.remove(a.size() - 1); a.insert(0, last); }
        });
        return save(doc, f, "-background");
      });
    }
  });

  /* ======================================================== Bates numbering */
  YP.registerTool("bates-numbering", {
    actionLabel: "Add Bates numbers", sortable: true, preload: lib.pdfLib,
    options: () =>
      `<div class="opt-2">${ui.input("prefix", "Prefix", "DOC-", 'maxlength="30"')}${ui.input("suffix", "Suffix", "", 'maxlength="30"')}${ui.input("start", "Start at", "1", 'type="number" min="0"')}${ui.input("digits", "Digits", "6", 'type="number" min="1" max="12"')}</div>` +
      ui.select("pos", "Position", POS, "br") +
      `<div class="opt-3">${ui.input("size", "Text size", "10", 'type="number" min="5" max="40"')}${ui.input("margin", "Edge (mm)", "8", 'type="number" min="2" max="60"')}${ui.color("color", "Colour", "#1F1A3D")}</div>` +
      ui.check("box", "White box behind the number", true) + ui.note("Numbers continue from one file to the next, in the order shown. Drag the files to reorder."),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib(), m = o.margin * MM, S = +o.size, map = [];
      let n = +o.start || 0; const first = n;
      const fmt = (k) => (o.prefix || "") + String(k).padStart(+o.digits || 1, "0") + (o.suffix || "");
      const outputs = await K.each(files, ctx, "Numbering", async (f) => {
        const doc = await lib.openPdfLib(f), font = await doc.embedFont(PDFLib.StandardFonts.CourierBold), a = n;
        for (const pg of doc.getPages()) {
          const B = K.vbox(pg), t = fmt(n++); let w;
          try { w = font.widthOfTextAtSize(t, S); } catch (e) { throw new Error("Use English letters and numbers in the prefix and suffix."); }
          const x = o.pos[1] === "l" ? m : o.pos[1] === "r" ? B.W - m - w : (B.W - w) / 2, y = o.pos[0] === "b" ? m : B.H - m - S * 0.75;
          if (o.box) { const [bx, by] = B.map(x - 3, y - 3); pg.drawRectangle({ x: bx, y: by, width: w + 6, height: S + 5, color: PDFLib.rgb(1, 1, 1), rotate: PDFLib.degrees(B.R) }); }
          const [ux, uy] = B.map(x, y); pg.drawText(t, { x: ux, y: uy, size: S, font, color: K.rgb(PDFLib, o.color), rotate: PDFLib.degrees(B.R) });
        }
        map.push([f.name, fmt(a), fmt(n - 1)]);
        return save(doc, f, "-bates");
      });
      return { outputs, title: "Numbers added!", summary: `${esc(fmt(first))} to ${esc(fmt(n - 1))} across ${files.length} file${files.length > 1 ? "s" : ""}. Your next set starts at ${n}.`, html: files.length > 1 ? table(["File", "First number", "Last number"], map) : "" };
    }
  });

  /* ======================================================== blank pages */
  const LEVEL = { strict: 0.00002, normal: 0.0006, loose: 0.004 };
  YP.registerTool("remove-blank-pages", {
    actionLabel: "Remove marked pages", multiple: true, preload: () => Promise.all([lib.pdfjs(), lib.pdfLib()]),
    async onFiles(ws) { for (const f of ws.files) if (!f.bdoc) { f.bdoc = await K.openPdf(f.file); f.ink = []; f.set = {}; } },
    mainView(ws, main) {
      main.innerHTML = `<div class="ws-files-head"><h3 data-bh>Looking for blank pages…</h3><button class="btn btn-sm btn-soft" type="button" data-add>${icon("plus")} Add files</button></div><p class="hint">Pages marked in red will be removed. Click a page to change your mind.</p>`;
      $("[data-add]", main).onclick = () => ws.input.click();
      const del = (f, i) => f.set[i] ?? f.ink[i] <= LEVEL[ws.form ? ui.read(ws.form).level : "normal"];
      ws.blankPaint = () => {
        let n = 0;
        ws.files.forEach((f) => f.tiles.forEach((t, i) => { const d = f.ink[i] != null && del(f, i); t.classList.toggle("deleted", d); if (d) n++; }));
        $("[data-bh]", main).textContent = `${n} blank page${n === 1 ? "" : "s"} marked`;
      };
      ws.files.forEach((f) => {
        if (ws.files.length > 1) main.appendChild(h("h4", { text: f.name }));
        const g = h("div", { class: "page-grid" }); main.appendChild(g);
        f.tiles = Array.from({ length: f.bdoc.numPages }, (_, i) => {
          const t = h("div", { class: "page-tile", tabindex: 0, role: "button", "aria-label": "Page " + (i + 1), html: `<div class="pv"><span class="loader-dots"><i></i><i></i><i></i></span></div><div class="pn">Page ${i + 1}</div>` });
          t.onclick = () => { if (f.ink[i] == null) return; f.set[i] = !del(f, i); ws.blankPaint(); };
          t.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); t.click(); } };
          g.appendChild(t); return t;
        });
      });
      const list = ws.files.slice();
      ws.scan = (async () => {
        for (const f of list) for (let i = 0; i < f.bdoc.numPages; i++) {
          const c = await lib.renderPage(await f.bdoc.getPage(i + 1), 0.6), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, mx = Math.round(c.width * 0.02), my = Math.round(c.height * 0.02);
          let ink = 0, all = 0;
          for (let y = my; y < c.height - my; y++) for (let x = mx; x < c.width - mx; x++) { const k = (y * c.width + x) * 4; all++; if (Math.min(d[k], d[k + 1], d[k + 2]) < 225) ink++; }
          f.ink[i] = ink / Math.max(1, all); $(".pv", f.tiles[i]).replaceChildren(c);
          if (i % 4 === 3) { ws.blankPaint(); await YP.nextFrame(); }
        }
        ws.blankPaint();
      })();
    },
    options: () => ui.seg("level", "How strict", [["strict", "Only perfectly blank"], ["normal", "Normal"], ["loose", "Ignore specks (scans)"]], "normal"),
    bind: (ws, form) => form.addEventListener("change", () => ws.blankPaint()),
    async process(files, o, ctx) {
      const ws = ctx.ws, thr = LEVEL[o.level]; let gone = 0;
      ctx.progress(0.05, "Checking every page…"); await ws.scan;
      const outputs = await K.each(files, ctx, "Cleaning", async (f, sub, n) => {
        const x = ws.files[n], rm = x.ink.map((v, i) => ((x.set[i] ?? v <= thr) ? i : -1)).filter((i) => i >= 0);
        if (rm.length === x.ink.length) throw new Error(`Every page of “${f.name}” is marked. Keep at least one page.`);
        if (!rm.length) return null;
        const doc = await lib.openPdfLib(f); rm.reverse().forEach((i) => doc.removePage(i)); gone += rm.length;
        return save(doc, f, "-no-blanks");
      });
      if (!gone) throw new Error("No blank pages found, so there's nothing to remove. Try “Ignore specks” for scanned files, or click pages to mark them.");
      return { outputs, title: `${gone} blank page${gone > 1 ? "s" : ""} removed!` };
    }
  });

  /* ======================================================== table of contents */
  async function headings(doc) {
    const out = [], ol = await doc.getOutline().catch(() => null);
    if (ol && ol.length) {
      const walk = async (items, lv) => {
        for (const it of items) {
          try { const d = typeof it.dest === "string" ? await doc.getDestination(it.dest) : it.dest; if (d && d[0] != null) out.push({ t: it.title.trim(), p: (typeof d[0] === "number" ? d[0] : await doc.getPageIndex(d[0])) + 1, lv: Math.min(3, lv) }); } catch (e) { /* broken bookmark */ }
          if (it.items && lv < 3) await walk(it.items, lv + 1);
        }
      };
      await walk(ol, 1);
      if (out.length) return { list: out, from: "the PDF's own bookmarks" };
    }
    const all = [], size = {}, seen = {};
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i); await pg.getOperatorList();
      const L = await K.pdfLines(pg), on = new Set();
      L.lines.forEach((l) => { const t = l.t.replace(/\s+/g, " ").trim(), k = Math.round(l.h * 2) / 2; size[k] = (size[k] || 0) + t.length; if (!on.has(t)) { on.add(t); seen[t] = (seen[t] || 0) + 1; } all.push({ t, p: i, y: l.y, s: k, b: l.bold }); });
      pg.cleanup();
    }
    const body = +(Object.entries(size).sort((a, b) => b[1] - a[1])[0] || [10])[0], big = (l) => l.s > body * 1.14;
    const c = all.filter((l) => /\p{L}{2}/u.test(l.t) && l.t.length < 110 && l.t.length > 2 && seen[l.t] <= Math.max(2, doc.numPages * 0.3) && (big(l) || (l.b && l.s >= body && l.t.length < 70 && !/[.,;:]$/.test(l.t))));
    const sizes = [...new Set(c.map((l) => (big(l) ? l.s : 0)))].sort((a, b) => b - a);
    return { list: c.slice(0, 300).map((l) => ({ t: l.t, p: l.p, y: l.y, lv: Math.min(3, sizes.indexOf(big(l) ? l.s : 0) + 1) })), from: "the headings in the document" };
  }
  YP.registerTool("pdf-table-of-contents", {
    actionLabel: "Add contents page", multiple: false, preload: () => Promise.all([lib.pdfjs(), lib.pdfLib()]),
    async onFiles(ws) { YP.toast("Reading the headings…"); await openFirst(ws); const r = await headings(ws.doc); ws.toc = r.list; ws.tocFrom = r.from; },
    mainView(ws, main) {
      const draw = () => {
        main.innerHTML = `<div class="ws-files-head"><h3>${ws.toc.length} entries</h3><button class="btn btn-sm btn-soft" type="button" data-add>${icon("plus")} Add entry</button></div>
          <p class="hint">${ws.toc.length ? `Found from ${esc(ws.tocFrom)}. Edit the wording, page or level, or remove what you don't need.` : "No headings were found in this PDF. Add your entries here."}</p>
          <div class="toc-list">${ws.toc.map((e, i) => `<div class="toc-row lv${e.lv}" data-i="${i}"><input class="input" data-k="t" value="${esc(e.t)}" aria-label="Title"><input class="input" data-k="p" type="number" min="1" max="${ws.doc.numPages}" value="${e.p}" aria-label="Page"><select class="input" data-k="lv" aria-label="Level">${[1, 2, 3].map((n) => `<option value="${n}"${n === e.lv ? " selected" : ""}>Level ${n}</option>`).join("")}</select><button class="icon-btn sm" type="button" data-x aria-label="Remove">${icon("x")}</button></div>`).join("")}</div>`;
        $("[data-add]", main).onclick = () => { ws.toc.push({ t: "", p: 1, lv: 1 }); draw(); const l = $$(".toc-row input[data-k=t]", main); l[l.length - 1].focus(); };
        $$(".toc-row", main).forEach((r) => {
          const e = ws.toc[+r.dataset.i];
          r.oninput = (ev) => { const k = ev.target.dataset.k; e[k] = k === "t" ? ev.target.value : +ev.target.value; if (k === "p") delete e.y; if (k === "lv") r.className = "toc-row lv" + e.lv; };
          $("[data-x]", r).onclick = () => { ws.toc.splice(+r.dataset.i, 1); draw(); };
        });
      };
      draw();
    },
    options: () =>
      ui.input("title", "Heading", "Table of Contents") + ui.seg("num", "Page numbers count", [["new", "The contents page too"], ["old", "Only original pages"]], "new") +
      ui.seg("font", "Font", [["Helvetica", "Clean"], ["TimesRoman", "Classic"]], "Helvetica") +
      `<div class="opt-2">${ui.input("size", "Text size", "11", 'type="number" min="7" max="20"')}${ui.color("color", "Colour", "#2E294E")}</div>` +
      ui.seg("where", "Insert", [["0", "At the start"], ["1", "After the cover"]], "0") + ui.check("outline", "Also add bookmarks for the side panel", true),
    validate(f, o, ws) {
      const l = ws.toc.filter((e) => e.t.trim());
      if (!l.length) return "Add at least one entry.";
      if (l.some((e) => !(e.p >= 1 && e.p <= ws.doc.numPages))) return `Page numbers must be between 1 and ${ws.doc.numPages}.`;
    },
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib(), { PDFName, PDFHexString, PDFNumber } = PDFLib, doc = await lib.openPdfLib(files[0]), list = ctx.ws.toc.filter((e) => e.t.trim()), S = +o.size || 11, at = Math.min(+o.where, doc.getPageCount());
      const font = await doc.embedFont(PDFLib.StandardFonts[o.font]), bold = await doc.embedFont(PDFLib.StandardFonts[o.font === "Helvetica" ? "HelveticaBold" : "TimesRomanBold"]);
      const orig = doc.getPages(), B0 = K.vbox(orig[0]), W = B0.W, H = B0.H, m = Math.min(60, W * 0.1), lh = S * 1.85, cap1 = Math.floor((H - 2 * m - S * 4) / lh), cap = Math.floor((H - 2 * m) / lh);
      if (cap1 < 3) throw new Error("The pages are too small for a contents page at this text size.");
      const nT = list.length <= cap1 ? 1 : 1 + Math.ceil((list.length - cap1) / cap), cache = {}, c = doc.context;
      const tp = Array.from({ length: nT }, (_, i) => doc.insertPage(at + i, [W, H]));
      const width = (t, s, f = font) => { try { return f.widthOfTextAtSize(t, s); } catch (e) { return t.length * s * 0.55; } };
      await K.drawText(PDFLib, doc, tp[0], bold, o.title.trim() || "Table of Contents", { x: m, y: H - m - S * 1.6, size: S * 1.9, color: o.color, cache });
      const dest = (e) => { const pg = orig[e.p - 1], B = K.vbox(pg), y = B.map(0, e.y != null ? Math.min(B.H, B.H - e.y + S * 2.5) : B.H)[1]; return c.obj([pg.ref, PDFName.of("XYZ"), null, B.R ? null : y, null]); };
      for (let i = 0; i < list.length; i++) {
        const e = list[i], first = i < cap1, pg = tp[first ? 0 : 1 + Math.floor((i - cap1) / cap)], row = first ? i : (i - cap1) % cap, y = (first ? H - m - S * 4.4 : H - m - S) - row * lh, x = m + (e.lv - 1) * S * 1.6, f = e.lv === 1 ? bold : font;
        const num = String(o.num === "new" && e.p - 1 >= at ? e.p + nT : e.p), nw = font.widthOfTextAtSize(num, S);
        let t = e.t.trim();
        if (x + width(t, S, f) > W - m - nw - 24) { while (t.length > 4 && x + width(t + "...", S, f) > W - m - nw - 24) t = t.slice(0, -1).trimEnd(); t += "..."; }
        await K.drawText(PDFLib, doc, pg, f, t, { x, y, size: S, color: o.color, cache });
        pg.drawText(num, { x: W - m - nw, y, size: S, font, color: K.rgb(PDFLib, o.color) });
        const a = x + width(t, S, f) + 6, b = W - m - nw - 5;
        if (b > a + 6) pg.drawLine({ start: { x: a, y: y + 1 }, end: { x: b, y: y + 1 }, thickness: 0.7, color: PDFLib.rgb(0.65, 0.63, 0.7), dashArray: [0.7, 3] });
        const ref = c.register(c.obj({ Type: "Annot", Subtype: "Link", Rect: [x, y - S * 0.4, W - m, y + S], Border: [0, 0, 0], Dest: dest(e) })), an = pg.node.Annots();
        if (an) an.push(ref); else pg.node.set(PDFName.of("Annots"), c.obj([ref]));
      }
      if (o.outline) {
        const root = c.nextRef(), nodes = list.map((e) => ({ e, ref: c.nextRef(), kids: [] })), top = { ref: root, kids: [] }, st = [[0, top]];
        nodes.forEach((n) => { while (st.length > 1 && st[st.length - 1][0] >= n.e.lv) st.pop(); n.par = st[st.length - 1][1]; n.par.kids.push(n); st.push([n.e.lv, n]); });
        nodes.forEach((n) => {
          const sib = n.par.kids, i = sib.indexOf(n), d = c.obj({ Title: PDFHexString.fromText(n.e.t.trim()), Parent: n.par.ref, Dest: dest(n.e) });
          if (i) d.set(PDFName.of("Prev"), sib[i - 1].ref); if (i < sib.length - 1) d.set(PDFName.of("Next"), sib[i + 1].ref);
          if (n.kids.length) { d.set(PDFName.of("First"), n.kids[0].ref); d.set(PDFName.of("Last"), n.kids[n.kids.length - 1].ref); d.set(PDFName.of("Count"), PDFNumber.of(-n.kids.length)); }
          c.assign(n.ref, d);
        });
        c.assign(root, c.obj({ Type: "Outlines", First: top.kids[0].ref, Last: top.kids[top.kids.length - 1].ref, Count: top.kids.length }));
        doc.catalog.set(PDFName.of("Outlines"), root);
      }
      return { outputs: [await save(doc, files[0], "-with-contents")], title: "Contents page added!", summary: `${list.length} clickable entries on ${nT} page${nT > 1 ? "s" : ""}.` };
    }
  });

  /* ======================================================== flatten */
  YP.registerTool("flatten-pdf", {
    actionLabel: "Flatten PDF", preload: lib.pdfLib,
    options: () => ui.note("Filled form fields, signatures, stamps and comments become part of the page, so they print correctly and can't be edited or moved. Normal text stays selectable.") + ui.note("Keep your original file if you still need to fill the form.", true),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib(), N = PDFLib.PDFName; let total = 0;
      const outputs = await K.each(files, ctx, "Flattening", async (f, sub) => {
        const src = await lib.openPdfLib(f);
        src.getPages().forEach((p) => { const a = p.node.Annots(); for (let i = 0; a && i < a.size(); i++) { const d = a.lookup(i), t = d && d.get && String(d.get(N.of("Subtype"))); if (t && t !== "/Link" && t !== "/Popup") total++; } });
        sub(0.4);
        const r = await YP.qpdf(["--generate-appearances", "--flatten-annotations=all", "IN", "OUT"], new Uint8Array(await lib.buffer(f)));
        if (!r.out || r.code === 2) throw new Error(`Couldn't flatten “${f.name}”. Try Repair PDF first.`);
        const d = await PDFLib.PDFDocument.load(r.out, { updateMetadata: false });
        d.catalog.delete(N.of("AcroForm"));
        return save(d, f, "-flattened");
      });
      return { outputs, title: "PDF flattened!", summary: total ? `${total} form field${total > 1 ? "s or notes are" : " or note is"} now part of the page.` : "This PDF had no form fields or notes, so it looks exactly the same." };
    }
  });

  /* ======================================================== repair */
  YP.registerTool("repair-pdf", {
    actionLabel: "Repair PDF", preload: () => Promise.all([lib.pdfLib(), lib.pdfjs()]),
    options: () => ui.note("MiThinkBot rebuilds the file's broken index and structure. If that isn't enough, it saves every page that can still be drawn as a picture.") + ui.note("Pages whose data is missing from the file can't be brought back by any tool.", true),
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib(), rep = [];
      const check = async (b) => {
        const d = await lib.openPdfjs(new Blob([b])), n = d.numPages; let ok = 0;
        for (let i = 1; i <= n; i++) { try { const p = await d.getPage(i); await p.getOperatorList(); ok++; } catch (e) { /* unreadable page */ } }
        d.destroy(); return { n, ok };
      };
      const outputs = await K.each(files, ctx, "Repairing", async (f, sub) => {
        let u8 = new Uint8Array(await lib.buffer(f));
        const head = new TextDecoder("latin1").decode(u8.subarray(0, 1024)).indexOf("%PDF-"); if (head > 0) u8 = u8.slice(head);
        sub(0.2, "Rebuilding the structure…");
        let r = null, c = null;
        try { r = await YP.qpdf(["IN", "OUT"], u8); if (r.out) c = await check(r.out); } catch (e) { console.warn(e); }
        if (r && !r.out && /password/i.test(r.log || "")) throw new Error(`“${f.name}” is password-protected, not damaged. Use Unlock PDF.`);
        // second try: read every object one by one, ignoring the broken index
        if (!c || !c.ok) try { const d2 = await PDFLib.PDFDocument.load(u8, { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false }), b = await d2.save({ useObjectStreams: false }), c2 = await check(b); if (c2.ok) { r = { out: b, log: "reconstruct" }; c = c2; } } catch (e) { console.warn(e); }
        if (c && c.n && c.ok) {
          const hurt = head !== 0 || /warning|damaged|reconstruct/i.test(r.log);
          rep.push([f.name, hurt ? "Repaired" : "No damage found", `${c.ok} of ${c.n} pages readable`]);
          return { name: K.base(f) + "-repaired.pdf", blob: lib.pdfBlob(r.out) };
        }
        sub(0.5, "Saving the pages that still draw…");
        const lost = () => new Error(`“${f.name}” is too badly damaged to repair — no pages could be read from it.`);
        let d; try { d = await lib.openPdfjs(new Blob([u8])); } catch (e) { throw lost(); }
        const out = await PDFLib.PDFDocument.create(); let ok = 0;
        for (let i = 1; i <= d.numPages; i++) {
          try { const pg = await d.getPage(i), vp = pg.getViewport({ scale: 1 }), cv = await lib.renderPage(pg, 2), img = await out.embedJpg(await K.bytesOf(cv, "image/jpeg", 0.9)); out.addPage([vp.width, vp.height]).drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height }); ok++; } catch (e) { /* page is gone */ }
        }
        if (!ok) throw lost();
        rep.push([f.name, "Rescued as pictures", `${ok} of ${d.numPages} pages saved`]);
        return save(out, f, "-repaired");
      });
      return { outputs, title: "Done!", html: table(["File", "Result", "Pages"], rep) };
    }
  });

  /* ======================================================== grayscale */
  YP.registerTool("grayscale-pdf", {
    actionLabel: "Make it grayscale", preload: () => Promise.all([lib.pdfLib(), lib.pdfjs()]),
    options: () =>
      ui.seg("dpi", "Quality", [["110", "Small file"], ["150", "Standard"], ["220", "Print"]], "150") + ui.seg("mode", "Style", [["gray", "Grayscale"], ["bw", "Pure black & white"]], "gray", "Black & white suits text scans and saves the most ink.") +
      ui.range("light", "Brightness", -40, 40, 5, 0, "%") + ui.check("text", "Keep English text selectable", true) + pagesField() + ui.note("Converted pages are redrawn as high-quality pictures."),
    process: (files, o, ctx) => K.each(files, ctx, "Converting", async (f, sub) => {
      const paint = (c) => {
        const x = c.getContext("2d"), d = x.getImageData(0, 0, c.width, c.height), p = d.data, add = o.light * 2.55;
        for (let i = 0; i < p.length; i += 4) { let g = p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114 + add; if (o.mode === "bw") g = g > 165 ? 255 : g < 110 ? 0 : (g - 110) * 4.6; p[i] = p[i + 1] = p[i + 2] = g; }
        x.putImageData(d, 0, 0);
      };
      return { name: K.base(f) + (o.mode === "bw" ? "-bw" : "-grayscale") + ".pdf", blob: lib.pdfBlob(await K.rasterPdf(f, { dpi: +o.dpi, q: 0.82, text: o.text, pages: o.pages, sub, ctx, paint })) };
    })
  });
})();
