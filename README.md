# MiThinkBot

Live website: <https://mithinkbot.com>

Your smart bot for PDF, Word, Excel, PowerPoint, image and office-work tools —
135 free tools that run entirely in the browser. Light/neon design built on the `lo.pdf` palette (violet `#541388`,
magenta `#D90368`, cream `#F1E9DA`, navy `#2E294E`, periwinkle `#9DACFF`).

## Run locally

```powershell
py server.py          # http://localhost:4431  (admin key printed in the console)
```

`server.py` serves the site **and** a local copy of the account service for testing
(its data stays in `data/`, which is never published). The live site talks to its own
online account service (`ONLINE_URL` in `assets/js/config.js`).

## Edit content / rebuild

Pages are generated from `src/` — edit there, then:

```powershell
py build.py
```

| File | What it controls |
| --- | --- |
| `src/tools.json` | Every tool: name, SEO title/description, FAQs, steps, related tools |
| `src/site.json` | Site name and canonical URL (change `url` when you get a domain) |
| `src/pages/*.html` | Home, About, Contact, Privacy, Terms, Account, Admin, 404 |
| `src/partials/*` | Shared `<head>`, header (mega menu), footer |
| `assets/js/config.js` | Backend URL, file limits, ads, analytics — **no rebuild needed** |
| `assets/css/app.css` | Design system (light + dark) |

## SEO

* `src/seo/*.txt` holds the search title, description, explanation and extra questions of every tool, the 8 category pages and the 16 exact-need pages (for example `/compress-pdf-to-200kb/`, which opens the real tool with the size already set).
* `src/guides/*.md` are the guides. Copy the top block of an existing one and write in simple Markdown.
* Exam sizes live in `EXAMS` in `assets/js/tools/smart.js`. Read the official notice before changing one, and update `CHECKED` in `build.py` and the date in the guide.
* `py dev/seo-audit.py` checks titles, descriptions, links, structured data and duplicates. Run it after every build.
* `py dev/make-og.py` redraws the share images. `py dev/indexnow.py` tells Bing and others which pages changed (run after publishing).
* The document counter on the site is a real number: successful runs counted by the account service (`?action=stats`).

## Tools and engines

| Group | Tools | Engine (all in-browser) |
| --- | --- | --- |
| `pdf-basic.js` | JPG/PNG→PDF, PDF→JPG/PNG, Merge, Split, Compress, Rotate, Watermark, Page numbers | pdf-lib, PDF.js |
| `pdf-secure.js` | Protect (AES-256), Unlock | qpdf (WebAssembly) |
| `pdf-edit.js` | Edit PDF (text, draw, highlight, shapes, white-out, images, signature) | PDF.js + Fabric.js + pdf-lib |
| `office.js` | Word→PDF, PDF→Word, Excel→PDF, PDF→Excel | docx-preview + html2canvas + jsPDF, SheetJS, jsPDF-AutoTable |
| `image.js` | Compressor, Resizer, Cropper, JPG→PNG, PNG→JPG | Canvas, Cropper.js |
| `ai.js` | Background remover, Passport photo maker, OCR | @imgly/background-removal, Tesseract.js |
| `lib/kit.js` | Shared engine for the newer tools (HTML → PDF, Word page drawing, Office packages, diff, rupee words) | html2canvas, docx-preview, JSZip, ExcelJS |
| `pdf-pages.js` | Crop, page size, margins, N-up, booklet, header/footer, background, Bates, blank pages, contents, flatten, repair, grayscale | pdf-lib, PDF.js, qpdf |
| `pdf-convert.js` | Compare, redact, searchable PDF, extract images, long image, PDF → PPTX/HTML/SVG/TIFF, HTML/Markdown/TIFF → PDF | PDF.js, Tesseract.js, PptxGenJS, UTIF, marked |
| `word.js` | Word → JPG/PNG/text/HTML/Markdown, text/HTML → Word, merge, split, compare, compress, page counter | docx-preview, mammoth, Turndown, JSZip |
| `excel.js` | CSV/JSON/HTML/picture conversions, merge, split, duplicates, compare, cleaner, formulas, sheets, columns | ExcelJS, SheetJS |
| `powerpoint.js` | Compress, merge, split, text, images, slide reorder | JSZip (works on the .pptx package) |
| `makers.js` | 16 office documents (quotation, PO, challan, receipts, payslip, letterhead, certificates, ID cards …) | kit.js |
| `text-tools.js` | Amount in words, word counter, text clean-up, metadata remover, self-attested copies, barcodes, QR scanner | JsBarcode, jsQR |
| `files.js` | ZIP tools, renamer, checksums, duplicates, sizes, batch converter, file types | zip.js, kit.js |

Not offered on purpose: PDF → PDF/A, PowerPoint → PDF/JPG/PNG. They can't be made
reliable without a server, so they stay out until they can.

Libraries are vendored in `assets/vendor/` (no CDN needed), except the
background-removal model and OCR language data, which download once on first use.

## Folder notes

* `data/` — private user data written by `server.py`; git-ignored, never publish.
* `dev/` — dev helpers (`make-images.ps1` regenerates icons + social image;
  `test-helpers.js` is used for in-browser testing and is not loaded by the site).

## Testing

`py -X utf8 dev/test-google.py` checks “Continue with Google” from the button to the dashboard with a pretend Google (nothing is sent to the real one).

`py dev/run-tests.py 3` (with `py server.py` running) runs every check in several Edge windows in about 80 seconds.

`dev/backtest-new.js` holds the checks for the newer tools. They use real Word, Excel and
PowerPoint files from `dev/samples/` (made by `dev/make-samples.ps1`).

Open <http://localhost:4431/dev/backtest.html> and press **Run all** — it opens every page and runs every tool with generated files plus edge cases (corrupt files, wrong passwords, bad ranges, cancel, hand-off, Ask-the-bot intents).
