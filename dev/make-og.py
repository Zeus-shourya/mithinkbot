"""Share images (1200 x 630) for the home page and every category -> assets/img/og/*.png
   py dev/make-og.py      (needs: pip install playwright; uses the installed Microsoft Edge)"""
import json
import os
import re
import sys

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import build  # noqa: E402

COL = {"home": "#8A3FFC", "pdf": "#FF2E97", "word": "#2F6FDE", "excel": "#12915A", "ppt": "#E0592A", "image": "#5B7CFA", "business": "#F0533F", "text": "#A41391", "files": "#6C63A8"}
PICK = {
    "home": ["Compress PDF", "PDF to Word", "Resize Photo to KB", "GST Invoice", "Merge Excel", "+130 more"],
    "pdf": ["Merge", "Compress", "Edit", "Sign", "Redact", "OCR", "Split"], "word": ["Word to PDF", "Merge", "Compare", "Compress", "Split", "Word to JPG"],
    "excel": ["Merge files", "Split", "Remove duplicates", "Compare", "CSV", "Clean data"], "ppt": ["Merge", "Split", "Compress", "Reorder slides", "Extract images"],
    "image": ["Resize to KB", "Exam photos", "Passport size", "Remove background", "HEIC to JPG"], "business": ["GST invoice", "Quotation", "Salary slip", "Rent receipt", "Certificates", "ID cards"],
    "text": ["Word counter", "Amount in words", "Case converter", "Remove duplicates"], "files": ["ZIP", "Unzip", "Password ZIP", "Rename", "Find duplicates"]}
TITLE = {"home": ("Free PDF, Office and photo tools.", "It thinks. You're done.")}
for c, n in build.CATS[:8]:
    TITLE[c] = (re.sub(r" (online|maker|document tools)$", r"", build.CAT_SEO[c]["N"]) if c not in ("word", "business") else {"word": "Free Word tools", "business": "Free bills, slips and letters"}[c], "Online, private, no sign-up.")

out = os.path.join(ROOT, "assets", "img", "og")
os.makedirs(out, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge")
    pg = b.new_page(viewport={"width": 1200, "height": 630})
    for c, (a, z) in TITLE.items():
        k = COL[c]
        chips = "".join(f"<span>{build.esc(x)}</span>" for x in PICK[c])
        pg.set_content(f"""<html><head><link href="https://fonts.googleapis.com/css2?family=Inter:wght@500;600&family=Sora:wght@700;800&display=block" rel="stylesheet"><style>
        *{{box-sizing:border-box}}body{{margin:0;width:1200px;height:630px;padding:64px 76px;font-family:Inter,Segoe UI,sans-serif;color:#1f1a3d;display:flex;flex-direction:column;
        background:radial-gradient(circle at 92% 8%,{k}44,transparent 42%),radial-gradient(circle at 4% 0,#8A3FFC33,transparent 38%),radial-gradient(circle at 60% 118%,#9DACFF55,transparent 45%),#FCFAF6}}
        .b{{display:flex;align-items:center;gap:20px;font:800 42px Sora,Segoe UI}}.b svg{{width:78px;height:78px}}
        h1{{font:800 60px/1.14 Sora,Segoe UI;letter-spacing:-1.5px;margin:auto 0 0;max-width:1040px}}h1 i{{font-style:normal;display:block;background:linear-gradient(100deg,#8A3FFC,{k});-webkit-background-clip:text;color:transparent}}
        .c{{display:flex;flex-wrap:wrap;gap:12px;margin:34px 0 auto}}.c span{{padding:12px 22px;border-radius:99px;background:#fff;border:2px solid {k}40;font-weight:600;font-size:25px}}
        .f{{display:flex;justify-content:space-between;align-items:center;font-size:26px;color:#4f4a72;font-weight:500}}.f b{{background:#2E294E;color:#fff;border-radius:99px;padding:13px 26px;font-weight:600;font-size:24px}}</style></head>
        <body><div class="b">{build.LOGO}<span>MiThinkBot</span></div><h1>{build.esc(a)}<i>{build.esc(z)}</i></h1><div class="c">{chips}</div><div class="f"><b>Files never leave your device</b><span>mithinkbot.com</span></div></body></html>""", wait_until="networkidle")
        pg.evaluate("document.fonts.ready")
        pg.screenshot(path=os.path.join(out, c + ".png"))
    b.close()
print("share images:", ", ".join(TITLE))
