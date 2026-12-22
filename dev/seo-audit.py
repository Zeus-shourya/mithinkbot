"""Checks every address in sitemap.xml against the built files.   py dev/seo-audit.py"""
import collections
import html
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "https://mithinkbot.com/"
sm = open(os.path.join(ROOT, "sitemap.xml"), encoding="utf8").read()
paths = [u[len(BASE):] for u in re.findall(r"<loc>(.*?)</loc>", sm)]
bad, titles, descs, words, inlinks = [], collections.defaultdict(list), collections.defaultdict(list), {}, collections.Counter()
para = collections.defaultdict(list)
for p in paths:
    f = os.path.join(ROOT, p, "index.html")
    if not os.path.exists(f):
        bad.append((p, "missing file")); continue
    h = open(f, encoding="utf8").read()
    one = lambda rx: html.unescape((re.search(rx, h, re.S) or [None, ""])[1])
    t, d, can = one(r"<title>(.*?)</title>"), one(r'<meta name="description" content="(.*?)"'), one(r'<link rel="canonical" href="(.*?)"')
    titles[t].append(p); descs[d].append(p)
    if not 25 <= len(t) <= 62: bad.append((p, f"title {len(t)}: {t}"))
    if not 110 <= len(d) <= 165: bad.append((p, f"description {len(d)}"))
    if can != BASE + p: bad.append((p, "canonical " + can))
    if len(re.findall(r"<h1[ >]", h)) != 1: bad.append((p, "h1"))
    if "noindex" in one(r'<meta name="robots" content="(.*?)"'): bad.append((p, "noindex but in sitemap"))
    img = one(r'<meta property="og:image" content="(.*?)"')
    if not os.path.exists(os.path.join(ROOT, img[len(BASE):])): bad.append((p, "og image " + img))
    for j in re.findall(r'<script type="application/ld\+json">(.*?)</script>', h, re.S):
        g = json.loads(j)
        faq = [x for x in g.get("@graph", []) if x["@type"] == "FAQPage"]
        vis = html.unescape(re.sub(r"<[^>]+>", "", h))
        for q in (faq[0]["mainEntity"] if faq else []):
            if q["name"] not in vis or q["acceptedAnswer"]["text"] not in vis: bad.append((p, "faq not visible: " + q["name"][:50]))
    main = re.search(r"<main.*?</main>", h, re.S).group(0)
    words[p] = len(re.sub(r"<[^>]+>", " ", re.sub(r"<(svg|script|style).*?</\1>", "", main, flags=re.S)).split())
    for x in re.findall(r"<p>([^\n]{60,}?)</p>", re.sub(r'<a class="tool-card.*?</a>', "", main, flags=re.S)): para[x].append(p)  # card captions repeat by design
    for a in set(re.findall(r'href="([^"#?]*)', h)):
        if re.match(r"(https?:|mailto:|tel:)", a) or not a: continue
        q = os.path.normpath(os.path.join(ROOT, p, a))
        tgt = os.path.join(q, "index.html") if a.endswith("/") or a in ("..", ".") else q
        if not os.path.exists(tgt): bad.append((p, "broken link " + a))
        elif a.endswith("/") and os.path.relpath(q, ROOT).replace("\\", "/") != p.rstrip("/"): inlinks[os.path.relpath(q, ROOT).replace("\\", "/").replace(".", "") + "/"] += 1
for k, v in list(titles.items()) + list(descs.items()):
    if len(v) > 1: bad.append((v, "same text: " + k[:70]))
for k, v in para.items():
    if len(v) > 1 and not re.fullmatch(r"<a [^>]*>[^<]*</a>", k): bad.append((v[:4], f"paragraph on {len(v)} pages: " + re.sub("<[^>]+>", "", k)[:70]))
few = [p for p in paths if p and inlinks[p] < 2]
print(len(paths), "pages; words: min", min(words.values()), min(words, key=words.get), "median", sorted(words.values())[len(words) // 2])
print("pages with fewer than 2 internal links:", few or "none")
print(len(bad), "problems")
for b in bad[:60]: print("  ", *b)
sys.exit(1 if bad else 0)
