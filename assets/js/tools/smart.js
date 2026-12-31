/* ==========================================================================
   MiThinkBot — smart tools: Resize photo to KB, Exam photo & signature,
   Document scanner, Signature maker, Resume builder (all in-browser)
   ========================================================================== */
(function () {
  "use strict";
  const YP = window.YP, lib = YP.lib, ui = YP.ui, { h, $, $$, icon, esc } = YP;
  const V = YP.root + "assets/vendor/";
  const KB = 1024;

  /* ---------------------------------------------------------- fit an image into a KB range */
  async function fitKB(canvas, maxKB, minKB = 0, fmt = "image/jpeg", allowShrink = true) {
    let c = canvas, best = null;
    for (let round = 0; round < 8; round++) {
      let lo = 0.08, hi = 0.97, fit = null;
      const top = await lib.toBlob(c, fmt, hi);
      if (top.size <= maxKB * KB) fit = { blob: top, q: hi };
      else {
        for (let i = 0; i < 9; i++) {
          const mid = (lo + hi) / 2, b = await lib.toBlob(c, fmt, mid);
          if (b.size <= maxKB * KB) { fit = { blob: b, q: mid }; lo = mid; } else hi = mid;
        }
      }
      if (fit) { best = Object.assign(fit, { w: c.width, h: c.height, under: fit.blob.size < minKB * KB }); break; }
      if (!allowShrink) { const b = await lib.toBlob(c, fmt, 0.08); best = { blob: b, q: 0.08, w: c.width, h: c.height, over: true }; break; }
      const s = document.createElement("canvas"); s.width = Math.max(16, Math.round(c.width * 0.85)); s.height = Math.max(16, Math.round(c.height * 0.85));
      const x = s.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, s.width, s.height);
      c = s;
    }
    return best;
  }
  /* Forms that demand a MINIMUM size reject tiny-but-valid JPEGs. Pad with a JPEG comment
     segment (ignored by every viewer, pixels unchanged) until the file reaches the minimum. */
  async function padJpeg(blob, minBytes) {
    if (blob.size >= minBytes || blob.type !== "image/jpeg") return blob;
    const u8 = new Uint8Array(await blob.arrayBuffer());
    let need = minBytes - u8.length + 512; // land comfortably above the minimum
    const segs = [];
    while (need > 0) {
      const n = Math.min(65533, Math.max(1, need));
      const seg = new Uint8Array(4 + n); seg[0] = 0xff; seg[1] = 0xfe; seg[2] = ((n + 2) >> 8) & 255; seg[3] = (n + 2) & 255; seg.fill(32, 4);
      segs.push(seg); need -= n + 4;
    }
    const at = u8[2] === 0xff && u8[3] === 0xe0 ? 4 + (u8[4] << 8) + u8[5] : 2; // after the JFIF header, which must come first
    return new Blob([u8.subarray(0, at), ...segs, u8.subarray(at)], { type: "image/jpeg" });
  }
  const whiteBg = (src) => { const c = document.createElement("canvas"); c.width = src.width; c.height = src.height; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0); return c; };
  const kbStr = (b) => (b / KB).toFixed(1) + " KB";
  /* high-quality resize (halving steps), self-contained */
  function scale(src, w, hh) {
    let cur = src;
    while (cur.width / 2 > w && cur.height / 2 > hh) { const t = document.createElement("canvas"); t.width = Math.round(cur.width / 2); t.height = Math.round(cur.height / 2); const x = t.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(cur, 0, 0, t.width, t.height); cur = t; }
    const o = document.createElement("canvas"); o.width = Math.max(1, Math.round(w)); o.height = Math.max(1, Math.round(hh));
    const x = o.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(cur, 0, 0, o.width, o.height);
    return o;
  }
  async function decode(file) { return YP.imageMore ? YP.imageMore.toCanvas(file) : lib.imageCanvas(file); }

  /* ======================================================== resize photo to KB */
  YP.registerTool("compress-image-to-kb", {
    actionLabel: "Resize to KB",
    options: () =>
      ui.input("kb", "Maximum file size (KB)", "50", 'type="number" min="5" step="1"', "Common: 20, 50, 100, 200 KB") +
      `<div class="quick-chips" style="justify-content:flex-start;margin:-4px 0 12px">${[10, 20, 50, 100, 200, 500].map((k) => `<button type="button" class="chip" data-kb="${k}">${k} KB</button>`).join("")}</div>` +
      ui.input("minkb", "Minimum size (KB, optional)", "", 'type="number" min="0" step="1"', "Some forms also set a minimum, e.g. 20–50 KB.") +
      `<div class="row">${ui.input("w", "Width px (optional)", "", 'type="number" min="16"')}${ui.input("h", "Height px (optional)", "", 'type="number" min="16"')}</div>` +
      ui.seg("fmt", "Format", [["jpg", "JPG"], ["webp", "WebP"]], "jpg"),
    bind(ws, form) { $$("[data-kb]", form).forEach((b) => (b.onclick = () => { form.kb.value = b.dataset.kb; })); },
    validate: (f, o) => (!(o.kb >= 5) ? "Enter a target of at least 5 KB." : o.minkb && o.minkb >= o.kb ? "Minimum must be smaller than the maximum." : null),
    async process(files, o, ctx) {
      const outs = [], warns = [];
      for (let i = 0; i < files.length; i++) {
        ctx.check();
        ctx.progress(i / files.length, `Fitting ${files[i].name} under ${o.kb} KB…`);
        let c = whiteBg(await decode(files[i]));
        if (o.w || o.h) {
          const w = o.w || Math.round(c.width * (o.h / c.height)), hh = o.h || Math.round(c.height * (o.w / c.width));
          c = scale(c, w, hh);
        }
        const r = await fitKB(c, +o.kb, +o.minkb || 0, o.fmt === "webp" ? "image/webp" : "image/jpeg", !(o.w || o.h));
        if (r.under) { r.blob = await padJpeg(r.blob, o.minkb * KB); if (r.blob.size < o.minkb * KB) warns.push(`${files[i].name} couldn't reach your ${o.minkb} KB minimum.`); }
        if (r.over) warns.push(`${files[i].name} couldn't go below ${kbStr(r.blob.size)} at that exact size.`);
        outs.push({ name: `${YP.baseName(files[i].name)}-${Math.ceil(r.blob.size / KB)}kb.${o.fmt}`, blob: r.blob, before: files[i].size, info: `${r.w}×${r.h}` });
        await ctx.tick();
      }
      return { outputs: outs, zipName: `mithinkbot-${o.kb}kb.zip`, title: warns.length ? "Done — with a note" : `All under ${o.kb} KB!`, summary: warns.length ? esc(warns.join(" ")) : outs.map((x) => `${kbStr(x.blob.size)} (${x.info})`).slice(0, 4).join(" · ") };
    }
  });

  /* ======================================================== exam photo & signature */
  // [width, height, min KB, max KB, DPI, how the notice words it]. Read in the official documents on 23 December 2026, except where "src" is empty.
  const NOPX = "The notice sets no pixel size, only the KB range.";
  const BANK = { photo: [200, 230, 20, 50, 200, ""], sign: [140, 60, 10, 20, 200, "Black ink. Not in capital letters."], thumb: [240, 240, 20, 50, 200, "Left thumb, black or blue ink on white paper."], decl: [800, 400, 50, 100, 200, "In your own handwriting, in English, not in capital letters."] };
  const EXAMS = {
    ssc: { name: "SSC (CGL, CHSL, GD)", src: "the SSC CGL, CHSL and GD 2026 notices", live: 1, sign: [709, 236, 10, 20, 300, "About 6 × 2 cm."] },
    upsc: { name: "UPSC (CSE, NDA, CDS)", src: "UPSC's upload instructions", files: { photo: "photo", sign: "signature" }, photo: [413, 531, 20, 200, 300, "Your face should fill about three quarters of the photo. " + NOPX], sign: [500, 500, 20, 100, 300, "Sign three times, one below the other, on one white sheet in black ink. Put all three in the frame."] },
    ibps: { name: "IBPS (PO, Clerk, RRB)", src: "the IBPS PO 2026 notification", ...BANK },
    sbi: { name: "SBI (PO, Clerk)", src: "the SBI PO 2026 advertisement", ...BANK },
    neet: { name: "NEET UG (NTA)", src: "the NEET UG 2026 bulletin", photo: [413, 531, 10, 200, 300, "Face 80% of the picture, white background. " + NOPX], sign: [600, 200, 10, 100, 300, NOPX], thumb: [1000, 700, 50, 200, 200, "Fingers and thumbs of both hands in one picture. The bulletin prints 10–200 KB and 50–300 KB; 50–200 KB fits both."] },
    jee: { name: "JEE Main (NTA)", src: "the JEE Main 2027 bulletin", photo: [413, 531, 10, 200, 300, "Face 80% of the picture, white background. " + NOPX], sign: [600, 200, 10, 100, 300, NOPX] },
    cuet: { name: "CUET UG (NTA)", src: "the CUET UG 2026 bulletin", photo: [413, 531, 10, 200, 300, "Face 80% of the picture, white background. " + NOPX], sign: [600, 200, 10, 50, 300, NOPX] },
    rrb: { name: "Railway RRB (NTPC)", src: "", live: 1, sign: [560, 240, 30, 49, 200, "At least 140 × 60 px."] },
    custom: { name: "Custom size…", photo: [350, 450, 20, 50], sign: [400, 200, 10, 20], thumb: [240, 240, 20, 50], decl: [800, 400, 50, 100] }
  };
  const examKind = (o) => { const e = EXAMS[o.preset] || EXAMS.ssc; return e[o.kind] ? o.kind : e.photo ? "photo" : "sign"; };
  const examSpec = (o) => {
    if (o.preset === "custom") return [+o.cw || 350, +o.ch || 450, +o.cmin || 0, +o.cmax || 50];
    return (EXAMS[o.preset] || EXAMS.ssc)[examKind(o)];
  };
  /* write the print resolution into the JPEG header, because some notices give the size in cm or ask for 200 DPI */
  async function setDpi(blob, dpi) {
    const u = new Uint8Array(await blob.arrayBuffer());
    if (!dpi || u[2] !== 0xff || u[3] !== 0xe0 || u[6] !== 0x4a) return blob; // not a JFIF header
    u[13] = 1; u[14] = u[16] = dpi >> 8; u[15] = u[17] = dpi & 255;
    return new Blob([u], { type: "image/jpeg" });
  }
  /* make a scanned signature crisp: white paper, dark ink */
  function cleanInk(c) {
    const x = c.getContext("2d"), d = x.getImageData(0, 0, c.width, c.height), p = d.data;
    let sum = 0; for (let i = 0; i < p.length; i += 4) sum += p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11;
    const avg = sum / (p.length / 4), th = avg * 0.72;
    for (let i = 0; i < p.length; i += 4) {
      const g = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11;
      if (g > th) p[i] = p[i + 1] = p[i + 2] = 255; else { const v = Math.max(0, g * 0.45); p[i] = p[i + 1] = p[i + 2] = v; }
    }
    x.putImageData(d, 0, 0);
    return c;
  }
  YP.registerTool("exam-photo-resizer", {
    actionLabel: "Make it form-ready", optionsTitle: "Exam & type", keepOnChange: true,
    preload: () => YP.loadScript(V + "cropper.min.js"),
    mainView(ws, main) {
      YP.loadCSS("assets/vendor/cropper.min.css");
      main.innerHTML = `<div class="ws-files-head"><h3>Crop to the required shape</h3><div class="row" style="gap:6px">
        <button class="icon-btn" type="button" data-act="rl" aria-label="Rotate left">${icon("rotl")}</button><button class="icon-btn" type="button" data-act="rr" aria-label="Rotate right">${icon("rotr")}</button>
        <button class="icon-btn" type="button" data-act="zi" aria-label="Zoom in">${icon("zoomin")}</button><button class="icon-btn" type="button" data-act="zo" aria-label="Zoom out">${icon("zoomout")}</button>
        <button class="btn btn-sm btn-soft" type="button" data-act="change">${icon("refresh")} Change</button></div></div>
        <div class="crop-stage"><img alt="Your photo or signature"></div>`;
      const img = $("img", main);
      img.src = URL.createObjectURL(ws.files[0].file);
      YP.loadScript(V + "cropper.min.js").then(() => {
        if (ws.cropper) ws.cropper.destroy();
        const s = examSpec(ws.form ? ui.read(ws.form) : { preset: "ssc", kind: "sign" });
        ws.cropper = new window.Cropper(img, { viewMode: 1, aspectRatio: s[0] / s[1], autoCropArea: 0.85, background: false });
      });
      main.onclick = (e) => {
        const b = e.target.closest("[data-act]"); if (!b) return;
        if (b.dataset.act === "change") return ws.input.click();
        const c = ws.cropper; if (!c) return;
        ({ rl: () => c.rotate(-90), rr: () => c.rotate(90), zi: () => c.zoom(0.08), zo: () => c.zoom(-0.08) })[b.dataset.act]();
      };
    },
    options: () =>
      ui.select("preset", "Exam", Object.entries(EXAMS).map(([k, v]) => [k, v.name]), "ssc") +
      ui.seg("kind", "What is it?", [["photo", "Photo"], ["sign", "Signature"], ["thumb", "Thumb"], ["decl", "Declaration"]], "photo") +
      `<div data-custom hidden><div class="row">${ui.input("cw", "Width px", "350", 'type="number" min="20"')}${ui.input("ch", "Height px", "450", 'type="number" min="20"')}</div><div class="row">${ui.input("cmin", "Min KB", "20", 'type="number" min="0"')}${ui.input("cmax", "Max KB", "50", 'type="number" min="2"')}</div></div>` +
      `<div class="opt-note" data-spec></div>` +
      ui.check("clean", "Clean up paper background (great for signatures & thumbs)", false) +
      ui.note("Rules change. Compare the size with your own notification before you upload.", true),
    bind(ws, form) {
      if (!ws._prefilled) ws.cleanBy = {}; // a new job begins with the usual settings
      let last;
      const upd = () => {
        const o = ui.read(form), e = EXAMS[o.preset];
        $("[data-custom]", form).hidden = o.preset !== "custom";
        form.querySelectorAll('input[name="kind"]').forEach((r) => { const ok = !!e[r.value]; r.disabled = !ok; r.closest("label").style.opacity = ok ? 1 : 0.4; });
        const kind = examKind(o), pick = form.querySelector(`input[name="kind"][value="${kind}"]`); if (pick && !pick.checked) pick.checked = true;
        const s = examSpec(ui.read(form));
        $("[data-spec]", form).innerHTML = `<b>${s[0]} × ${s[1]} px</b> · ${s[2] ? s[2] + "–" : "up to "}${s[3]} KB · JPG` + (s[5] ? `<br>${esc(s[5])}` : "") + (e.live ? "<br>This form takes your photo live, so there is no photo file to prepare." : "") +
          (o.preset === "custom" ? "" : `<br><small>${e.src ? "Checked on 23 December 2026 against " + esc(e.src) + "." : "Reported by several exam sites for CEN 06/2026. We couldn't open the official notice, so compare before you upload."}</small>`);
        const k = ui.read(form).kind; if (k !== last) { last = k; form.clean.checked = ws.cleanBy[k] ?? k !== "photo"; } // cleaning suits signatures and thumbs, it would turn a photo black and white
        if (ws.cropper && ws.cropper.options.aspectRatio !== s[0] / s[1]) ws.cropper.setAspectRatio(s[0] / s[1]); // only when needed, it moves the frame
      };
      form.clean.addEventListener("change", () => (ws.cleanBy[ui.read(form).kind] = form.clean.checked)); // remembered for photo and signature separately
      form.addEventListener("change", upd); form.addEventListener("input", upd); upd();
    },
    async process(files, o, ctx) {
      const c0 = ctx.ws.cropper;
      if (!c0) throw new Error("The editor is still loading — try again in a second.");
      const [w, hh, mn, mx] = examSpec(o);
      ctx.progress(0.2, "Cropping to exact size…");
      let c = whiteBg(c0.getCroppedCanvas({ width: w, height: hh, imageSmoothingQuality: "high", fillColor: "#fff" }));
      if (o.clean) cleanInk(c);
      ctx.progress(0.5, `Fitting into ${mn ? mn + "–" : ""}${mx} KB…`);
      const r = await fitKB(c, mx, mn, "image/jpeg", false);
      const E = EXAMS[o.preset] || {}, label = E.name || "custom", kind = examKind(o), dpi = o.preset === "custom" ? 0 : examSpec(o)[4];
      let note = "";
      r.blob = await setDpi(r.blob, dpi);
      if (r.under) { r.blob = await padJpeg(r.blob, mn * KB); r.under = false; note = ` · topped up to meet the ${mn} KB minimum (picture unchanged)`; }
      return {
        outputs: [{ name: E.files ? E.files[kind] + ".jpg" : `${o.preset}-${kind}-${w}x${hh}-${Math.ceil(r.blob.size / KB)}kb.jpg`, blob: r.blob }],
        title: r.under ? "Ready — please check the size note" : "Form-ready! ✅", summary: `${label} · ${w}×${hh} px · <b>${kbStr(r.blob.size)}</b> (limit ${mn ? mn + "–" : ""}${mx} KB)${note}`
      };
    }
  });

  /* ======================================================== document scanner */
  function enhance(c, mode) {
    if (mode === "original") return c;
    const x = c.getContext("2d"), W = c.width, H = c.height, d = x.getImageData(0, 0, W, H), p = d.data, n = W * H;
    const gray = new Uint8ClampedArray(n);
    for (let i = 0, j = 0; j < n; i += 4, j++) gray[j] = p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114;
    const hist = new Uint32Array(256); gray.forEach((g) => hist[g]++);
    let lo = 0, hi = 255, acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.02) { lo = v; break; } }
    acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.05) { hi = v; break; } }
    const span = Math.max(1, hi - lo), st = (v) => Math.max(0, Math.min(255, ((v - lo) * 255) / span));
    if (mode === "color") {
      for (let i = 0; i < p.length; i += 4) { for (let k = 0; k < 3; k++) p[i + k] = st(p[i + k]); const m = (p[i] + p[i + 1] + p[i + 2]) / 3; for (let k = 0; k < 3; k++) p[i + k] = Math.max(0, Math.min(255, m + (p[i + k] - m) * 1.25)); }
    } else if (mode === "gray") {
      for (let i = 0, j = 0; j < n; i += 4, j++) p[i] = p[i + 1] = p[i + 2] = st(gray[j]);
    } else { // "bw": adaptive threshold with an integral image — removes shadows, gives a clean "scanned" page
      const I = new Float64Array((W + 1) * (H + 1));
      for (let y = 1; y <= H; y++) { let row = 0; for (let xx = 1; xx <= W; xx++) { row += gray[(y - 1) * W + xx - 1]; I[y * (W + 1) + xx] = I[(y - 1) * (W + 1) + xx] + row; } }
      const r = Math.max(8, Math.round(Math.min(W, H) / 24));
      for (let y = 0; y < H; y++) {
        const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
        for (let xx = 0; xx < W; xx++) {
          const x0 = Math.max(0, xx - r), x1 = Math.min(W, xx + r + 1);
          const s = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0];
          const mean = s / ((x1 - x0) * (y1 - y0)), g = gray[y * W + xx], i = (y * W + xx) * 4;
          const v = g > mean * 0.9 ? 255 : Math.max(0, g * 0.55 - 20);
          p[i] = p[i + 1] = p[i + 2] = v;
        }
      }
    }
    x.putImageData(d, 0, 0);
    return c;
  }
  YP.registerTool("document-scanner", {
    actionLabel: "Make scanned PDF", sortable: true,
    options: () =>
      `<button class="btn btn-soft btn-block" type="button" data-cam style="margin-bottom:14px">${icon("image")} Take a photo with camera</button>` +
      ui.seg("mode", "Scan look", [["bw", "Clean B&W"], ["gray", "Grayscale"], ["color", "Color boost"], ["original", "Original"]], "bw", "“Clean B&W” removes shadows and makes text crisp — best for notes and forms.") +
      ui.seg("size", "Page", [["a4", "A4"], ["fit", "Fit photo"]], "a4") +
      ui.seg("quality", "Quality", [["1600", "Standard"], ["2400", "High"]], "1600"),
    bind(ws, form) {
      const cam = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true });
      cam.addEventListener("change", () => { ws.add(Array.from(cam.files)); cam.value = ""; });
      form.appendChild(cam);
      $("[data-cam]", form).onclick = () => cam.click();
    },
    async process(files, o, ctx) {
      const PDFLib = await lib.pdfLib();
      const doc = await PDFLib.PDFDocument.create();
      for (let i = 0; i < files.length; i++) {
        ctx.check();
        ctx.progress(i / files.length, `Scanning page ${i + 1} of ${files.length}…`);
        let c = await decode(files[i]);
        const max = +o.quality, s = Math.min(1, max / Math.max(c.width, c.height));
        if (s < 1) c = scale(c, c.width * s, c.height * s);
        c = enhance(whiteBg(c), o.mode);
        const jpg = await doc.embedJpg(new Uint8Array(await (await lib.toBlob(c, "image/jpeg", o.mode === "bw" ? 0.8 : 0.86)).arrayBuffer()));
        let [pw, ph] = o.size === "a4" ? [595.28, 841.89] : [c.width * 0.6, c.height * 0.6];
        if (o.size === "a4" && c.width > c.height) [pw, ph] = [ph, pw];
        const sc = Math.min((pw - (o.size === "a4" ? 24 : 0)) / c.width, (ph - (o.size === "a4" ? 24 : 0)) / c.height);
        doc.addPage([pw, ph]).drawImage(jpg, { x: (pw - c.width * sc) / 2, y: (ph - c.height * sc) / 2, width: c.width * sc, height: c.height * sc });
        c.width = c.height = 0;
        await ctx.tick();
      }
      doc.setProducer("MiThinkBot"); doc.setTitle("Scanned document");
      return { outputs: [{ name: `mithinkbot-scan-${new Date().toISOString().slice(0, 10)}.pdf`, blob: lib.pdfBlob(await doc.save()) }], title: "Your scan is ready!", summary: `${files.length} page${files.length > 1 ? "s" : ""} · tip: use OCR Image to Text to copy the words` };
    }
  });

  /* ======================================================== signature maker */
  function trim(c, pad = 10) {
    const x = c.getContext("2d"), d = x.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y++) for (let xx = 0; xx < c.width; xx++) if (d[(y * c.width + xx) * 4 + 3] > 12) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    const o = document.createElement("canvas"); o.width = x1 - x0 + pad * 2; o.height = y1 - y0 + pad * 2;
    o.getContext("2d").drawImage(c, x0 - pad, y0 - pad, o.width, o.height, 0, 0, o.width, o.height);
    return o;
  }
  /* photo of a signature on paper → transparent PNG with solid ink */
  function photoToInk(src, ink) {
    const c = document.createElement("canvas"); c.width = src.width; c.height = src.height;
    const x = c.getContext("2d"); x.drawImage(src, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
    let sum = 0; for (let i = 0; i < p.length; i += 4) sum += p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11;
    const avg = sum / (p.length / 4), th = avg * 0.7, n = parseInt(ink.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    for (let i = 0; i < p.length; i += 4) {
      const v = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11;
      const a = v < th ? Math.min(255, ((th - v) / th) * 255 * 2.2) : 0;
      p[i] = r; p[i + 1] = g; p[i + 2] = b; p[i + 3] = a;
    }
    x.putImageData(d, 0, 0);
    return c;
  }
  YP.registerTool("signature-maker", {
    actionLabel: "Download signature", noFiles: true, optionsTitle: "Ink & output",
    mainView(ws, main) {
      ws.sig = ws.sig || { mode: ws.files.length ? "photo" : "draw" };
      const st = ws.sig;
      main.innerHTML = `<div class="seg" style="margin-bottom:14px">${[["draw", "Draw"], ["type", "Type"], ["photo", "From a photo"]].map(([k, l]) => `<button type="button" data-sm="${k}" aria-pressed="${st.mode === k}">${l}</button>`).join("")}</div>
        <div data-pane="draw"><canvas class="sig-pad" width="1400" height="460" style="height:240px"></canvas><div class="row" style="justify-content:space-between;margin-top:8px"><span class="hint" style="margin:0">Sign with mouse, trackpad or finger.</span><button class="btn btn-sm btn-ghost" type="button" data-clear>Clear</button></div></div>
        <div data-pane="type"><input class="input" data-name placeholder="Type your full name" maxlength="40" style="font-size:1.4rem;min-height:60px"><div class="row" style="margin-top:12px;gap:8px">${["Dancing Script", "Great Vibes", "Satisfy", "Caveat"].map((f, i) => `<button type="button" class="chip" data-font="${f}" aria-pressed="${i === 0}" style="font-family:'${f}',cursive;font-size:1.2rem">Signature</button>`).join("")}</div></div>
        <div data-pane="photo"><p class="muted" style="margin-top:0">Sign on white paper, take a clear photo, then add it here. MiThinkBot removes the paper and keeps only the ink.</p><button class="btn btn-soft" type="button" data-up>${icon("upload")} Choose signature photo</button><div class="checker" data-prev style="margin-top:14px;border-radius:14px;min-height:120px;display:grid;place-items:center"></div></div>`;
      if (!document.querySelector("link[data-sigfonts]")) document.head.appendChild(h("link", { rel: "stylesheet", "data-sigfonts": "1", href: "https://fonts.googleapis.com/css2?family=Caveat:wght@600&family=Dancing+Script:wght@600&family=Great+Vibes&family=Satisfy&display=swap" }));
      const show = () => $$("[data-pane]", main).forEach((p) => (p.hidden = p.dataset.pane !== st.mode));
      $$("[data-sm]", main).forEach((b) => (b.onclick = () => { st.mode = b.dataset.sm; $$("[data-sm]", main).forEach((x) => x.setAttribute("aria-pressed", x === b)); show(); }));
      show();
      const pad = $(".sig-pad", main), px = pad.getContext("2d");
      px.lineCap = px.lineJoin = "round";
      if (st.drawn) px.drawImage(st.drawn, 0, 0);
      let drawing = false, last;
      const pos = (e) => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * (pad.width / r.width), (e.clientY - r.top) * (pad.height / r.height)]; };
      pad.addEventListener("pointerdown", (e) => { drawing = true; last = pos(e); pad.setPointerCapture(e.pointerId); });
      pad.addEventListener("pointermove", (e) => {
        if (!drawing) return;
        const p = pos(e), o = ws.form ? ui.read(ws.form) : { ink: "#1F1A3D", width: 7 };
        px.strokeStyle = o.ink; px.lineWidth = +o.width || 7;
        px.beginPath(); px.moveTo(...last); px.lineTo(...p); px.stroke(); last = p; st.has = true;
      });
      pad.addEventListener("pointerup", () => { drawing = false; st.drawn = pad; });
      $("[data-clear]", main).onclick = () => { px.clearRect(0, 0, pad.width, pad.height); st.has = false; };
      const nameIn = $("[data-name]", main); nameIn.value = st.name || ""; nameIn.oninput = () => (st.name = nameIn.value);
      st.font = st.font || "Dancing Script";
      $$("[data-font]", main).forEach((b) => { b.setAttribute("aria-pressed", b.dataset.font === st.font); b.onclick = () => { st.font = b.dataset.font; $$("[data-font]", main).forEach((x) => x.setAttribute("aria-pressed", x === b)); }; });
      $("[data-up]", main).onclick = () => ws.input.click();
      if (ws.files[0]) { st.mode = "photo"; show(); $$("[data-sm]", main).forEach((x) => x.setAttribute("aria-pressed", x.dataset.sm === "photo")); lib.loadImage(ws.files[0].file).then((img) => { const pv = $("[data-prev]", main); img.style.maxWidth = "100%"; img.style.maxHeight = "200px"; pv.replaceChildren(img); }); }
    },
    options: () =>
      `<div class="field"><label>Ink colour</label><div class="swatches">${["#1F1A3D", "#0B3D91", "#000000", "#541388"].map((c, i) => `<label class="swatch" style="background:${c}"><input type="radio" name="ink" value="${c}" ${i === 0 ? "checked" : ""} style="opacity:0;position:absolute"></label>`).join("")}</div></div>` +
      ui.range("width", "Pen thickness", 3, 14, 1, 7, "px") +
      ui.check("jpg", "Also give me a white-background JPG (for forms)", true),
    validate(f, o, ws) {
      const st = ws.sig;
      if (st.mode === "draw" && !st.has) return "Draw your signature first.";
      if (st.mode === "type" && !(st.name || "").trim()) return "Type your name first.";
      if (st.mode === "photo" && !ws.files[0]) return "Choose a photo of your signature.";
    },
    async process(files, o, ctx) {
      const st = ctx.ws.sig;
      let c;
      if (st.mode === "draw") c = trim(st.drawn);
      else if (st.mode === "type") {
        await document.fonts.load(`120px '${st.font}'`).catch(() => {});
        c = document.createElement("canvas"); const x = c.getContext("2d");
        x.font = `140px '${st.font}', cursive`; c.width = Math.ceil(x.measureText(st.name).width) + 80; c.height = 240;
        x.font = `140px '${st.font}', cursive`; x.fillStyle = o.ink; x.textBaseline = "middle"; x.fillText(st.name.trim(), 40, 125);
        c = trim(c);
      } else {
        let src = await decode(files[0]);
        const s = Math.min(1, 1800 / Math.max(src.width, src.height));
        if (s < 1) src = scale(src, src.width * s, src.height * s);
        c = trim(photoToInk(src, o.ink));
      }
      if (!c) throw new Error("No signature found — try again with darker ink.");
      const outs = [{ name: "signature-transparent.png", blob: await lib.toBlob(c, "image/png") }];
      if (o.jpg) outs.push({ name: "signature-white.jpg", blob: await lib.toBlob(whiteBg(c), "image/jpeg", 0.95) });
      return { outputs: outs, title: "Signature ready! ✍️", summary: "Transparent PNG for documents · use Exam Photo & Signature to hit exact form sizes" };
    }
  });

  /* ======================================================== resume builder */
  const RKEY = "resume-draft";
  const blankJob = () => ({ role: "", org: "", place: "", dates: "", points: "" });
  const blankEdu = () => ({ degree: "", school: "", year: "", score: "" });
  const blankProj = () => ({ name: "", link: "", desc: "" });
  YP.registerTool("resume-builder", {
    actionLabel: "Download résumé PDF", noFiles: true, optionsTitle: "Design",
    preload: () => YP.loadScript(V + "jspdf.umd.min.js"),
    mainView(ws, main) {
      const R = (ws.cv = ws.cv || YP.store.get(RKEY, null) || {
        name: "", title: "", email: "", phone: "", place: "", link: "", summary: "", skills: "", langs: "", certs: "",
        jobs: [blankJob()], edu: [blankEdu()], proj: [blankProj()]
      });
      const inp = (k, l, ph = "", wide) => `<div class="field"${wide ? ' style="grid-column:1/-1"' : ""}><label>${l}</label><input class="input" data-k="${k}" value="${esc(R[k] || "")}" placeholder="${esc(ph)}"></div>`;
      const area = (k, l, ph = "") => `<div class="field" style="grid-column:1/-1"><label>${l}</label><textarea class="input" data-k="${k}" placeholder="${esc(ph)}" style="min-height:80px">${esc(R[k] || "")}</textarea></div>`;
      const list = (key, title, fields, addLabel) => `<div class="card rb-sec"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${title}</h3><button class="btn btn-sm btn-soft" type="button" data-add="${key}">${icon("plus")} ${addLabel}</button></div>
        ${R[key].map((it, i) => `<div class="rb-item" data-list="${key}" data-i="${i}"><div class="rb-grid">${fields.map(([f, l, ph, t]) => t === "area" ? `<div class="field" style="grid-column:1/-1"><label>${l}</label><textarea class="input" data-f="${f}" placeholder="${esc(ph)}" style="min-height:76px">${esc(it[f] || "")}</textarea></div>` : `<div class="field"><label>${l}</label><input class="input" data-f="${f}" value="${esc(it[f] || "")}" placeholder="${esc(ph)}"></div>`).join("")}</div>${R[key].length > 1 ? `<button class="btn btn-sm btn-ghost" type="button" data-rm="${key}" data-i="${i}">${icon("trash")} Remove</button>` : ""}</div>`).join("")}</div>`;
      const draw = () => {
        main.innerHTML = `<div class="rb">
          <div class="card rb-sec"><h3>About you</h3><div class="rb-grid">${inp("name", "Full name", "Asha Sharma")}${inp("title", "Headline", "B.Tech CSE · Frontend Developer")}${inp("email", "Email", "asha@email.com")}${inp("phone", "Phone", "+91 98765 43210")}${inp("place", "City", "Sonipat, Haryana")}${inp("link", "LinkedIn / portfolio", "linkedin.com/in/asha")}${area("summary", "Professional summary", "2–3 lines about what you do best and what you're looking for.")}</div></div>
          ${list("jobs", "Experience / internships", [["role", "Role", "Frontend Intern"], ["org", "Company", "Acme Pvt Ltd"], ["place", "Location", "Remote"], ["dates", "Dates", "Jun 2025 – Aug 2025"], ["points", "What you did (one per line)", "Built 5 landing pages in React\nCut page load time by 40%", "area"]], "Add job")}
          ${list("edu", "Education", [["degree", "Degree / class", "B.Tech, Computer Science"], ["school", "College / school", "DCRUST, Murthal"], ["year", "Year", "2022 – 2026"], ["score", "Score", "8.4 CGPA"]], "Add education")}
          ${list("proj", "Projects", [["name", "Project", "Attendance app"], ["link", "Link", "github.com/asha/attend"], ["desc", "What it does", "Face-recognition attendance for 300 students", "area"]], "Add project")}
          <div class="card rb-sec"><h3>Skills & more</h3><div class="rb-grid">${area("skills", "Skills (comma separated)", "React, JavaScript, Python, SQL, Figma")}${inp("langs", "Languages", "English, Hindi")}${inp("certs", "Certifications (comma separated)", "Google Data Analytics, AWS Cloud Practitioner")}</div></div>
          <p class="hint">Your draft is saved on this device only. Use English letters for best results in the PDF.</p></div>`;
      };
      draw();
      const save = () => YP.store.set(RKEY, R);
      main.oninput = (e) => {
        const k = e.target.dataset.k, f = e.target.dataset.f;
        if (k) R[k] = e.target.value;
        if (f) { const it = e.target.closest("[data-list]"); R[it.dataset.list][+it.dataset.i][f] = e.target.value; }
        save();
      };
      main.onclick = (e) => {
        const a = e.target.closest("[data-add]"), r = e.target.closest("[data-rm]");
        if (a) { R[a.dataset.add].push({ jobs: blankJob, edu: blankEdu, proj: blankProj }[a.dataset.add]()); save(); draw(); }
        if (r) { R[r.dataset.rm].splice(+r.dataset.i, 1); save(); draw(); }
      };
    },
    options: () =>
      ui.seg("tpl", "Template", [["modern", "Modern"], ["classic", "Classic"]], "modern") +
      ui.color("accent", "Accent colour", "#541388") +
      ui.seg("paper", "Paper", [["a4", "A4"], ["letter", "Letter"]], "a4") +
      `<button class="btn btn-sm btn-ghost" type="button" data-reset style="margin-top:4px">Start a new résumé</button>`,
    bind(ws, form) {
      $("[data-reset]", form).onclick = () => { if (!confirm("Clear the saved résumé draft?")) return; YP.store.del(RKEY); ws.cv = null; ws.renderFiles(); };
    },
    validate: (f, o, ws) => (!(ws.cv.name || "").trim() ? "Add your name first." : null),
    async process(files, o, ctx) {
      await YP.loadScript(V + "jspdf.umd.min.js");
      const R = ctx.ws.cv, { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: "pt", format: o.paper, compress: true });
      const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
      const A = [1, 3, 5].map((i) => parseInt(o.accent.slice(i, i + 2), 16));
      const T = (s) => String(s || "").replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ–—‘’“”•€]/g, "");
      const modern = o.tpl === "modern";
      const M = 40, side = modern ? 170 : 0, gap = modern ? 22 : 0;
      const mainX = M + side + gap, mainW = W - mainX - M;
      let y = 0;
      // header
      if (modern) {
        pdf.setFillColor(...A); pdf.rect(0, 0, W, 96, "F");
        pdf.setTextColor(255); pdf.setFont("helvetica", "bold"); pdf.setFontSize(24); pdf.text(T(R.name), M, 44);
        pdf.setFont("helvetica", "normal"); pdf.setFontSize(11.5); pdf.text(T(R.title), M, 64);
        pdf.setFontSize(9); pdf.text(T([R.email, R.phone, R.place, R.link].filter(Boolean).join("   |   ")), M, 82);
        y = 122;
      } else {
        pdf.setTextColor(30); pdf.setFont("helvetica", "bold"); pdf.setFontSize(23); pdf.text(T(R.name), W / 2, 50, { align: "center" });
        pdf.setFont("helvetica", "normal"); pdf.setFontSize(11.5); pdf.setTextColor(...A); pdf.text(T(R.title), W / 2, 68, { align: "center" });
        pdf.setFontSize(9); pdf.setTextColor(90); pdf.text(T([R.email, R.phone, R.place, R.link].filter(Boolean).join("  ·  ")), W / 2, 84, { align: "center" });
        pdf.setDrawColor(...A); pdf.setLineWidth(1.2); pdf.line(M, 96, W - M, 96);
        y = 120;
      }
      let my = y, sy = y; // main column y, side column y
      let sidePage = 1;
      const need = (h, col) => {
        if (col === "side") { if (sy + h > H - 46) { sidePage++; if (sidePage > pdf.internal.getNumberOfPages()) pdf.addPage(); pdf.setPage(sidePage); sy = 50; } return; }
        if (my + h > H - 46) { pdf.addPage(); my = 50; }
      };
      const heading = (txt, x, w, col) => {
        need(30, col);
        let yy = col === "side" ? sy : my;
        pdf.setFont("helvetica", "bold"); pdf.setFontSize(10.5); pdf.setTextColor(...A); pdf.text(txt.toUpperCase(), x, yy);
        pdf.setDrawColor(...A); pdf.setLineWidth(0.7); pdf.line(x, yy + 4, x + w, yy + 4);
        yy += 18; if (col === "side") sy = yy; else my = yy;
      };
      const para = (txt, x, w, col, size = 9.5, color = 60, bold = false, lh = 1.35) => {
        if (!String(txt || "").trim()) return;
        pdf.setFont("helvetica", bold ? "bold" : "normal"); pdf.setFontSize(size); pdf.setTextColor(color);
        pdf.splitTextToSize(T(txt), w).forEach((line) => { need(size * lh, col); const yy = col === "side" ? sy : my; pdf.text(line, x, yy); if (col === "side") sy += size * lh; else my += size * lh; });
      };
      const bullets = (txt, x, w, col) => String(txt || "").split(/\n+/).map((s) => s.replace(/^[-•*\s]+/, "").trim()).filter(Boolean).forEach((b) => {
        pdf.setFont("helvetica", "normal"); pdf.setFontSize(9.5); pdf.setTextColor(60);
        const lines = pdf.splitTextToSize(T(b), w - 12);
        lines.forEach((line, i) => { need(13, col); if (i === 0) { pdf.setFillColor(...A); pdf.circle(x + 3, my - 3, 1.6, "F"); } pdf.text(line, x + 12, my); my += 13; });
      });
      const sideBlock = (title, items) => { if (!items.length) return; const x = modern ? M : mainX, w = modern ? side : mainW, col = modern ? "side" : "main"; heading(title, x, w, col); items.forEach((it) => { para(it, x, w, col, 9.5, 55); if (/\n/.test(it)) { if (col === "side") sy += 5; else my += 5; } }); if (col === "side") sy += 8; else my += 8; };
      // main column
      if (R.summary.trim()) { heading("Profile", mainX, mainW, "main"); para(R.summary, mainX, mainW, "main", 10, 50); my += 8; }
      const jobs = R.jobs.filter((j) => j.role || j.org);
      if (jobs.length) {
        heading("Experience", mainX, mainW, "main");
        jobs.forEach((j) => {
          need(30, "main");
          const ttl = T([j.role, j.org].filter(Boolean).join(" · ")), meta = T([j.dates, j.place].filter(Boolean).join("  |  "));
          pdf.setFont("helvetica", "bold"); pdf.setFontSize(10.5); pdf.setTextColor(30); pdf.text(ttl, mainX, my);
          const tw = pdf.getTextWidth(ttl);
          pdf.setFont("helvetica", "normal"); pdf.setFontSize(9); pdf.setTextColor(120);
          if (tw + pdf.getTextWidth(meta) + 14 > mainW) { my += 13; pdf.text(meta, mainX, my); } // no room: dates on their own line
          else pdf.text(meta, mainX + mainW, my, { align: "right" });
          my += 15; bullets(j.points, mainX, mainW, "main"); my += 6;
        });
      }
      const proj = R.proj.filter((p) => p.name);
      if (proj.length) {
        heading("Projects", mainX, mainW, "main");
        proj.forEach((p) => { need(26, "main"); para(p.name + (p.link ? "  —  " + p.link : ""), mainX, mainW, "main", 10, 30, true); para(p.desc, mainX, mainW, "main", 9.5, 60); my += 6; });
      }
      const edu = R.edu.filter((e) => e.degree || e.school);
      const eduLines = edu.map((e) => [e.degree, e.school, [e.year, e.score].filter(Boolean).join(" · ")].filter(Boolean).join("\n"));
      // side column (modern) or continue main (classic)
      if (modern) { sy = y; pdf.setPage(1); }
      sideBlock("Education", eduLines);
      sideBlock("Skills", R.skills.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).map((s) => "• " + s));
      sideBlock("Certifications", R.certs.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).map((s) => "• " + s));
      sideBlock("Languages", R.langs.trim() ? [R.langs] : []);
      if (modern) { pdf.setPage(1); pdf.setDrawColor(230); pdf.setLineWidth(0.6); pdf.line(M + side + gap / 2, 112, M + side + gap / 2, H - 40); }
      pdf.setProperties({ title: `${R.name} — Resume`, creator: "MiThinkBot" });
      const file = (R.name.trim().replace(/[^\w ]+/g, "").replace(/\s+/g, "-") || "resume") + "-Resume.pdf";
      return { outputs: [{ name: file, blob: pdf.output("blob") }], title: "Your résumé is ready! 🎉", summary: `${pdf.internal.getNumberOfPages()} page${pdf.internal.getNumberOfPages() > 1 ? "s" : ""} · ${modern ? "Modern" : "Classic"} template · tip: Compress PDF if a portal wants it smaller` };
    }
  });

  YP.smart = { fitKB, enhance, photoToInk };
})();
