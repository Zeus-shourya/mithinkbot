/* ==========================================================================
   MiThinkBot — more image tools: Image Converter (incl. HEIC), HEIC to JPG,
   Rotate & Flip, Watermark Image, Remove Photo Metadata (Canvas, in-browser)
   ========================================================================== */
(function () {
  "use strict";
  const YP = window.YP, lib = YP.lib, ui = YP.ui, { h, $, $$, icon, esc } = YP;
  const V = YP.root + "assets/vendor/";
  const MIME = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", avif: "image/avif" };
  const isHeic = (f) => /\.(heic|heif)$/i.test(f.name) || /heic|heif/i.test(f.type);
  const srcFmt = (f) => (/jpe?g/i.test(f.type + f.name) ? "jpg" : /webp/i.test(f.type + f.name) ? "webp" : "png");

  /* decode any supported image (HEIC via heic2any) into a canvas, EXIF orientation applied */
  async function toCanvas(file, bg) {
    let src = file;
    if (isHeic(file)) {
      await YP.loadScript(V + "heic2any.min.js");
      try {
        const out = await window.heic2any({ blob: file, toType: "image/png" });
        src = Array.isArray(out) ? out[0] : out;
      } catch (e) { throw new Error(`Couldn't decode “${file.name}”. It may not be a valid HEIC photo.`); }
    }
    return lib.imageCanvas(src, bg);
  }
  async function encode(c, fmt, q, bg) {
    let cv = c;
    if (fmt === "jpg") { cv = document.createElement("canvas"); cv.width = c.width; cv.height = c.height; const x = cv.getContext("2d"); x.fillStyle = bg || "#fff"; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(c, 0, 0); }
    const blob = await lib.toBlob(cv, MIME[fmt], q);
    if (blob.type !== MIME[fmt]) throw new Error(`Your browser can't save ${fmt.toUpperCase()} files. Choose ${fmt === "avif" ? "WebP" : "PNG"} instead.`);
    return blob;
  }
  const heicNote = ui.note("iPhone HEIC photos are decoded on your device — the first one takes a few seconds.");

  /* ======================================================== converter (+ HEIC → JPG) */
  function converter(defFmt, heicOnly) {
    return {
      actionLabel: heicOnly ? "Convert to JPG" : "Convert images",
      preload: () => (heicOnly ? YP.loadScript(V + "heic2any.min.js") : Promise.resolve()),
      options: () =>
        (heicOnly ? "" : ui.seg("fmt", "Convert to", [["jpg", "JPG"], ["png", "PNG"], ["webp", "WebP"], ["avif", "AVIF"]], defFmt)) +
        ui.range("q", "Quality (JPG / WebP / AVIF)", 40, 100, 1, heicOnly ? 92 : 90, "%") +
        ui.color("bg", "Background for transparent areas (JPG)", "#ffffff") + heicNote,
      async process(files, o, ctx) {
        const fmt = heicOnly ? "jpg" : o.fmt;
        const outs = [];
        for (let i = 0; i < files.length; i++) {
          ctx.check();
          ctx.progress(i / files.length, `${isHeic(files[i]) ? "Decoding HEIC" : "Converting"} ${files[i].name}…`);
          const c = await toCanvas(files[i]);
          outs.push({ name: `${YP.baseName(files[i].name)}.${fmt}`, blob: await encode(c, fmt, o.q / 100, o.bg), before: files[i].size });
          c.width = c.height = 0;
          await ctx.tick();
        }
        return { outputs: outs, zipName: `mithinkbot-${fmt}.zip` };
      }
    };
  }
  YP.registerTool("image-converter", converter("jpg", false));
  YP.registerTool("heic-to-jpg", converter("jpg", true));

  /* ======================================================== rotate & flip */
  YP.registerTool("rotate-image", {
    actionLabel: "Apply",
    options: () =>
      ui.seg("rot", "Rotate", [["0", "None"], ["90", "90° ↻"], ["180", "180°"], ["270", "90° ↺"], ["custom", "Custom"]], "90") +
      `<div data-custom hidden>${ui.range("angle", "Angle", -180, 180, 1, 15, "°")}${ui.color("bg", "Fill behind (JPG)", "#ffffff")}</div>` +
      ui.check("fh", "Flip horizontally (mirror)", false) + ui.check("fv", "Flip vertically", false) +
      ui.seg("fmt", "Output format", [["keep", "Same"], ["jpg", "JPG"], ["png", "PNG"], ["webp", "WebP"]], "keep"),
    bind(ws, form) { const u = () => ($("[data-custom]", form).hidden = ui.read(form).rot !== "custom"); form.addEventListener("change", u); u(); },
    validate: (f, o) => (o.rot === "0" && !o.fh && !o.fv ? "Choose a rotation or a flip." : null),
    async process(files, o, ctx) {
      const outs = [];
      const deg = o.rot === "custom" ? +o.angle : +o.rot;
      const rad = (deg * Math.PI) / 180, cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
      for (let i = 0; i < files.length; i++) {
        ctx.check();
        ctx.progress(i / files.length, `Rotating ${files[i].name}…`);
        const src = await toCanvas(files[i]);
        const W = Math.round(src.width * cos + src.height * sin), H = Math.round(src.width * sin + src.height * cos);
        const c = document.createElement("canvas"); c.width = W; c.height = H;
        const x = c.getContext("2d");
        x.translate(W / 2, H / 2); x.rotate(rad); x.scale(o.fh ? -1 : 1, o.fv ? -1 : 1);
        x.imageSmoothingQuality = "high";
        x.drawImage(src, -src.width / 2, -src.height / 2);
        const fmt = o.fmt === "keep" ? srcFmt(files[i]) : o.fmt;
        outs.push({ name: `${YP.baseName(files[i].name)}-rotated.${fmt}`, blob: await encode(c, fmt, 0.95, o.bg) });
        src.width = src.height = c.width = c.height = 0;
        await ctx.tick();
      }
      return { outputs: outs, zipName: "mithinkbot-rotated.zip" };
    }
  });

  /* ======================================================== watermark image */
  YP.registerTool("watermark-image", {
    actionLabel: "Add watermark",
    options: () =>
      ui.seg("type", "Watermark", [["text", "Text"], ["logo", "Logo"]], "text") +
      `<div data-wt="text">${ui.input("text", "Text", "© My Brand", 'maxlength="80"')}<div class="row">${ui.color("color", "Colour", "#ffffff")}<div class="field" style="flex:1"><label><input type="checkbox" name="shadow" checked> Soft shadow</label></div></div></div>
       <div data-wt="logo" hidden><div class="field"><label>Logo (PNG recommended)</label><input class="input" type="file" name="logo" accept="image/png,image/jpeg,image/webp"></div></div>` +
      ui.range("size", "Size (% of image width)", 5, 90, 1, 28, "%") +
      ui.range("opacity", "Opacity", 10, 100, 1, 55, "%") +
      ui.select("pos", "Position", [["br", "Bottom right"], ["bl", "Bottom left"], ["bc", "Bottom centre"], ["cc", "Centre"], ["tr", "Top right"], ["tl", "Top left"], ["tc", "Top centre"], ["tile", "Tiled (repeat)"]], "br") +
      ui.select("angle", "Angle", [["0", "Horizontal"], ["-30", "Diagonal"], ["-45", "45°"]], "0"),
    bind(ws, form) { const u = () => { const t = ui.read(form).type; $$("[data-wt]", form).forEach((d) => (d.hidden = d.dataset.wt !== t)); }; form.addEventListener("change", u); u(); },
    validate(f, o) {
      if (o.type === "text" && !o.text.trim()) return "Type the watermark text.";
      if (o.type === "logo" && !(o.logo && o.logo[0])) return "Choose a logo image.";
    },
    async process(files, o, ctx) {
      const logo = o.type === "logo" ? await lib.loadImage(o.logo[0]) : null;
      const outs = [];
      for (let i = 0; i < files.length; i++) {
        ctx.check();
        ctx.progress(i / files.length, `Watermarking ${files[i].name}…`);
        const c = await toCanvas(files[i]);
        const x = c.getContext("2d");
        const W = c.width, H = c.height, targetW = (W * o.size) / 100, pad = Math.round(Math.min(W, H) * 0.03);
        let ww, wh, draw;
        if (logo) {
          ww = targetW; wh = ww * (logo.naturalHeight / logo.naturalWidth);
          draw = (px, py) => x.drawImage(logo, px, py, ww, wh);
        } else {
          let fs = 100; x.font = `700 ${fs}px "Inter", "Nirmala UI", "Segoe UI", Arial, sans-serif`;
          fs = Math.max(8, (fs * targetW) / Math.max(1, x.measureText(o.text).width));
          x.font = `700 ${fs}px "Inter", "Nirmala UI", "Segoe UI", Arial, sans-serif`;
          ww = x.measureText(o.text).width; wh = fs * 1.1;
          draw = (px, py) => {
            x.textBaseline = "top"; x.fillStyle = o.color;
            if (o.shadow) { x.shadowColor = "rgba(0,0,0,.45)"; x.shadowBlur = fs * 0.12; x.shadowOffsetY = fs * 0.04; }
            x.fillText(o.text, px, py);
            x.shadowColor = "transparent";
          };
        }
        x.globalAlpha = o.opacity / 100;
        const ang = (+o.angle * Math.PI) / 180;
        const at = (cx, cy) => { x.save(); x.translate(cx, cy); x.rotate(ang); draw(-ww / 2, -wh / 2); x.restore(); };
        if (o.pos === "tile") {
          const sx = ww * 1.6, sy = Math.max(wh * 3, ww * 0.6);
          for (let yy = sy / 2, r = 0; yy < H + sy; yy += sy, r++) for (let xx = r % 2 ? sx / 2 : 0; xx < W + sx; xx += sx) at(xx, yy);
        } else {
          const bw = Math.abs(ww * Math.cos(ang)) + Math.abs(wh * Math.sin(ang)), bh = Math.abs(ww * Math.sin(ang)) + Math.abs(wh * Math.cos(ang));
          const X = { l: pad + bw / 2, c: W / 2, r: W - pad - bw / 2 }, Y = { t: pad + bh / 2, c: H / 2, b: H - pad - bh / 2 };
          at(X[o.pos[1]], Y[o.pos[0]]);
        }
        x.globalAlpha = 1;
        const fmt = srcFmt(files[i]);
        outs.push({ name: `${YP.baseName(files[i].name)}-watermarked.${fmt}`, blob: await encode(c, fmt, 0.93) });
        c.width = c.height = 0;
        await ctx.tick();
      }
      if (logo) URL.revokeObjectURL(logo.src);
      return { outputs: outs, zipName: "mithinkbot-watermarked.zip" };
    }
  });

  /* ======================================================== remove photo metadata */
  // minimal EXIF reader: the tags people care about (camera, date, GPS, software, author)
  function readExif(buf) {
    const v = new DataView(buf), out = {};
    if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return out;
    let off = 2;
    while (off + 4 < v.byteLength) {
      const marker = v.getUint16(off), len = v.getUint16(off + 2);
      if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) {
        const t = off + 10, le = v.getUint16(t) === 0x4949;
        const str = (o, n) => { let s = ""; for (let i = 0; i < n - 1 && o + i < v.byteLength; i++) { const c = v.getUint8(o + i); if (!c) break; s += String.fromCharCode(c); } return s.trim(); };
        const ifd = (start, tags) => {
          if (start + 2 > v.byteLength) return;
          const n = v.getUint16(start, le);
          for (let i = 0; i < n; i++) {
            const e = start + 2 + i * 12; if (e + 12 > v.byteLength) break;
            const tag = v.getUint16(e, le), type = v.getUint16(e + 2, le), cnt = v.getUint32(e + 4, le);
            const valOff = cnt > 4 && type === 2 ? t + v.getUint32(e + 8, le) : e + 8;
            if (tags[tag]) tags[tag](type === 2 ? str(valOff, cnt) : v.getUint32(e + 8, le), type === 3 ? v.getUint16(e + 8, le) : null);
          }
        };
        ifd(t + v.getUint32(t + 4, le), {
          0x010f: (s) => (out.Make = s), 0x0110: (s) => (out.Model = s), 0x0131: (s) => (out.Software = s), 0x013b: (s) => (out.Artist = s),
          0x0132: (s) => (out.Date = s), 0x8298: (s) => (out.Copyright = s), 0x0112: (_, s) => (out.Orientation = s),
          0x8825: (p) => { out.GPS = "Location saved"; }, 0x8769: (p) => ifd(t + p, { 0x9003: (s) => (out.Date = s) })
        });
        return out;
      }
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
      off += 2 + len;
    }
    return out;
  }
  /* lossless JPEG clean: drop APP1 (EXIF/XMP), APP13 (IPTC), COM; keep ICC colour profile (APP2) */
  function stripJpeg(u8) {
    const parts = [u8.subarray(0, 2)];
    let off = 2;
    while (off + 4 <= u8.length) {
      if (u8[off] !== 0xff) return null;
      const m = u8[off + 1];
      if (m === 0xda) { parts.push(u8.subarray(off)); break; }
      const len = (u8[off + 2] << 8) | u8[off + 3];
      if (!(m === 0xe1 || m === 0xed || m === 0xfe || (m >= 0xe3 && m <= 0xef))) parts.push(u8.subarray(off, off + 2 + len));
      off += 2 + len;
    }
    return new Blob(parts, { type: "image/jpeg" });
  }
  /* lossless PNG clean: drop text/time/EXIF chunks */
  function stripPng(u8) {
    const parts = [u8.subarray(0, 8)];
    let off = 8;
    while (off + 12 <= u8.length) {
      const len = ((u8[off] << 24) | (u8[off + 1] << 16) | (u8[off + 2] << 8) | u8[off + 3]) >>> 0;
      const type = String.fromCharCode(u8[off + 4], u8[off + 5], u8[off + 6], u8[off + 7]);
      if (!["tEXt", "iTXt", "zTXt", "eXIf", "tIME"].includes(type)) parts.push(u8.subarray(off, off + 12 + len));
      off += 12 + len;
      if (type === "IEND") break;
    }
    return new Blob(parts, { type: "image/png" });
  }
  YP.registerTool("remove-exif", {
    actionLabel: "Remove metadata",
    async onFiles(ws) {
      for (const f of ws.files) if (!f.exif) f.exif = /jpe?g/i.test(f.file.type + f.name) ? readExif(await f.file.arrayBuffer()) : {};
    },
    mainView(ws, main) {
      main.innerHTML = `<div class="ws-files-head"><h3>Hidden data found</h3><div class="row" style="gap:6px"><button class="btn btn-sm btn-soft" type="button" data-add>${icon("plus")} Add photos</button></div></div>
        <div class="table-wrap"><table class="data"><thead><tr><th>Photo</th><th>Location</th><th>Camera / phone</th><th>Date</th><th>Other</th></tr></thead><tbody>${ws.files.map((f) => {
          const e = f.exif || {};
          return `<tr><td>${esc(f.name)}</td><td>${e.GPS ? '<span class="saving bad">GPS saved</span>' : '<span class="muted">—</span>'}</td><td>${esc([e.Make, e.Model].filter(Boolean).join(" ") || "—")}</td><td>${esc(e.Date || "—")}</td><td>${esc([e.Software, e.Artist, e.Copyright].filter(Boolean).join(" · ") || "—")}</td></tr>`;
        }).join("")}</tbody></table></div>
        <p class="hint" style="margin-top:10px">${ws.files.some((f) => f.exif && f.exif.GPS) ? "⚠ Some photos contain GPS location — anyone with the file could see where it was taken." : "We'll strip any hidden text, camera and location data from all photos."}</p>`;
      $("[data-add]", main).onclick = () => ws.input.click();
    },
    options: () => ui.note("JPG and PNG are cleaned losslessly — pixels aren't touched. Rotated phone photos are straightened first so they still look right."),
    async process(files, o, ctx) {
      const outs = [];
      for (let i = 0; i < files.length; i++) {
        ctx.check();
        const f = files[i];
        ctx.progress(i / files.length, `Cleaning ${f.name}…`);
        const u8 = new Uint8Array(await f.arrayBuffer());
        let blob = null;
        const jpg = u8[0] === 0xff && u8[1] === 0xd8, png = u8[0] === 0x89 && u8[1] === 0x50;
        if (jpg && lib.jpegOrientation(u8.buffer) === 1) blob = stripJpeg(u8);
        else if (png) blob = stripPng(u8);
        if (!blob) { const c = await toCanvas(f); blob = await encode(c, jpg ? "jpg" : srcFmt(f), 0.95); c.width = c.height = 0; }
        outs.push({ name: `${YP.baseName(f.name)}-clean.${jpg ? "jpg" : png ? "png" : srcFmt(f)}`, blob });
      }
      return { outputs: outs, zipName: "mithinkbot-clean-photos.zip", title: "Photos cleaned!", summary: "Location, camera and other hidden data removed." };
    }
  });

  YP.imageMore = { toCanvas, encode, readExif };
})();
