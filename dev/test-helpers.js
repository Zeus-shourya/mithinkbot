/* Dev-only helpers for exercising tools in the browser. Not loaded by the site. */
window.T = {
  async canvasImg(w, h, label, alpha) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d");
    if (!alpha) {
      const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#9DACFF"); g.addColorStop(1, "#D90368");
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 4000; i++) { x.fillStyle = `hsla(${Math.random() * 360},70%,60%,.25)`; x.fillRect(Math.random() * w, Math.random() * h, 6, 6); }
    }
    x.fillStyle = "#F1E9DA"; x.beginPath(); x.arc(w / 2, h / 2.3, Math.min(w, h) / 5, 0, 7); x.fill();
    x.fillStyle = "#2E294E"; x.fillRect(w / 2 - w / 6, h / 1.6, w / 3, h / 3);
    x.fillStyle = "#fff"; x.font = `bold ${Math.round(h / 12)}px Arial`; x.fillText(label || "MiThinkBot", 30, h / 10);
    return c;
  },
  async jpg(w = 1600, h = 1000, name = "photo.jpg") { const c = await T.canvasImg(w, h, name); return new File([await YP.lib.toBlob(c, "image/jpeg", 0.92)], name, { type: "image/jpeg" }); },
  async png(w = 900, h = 700, name = "graphic.png", alpha = true) { const c = await T.canvasImg(w, h, name, alpha); return new File([await YP.lib.toBlob(c, "image/png")], name, { type: "image/png" }); },
  async textPng(text, name = "scan.png") {
    const c = document.createElement("canvas"); c.width = 1400; c.height = 500;
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.fillStyle = "#111"; x.font = "44px Georgia";
    text.split("\n").forEach((l, i) => x.fillText(l, 50, 90 + i * 70));
    return new File([await YP.lib.toBlob(c, "image/png")], name, { type: "image/png" });
  },
  async pdf(pages = 3, name = "report.pdf", opts = {}) {
    const PDFLib = await YP.lib.pdfLib();
    const d = await PDFLib.PDFDocument.create();
    const f = await d.embedFont(PDFLib.StandardFonts.Helvetica), fb = await d.embedFont(PDFLib.StandardFonts.HelveticaBold);
    let img = null;
    if (opts.image) {
      const c = await T.canvasImg(2600, 1700, "big image");
      img = await d.embedJpg(new Uint8Array(await (await YP.lib.toBlob(c, "image/jpeg", 0.97)).arrayBuffer()));
    }
    for (let i = 1; i <= pages; i++) {
      const p = d.addPage([595, 842]);
      p.drawText(`Quarterly Report - Page ${i}`, { x: 50, y: 780, size: 24, font: fb });
      p.drawText("This paragraph explains the results for the quarter in plain words.", { x: 50, y: 740, size: 11, font: f });
      p.drawText("Revenue grew steadily while costs stayed flat across all regions.", { x: 50, y: 724, size: 11, font: f });
      const rows = [["Region", "Q1", "Q2", "Q3"], ["North", "1,250.50", "1,300", "1,410"], ["South", "980", "1,020.75", "(300)"], ["West", "2,045", "2,100", "2,250"]];
      rows.forEach((r, ri) => r.forEach((cell, ci) => p.drawText(cell, { x: 50 + ci * 110, y: 680 - ri * 20, size: 11, font: ri ? f : fb })));
      if (img) p.drawImage(img, { x: 50, y: 250, width: 495, height: 330 });
    }
    return new File([await d.save()], name, { type: "application/pdf" });
  },
  async docx() {
    const JSZip = await YP.lib.jszip(); const z = new JSZip();
    z.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
    z.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
    const para = (t, b, sz = 22) => `<w:p><w:r><w:rPr>${b ? "<w:b/>" : ""}<w:sz w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
    let body = para("Internship Application", true, 40) + para("Dear Hiring Manager,") + Array.from({ length: 70 }, (_, i) => para(`Paragraph ${i + 1}: I am excited to apply for this role and bring strong skills in documents, design and data.`)).join("");
    body += `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>${[["Skill", "Level"], ["PDF", "Expert"], ["Excel", "Advanced"]].map((r) => `<w:tr>${r.map((c) => `<w:tc><w:p><w:r><w:t>${c}</w:t></w:r></w:p></w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
    z.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`);
    return new File([await z.generateAsync({ type: "blob" })], "application.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  },
  async xlsx() {
    await YP.loadScript(YP.root + "assets/vendor/xlsx-0.20.3.full.min.js");
    const X = window.XLSX, wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["Name", "Course", "Marks", "Grade"], ...Array.from({ length: 60 }, (_, i) => [`Student ${i + 1}`, "B.Tech", 50 + (i % 50), i % 3 ? "A" : "B"])]), "Results");
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["Item", "Cost"], ["Rent", 12000], ["Food", 6000]]), "Budget");
    return new File([X.write(wb, { type: "array", bookType: "xlsx" })], "marks.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  },
  async waitFiles(ms = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (YP.ws.state === "files" && (YP.ws.form || YP.ws.def.mount)) return true; await YP.sleep(100); }
    throw new Error("timeout waiting for files view; state=" + YP.ws.state);
  },
  async run(files, overrides = {}, pre) {
    YP.ws.add(files);
    await T.waitFiles();
    if (pre) await pre(YP.ws);
    const o = Object.assign(YP.ws.readOpts(), overrides);
    const errs = [];
    const orig = YP.toast; YP.toast = (m, t) => { if (t === "err") errs.push(m); orig(m, t); };
    await YP.ws.run(o);
    YP.toast = orig;
    return { state: YP.ws.state, errors: errs, outputs: (YP.ws.state === "done" ? YP.ws.outputs : []).map((x) => [x.name, x.blob.size, x.blob.type]) };
  },
  async pdfInfo(blob, password) {
    const doc = await YP.lib.openPdfjs(blob, password);
    const p1 = await doc.getPage(1);
    const tc = await p1.getTextContent();
    return { pages: doc.numPages, rot: p1.rotate, text: tc.items.map((i) => i.str).join(" ").slice(0, 300) };
  }
};
"helpers ready";
