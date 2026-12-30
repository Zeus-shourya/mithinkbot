"""
MiThinkBot static site builder.

    py build.py

Reads src/ (site.json, tools.json, icons.json, partials, templates, pages) and
writes the finished static site into this folder:

    index.html, <tool-slug>/index.html (one SEO page per tool),
    about/, contact/, privacy/, terms/, account/, admin/, 404.html,
    <category>/ and <exact-need>/ landing pages (src/seo/*.txt),
    assets/js/registry.js, sitemap.xml, robots.txt, llms.txt

No dependencies beyond the Python standard library.
"""
import base64
import datetime
import hashlib
import html
import json
import os
import re
import time
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "src")


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


SITE = json.loads(read(os.path.join(SRC, "site.json")))
TOOLS = json.loads(read(os.path.join(SRC, "tools.json")))
ICONS = json.loads(read(os.path.join(SRC, "icons.json")))
BY_SLUG = {t["slug"]: t for t in TOOLS}
VER = str(int(time.time()))
YEAR = str(datetime.date.today().year)
TODAY = datetime.date.today().isoformat()
SITE_URL = SITE["url"].rstrip("/")
BASE_PATH = urlparse(SITE_URL).path.rstrip("/") + "/"

CATS = [(c["id"], c["name"]) for c in SITE["categories"]]
CAT_NAME = dict(CATS)


def cat_label(c):
    return {"files": "File tools"}.get(c, CAT_NAME[c] + " tools")


def read_seo(name):
    """src/seo/*.txt -> {slug: {T, D, H, N, L, ..., P: [..], S: [..], QA: [(q, a)]}}"""
    out, cur = {}, None
    for n, line in enumerate(read(os.path.join(SRC, "seo", name)).splitlines(), 1):
        line = line.strip()
        if not line or (line.startswith("#") and not line.startswith("## ")):
            continue
        if line.startswith("## "):
            slug = line[3:].strip()
            assert slug not in out, f"{name}:{n} {slug} twice"
            cur = out[slug] = {"P": [], "S": [], "QA": []}
            continue
        key, _, val = line.partition(": ")
        assert val and key in ("T", "D", "H", "P", "Q", "A", "N", "L", "S", "PATH", "BASE", "SET", "SHORT", "FAMILY", "CHECK"), f"{name}:{n} bad line"
        if key in ("P", "S"):
            cur[key].append(val)
        elif key == "Q":
            cur["_q"] = val
        elif key == "A":
            cur["QA"].append((cur.pop("_q"), val))
        else:
            cur[key] = val
    return out


SEO = {}
for _f in ("1-pdf.txt", "2-office.txt", "3-other.txt"):
    SEO.update(read_seo(_f))
CAT_SEO = read_seo("categories.txt")
VARIANTS = read_seo("variants.txt")
assert set(SEO) == set(BY_SLUG), set(SEO) ^ set(BY_SLUG)
assert all(v["BASE"] in BY_SLUG and k not in BY_SLUG for k, v in VARIANTS.items())


def full_title(t):
    """Google shows the site name on its own line, so the brand is added only when it fits."""
    return t + " | MiThinkBot" if len(t) <= 47 else t


def group_tools():
    """Every tool once, under its main category."""
    out, done = {}, set()
    for c, _ in CATS[:8]:
        ts = [t for t in TOOLS if c in t["cats"] and t["slug"] not in done]
        if c == "pdf":  # Office converters and document makers sit under their own heading
            ts = [t for t in ts if not {"word", "excel", "ppt", "business", "files"} & set(t["cats"])]
        if c == "image":
            ts = [t for t in ts if not {"business"} & set(t["cats"])]
        done |= {t["slug"] for t in ts}
        out[c] = ts
    assert len(done) == len(TOOLS), {t["slug"] for t in TOOLS} - done
    return out


GROUPS = group_tools()
HOME_CAT = {t["slug"]: c for c, ts in GROUPS.items() for t in ts}
CAT_PATH = {c: CAT_SEO[c]["PATH"] for c, _ in CATS[:8]}
ORG = {"@type": "Organization", "@id": SITE_URL + "/#organization", "name": "MiThinkBot", "alternateName": ["mithinkbot", "Mi Think Bot"], "sameAs": ["https://www.instagram.com/mithinkbot/"], "url": SITE_URL + "/", "email": SITE["email"], "description": f"Free website with {len(TOOLS)} tools for PDF, Office files, images and text. Files are processed in the visitor's browser and never uploaded.", "contactPoint": {"@type": "ContactPoint", "email": SITE["email"], "contactType": "customer support"}, "logo": {"@type": "ImageObject", "url": SITE_URL + "/assets/img/icon-512.png", "width": 512, "height": 512}}
WEBSITE = {"@type": "WebSite", "@id": SITE_URL + "/#website", "name": "MiThinkBot", "alternateName": ["mithinkbot", "Mi Think Bot", "MiThink Bot", "mithinkbot.com"], "url": SITE_URL + "/", "inLanguage": "en-IN", "publisher": {"@id": SITE_URL + "/#organization"}}


def faq_ld(qa):
    return {"@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in qa]}


def crumbs_ld(items):
    return {"@type": "BreadcrumbList", "itemListElement": [{"@type": "ListItem", "position": i + 1, "name": n, "item": u} for i, (n, u) in enumerate(items)]}


def app_ld(name, url, desc):
    return {"@type": "WebApplication", "@id": url + "#app", "name": name, "url": url, "description": desc, "applicationCategory": "UtilitiesApplication", "operatingSystem": "Any (runs in the browser)",
            "browserRequirements": "Requires JavaScript and a modern browser", "inLanguage": "en-IN", "isAccessibleForFree": True, "offers": {"@type": "Offer", "price": "0", "priceCurrency": "INR"},
            "isPartOf": {"@id": SITE_URL + "/#website"}, "publisher": ORG}


def faq_html(qa):
    return "".join(f"<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>" for q, a in qa)


# tool names in the running text become links (each tool once per page, never to the page itself)
_NAMES = sorted(((t["name"], t["slug"]) for t in TOOLS), key=lambda x: -len(x[0]))


def linkify(text, root, me, used):
    text = esc(text)
    marks = []
    for name, slug in _NAMES:
        n = esc(name)
        if slug == me or slug in used or n not in text:
            continue
        m = re.search(r"(?<![\w-])" + re.escape(n) + r"(?![\w-])", text)
        if not m:
            continue
        used.add(slug)
        marks.append(f'<a href="{root}{slug}/">{n}</a>')
        text = text[:m.start()] + f"\x00{len(marks) - 1}\x00" + text[m.end():]
    return re.sub("\x00(\\d+)\x00", lambda m: marks[int(m.group(1))], text)


CHECKED = "2026-12-23"  # day the exam sizes were compared with the official documents


def checks(s):
    return [tuple(x.strip() for x in part.split(" | ")) for part in s.get("CHECK", "").split(" ; ") if part]


def about_html(s, root, me):
    used, src = set(), checks(s)
    d = datetime.date.fromisoformat(CHECKED)
    line = f'<p class="checked">{icon("check")} <span>Checked on <time datetime="{CHECKED}">{d.day} {d:%B %Y}</time> against: ' + ", ".join(f'<a href="{esc(u)}" rel="noopener">{esc(n)}</a>' for n, u in src) + ".</span></p>" if src else ""
    if me == "exam-photo-resizer" or s.get("FAMILY") == "exam":
        line += f'<p><a href="{root}exam-photo-signature-size/">See the sizes for all exams in one table</a></p>'
    return f'<h2>{esc(s["H"])}</h2>{line}' + "".join(f"<p>{linkify(p, root, me, used)}</p>" for p in s["P"])


def variant_chips(base, root, me=None):
    fam = [(k, v) for k, v in VARIANTS.items() if v["BASE"] == base and k != me]
    if not fam:
        return ""
    head = "Ready-made sizes" if base in ("compress-pdf", "compress-image-to-kb") else "Ready-made pages"
    return f'<nav class="sizes" aria-label="{head}"><span>{head}:</span>' + "".join(f'<a class="chip" href="{root}{k}/">{esc(v["SHORT"])}</a>' for k, v in fam) + "</nav>"

# shown first on the homepage; everything else is one tap away
POPULAR = ["merge-pdf", "compress-pdf", "pdf-to-word", "word-to-pdf", "jpg-to-pdf", "pdf-to-jpg", "edit-pdf", "split-pdf", "exam-photo-resizer", "image-compressor", "background-remover",
           "passport-photo-maker", "document-scanner", "searchable-pdf", "redact-pdf", "pdf-to-powerpoint", "merge-word", "merge-excel", "csv-to-excel", "invoice-generator", "quotation-maker",
           "qr-code-scanner", "word-counter", "zip-extractor"]

LOGO = (
    '<svg viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="yplg" x1="0" y1="0" x2="1" y2="1">'
    '<stop offset="0" stop-color="#5B16A0"/><stop offset=".55" stop-color="#A41391"/><stop offset="1" stop-color="#FF2E97"/>'
    '</linearGradient></defs><rect width="40" height="40" rx="12" fill="url(#yplg)"/>'
    # MiThinkBot: friendly robot head with an antenna "idea" light and a thought dot
    '<path d="M20 8.2v3.6" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle class="bot-bulb" cx="20" cy="7" r="2.4" fill="#FFE27A"/>'
    '<rect x="6.3" y="18" width="3" height="7" rx="1.5" fill="#fff" opacity=".8"/><rect x="30.7" y="18" width="3" height="7" rx="1.5" fill="#fff" opacity=".8"/>'
    '<rect x="8.5" y="11.6" width="23" height="19.4" rx="7" fill="#fff"/>'
    '<g class="bot-eyes"><circle cx="15.4" cy="20" r="2.7" fill="#2E294E"/><circle cx="24.6" cy="20" r="2.7" fill="#2E294E"/>'
    '<circle cx="16.3" cy="19.1" r=".9" fill="#fff"/><circle cx="25.5" cy="19.1" r=".9" fill="#fff"/></g>'
    '<path d="M16.2 25.4c2.1 1.7 5.5 1.7 7.6 0" fill="none" stroke="#D90368" stroke-width="2" stroke-linecap="round"/>'
    '<circle cx="33.6" cy="9" r="1.7" fill="#fff" opacity=".85"/><circle cx="36.4" cy="5.6" r="1" fill="#fff" opacity=".65"/></svg>'
)

# large animated mascot for the homepage hero (blinks, antenna glows, looks around)
MASCOT = (
    '<svg class="mascot" viewBox="0 0 160 150" aria-hidden="true"><defs>'
    '<linearGradient id="mbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6A22D8"/><stop offset=".6" stop-color="#B0168F"/><stop offset="1" stop-color="#FF2E97"/></linearGradient>'
    '<radialGradient id="mglow"><stop offset="0" stop-color="#FFE27A"/><stop offset="1" stop-color="#FFE27A" stop-opacity="0"/></radialGradient></defs>'
    '<ellipse cx="80" cy="142" rx="44" ry="6" fill="#2E294E" opacity=".12" class="m-shadow"/>'
    '<g class="m-body">'
    '<circle cx="80" cy="20" r="16" fill="url(#mglow)" class="m-glow"/>'
    '<path d="M80 26v14" stroke="#6A22D8" stroke-width="5" stroke-linecap="round"/><circle cx="80" cy="20" r="8" fill="#FFE27A" stroke="#fff" stroke-width="3"/>'
    '<rect x="22" y="64" width="14" height="34" rx="7" fill="url(#mbg)"/><rect x="124" y="64" width="14" height="34" rx="7" fill="url(#mbg)"/>'
    '<rect x="32" y="38" width="96" height="86" rx="32" fill="url(#mbg)"/>'
    '<rect x="44" y="52" width="72" height="54" rx="22" fill="#fff"/>'
    '<g class="m-eyes"><g class="m-eye"><circle cx="64" cy="76" r="9" fill="#2E294E"/><circle cx="67" cy="73" r="3" fill="#fff"/></g>'
    '<g class="m-eye"><circle cx="96" cy="76" r="9" fill="#2E294E"/><circle cx="99" cy="73" r="3" fill="#fff"/></g></g>'
    '<path d="M70 94c6 5 14 5 20 0" fill="none" stroke="#D90368" stroke-width="4.5" stroke-linecap="round"/>'
    '<circle cx="54" cy="92" r="5" fill="#FF9CCB" opacity=".7"/><circle cx="106" cy="92" r="5" fill="#FF9CCB" opacity=".7"/>'
    '</g></svg>'
)


def icon(name, cls="ico"):
    return f'<svg class="{cls}" viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>'


def esc(s):
    return html.escape(s, quote=True)


def tool_card(t, root, heading="h3", hidden=False):
    badge = f'<span class="badge">{esc(t["badge"])}</span>' if t.get("badge") else ""
    fmt = ""
    if t.get("from"):
        fmt = f'<span class="fmt"><span>{t["from"]}</span>→<span>{t["to"]}</span></span>'
    cats = " ".join(t["cats"] + (["popular"] if t["slug"] in POPULAR else []))
    hide = " is-hidden" if hidden else ""
    return (
        f'<a class="tool-card cat-{t["primary"]}{hide}" href="{root}{t["slug"]}/" data-cats="{cats}">'
        f'<span class="tool-icon">{icon(t["icon"])}</span>{badge}<span class="go">{icon("arrow")}</span>'
        f'<{heading}>{esc(t["name"])}</{heading}><p>{esc(t["short"])}</p>{fmt}</a>'
    )


MEGA_GROUPS = [
    ("PDF", "pdf", ["merge-pdf", "split-pdf", "compress-pdf", "edit-pdf", "organize-pdf", "redact-pdf", "searchable-pdf", "compare-pdf", "protect-pdf"]),
    ("Word, Excel & PowerPoint", "word", ["pdf-to-word", "word-to-pdf", "merge-word", "pdf-to-excel", "merge-excel", "csv-to-excel", "excel-data-cleaner", "pdf-to-powerpoint", "merge-powerpoint"]),
    ("Images", "image", ["jpg-to-pdf", "pdf-to-jpg", "image-compressor", "compress-image-to-kb", "exam-photo-resizer", "passport-photo-maker", "background-remover", "image-converter", "heic-to-jpg"]),
    ("Office work", "business", ["invoice-generator", "quotation-maker", "salary-slip-maker", "rent-receipt-maker", "certificate-maker", "resume-builder", "document-scanner", "self-attested-document", "barcode-generator"]),
    ("Text & files", "files", ["word-counter", "amount-to-words", "text-case-converter", "zip-creator", "zip-extractor", "batch-file-converter", "batch-file-renamer", "duplicate-file-finder", "qr-code-scanner"]),
]
FOOT = {
    "foot_pdf": ["merge-pdf", "split-pdf", "compress-pdf", "edit-pdf", "redact-pdf", "searchable-pdf", "compare-pdf", "protect-pdf", "unlock-pdf"],
    "foot_convert": ["pdf-to-word", "word-to-pdf", "pdf-to-excel", "excel-to-pdf", "pdf-to-powerpoint", "jpg-to-pdf", "pdf-to-jpg", "csv-to-excel", "html-to-pdf"],
    "foot_image": ["image-compressor", "exam-photo-resizer", "passport-photo-maker", "background-remover", "invoice-generator", "quotation-maker", "resume-builder", "qr-code-scanner", "word-counter"],
}


def mega_html(root):
    out = []
    for title, cat, slugs in MEGA_GROUPS:
        links = "".join(f'<a href="{root}{s}/" class="cat-{BY_SLUG[s]["primary"]}"><i class="dot"></i>{esc(BY_SLUG[s]["name"])}</a>' for s in slugs)
        out.append(f'<div><h4><a href="{root}{CAT_PATH[cat]}/">{esc(title)}</a></h4>{links}</div>')
    return "".join(out) + f'<a class="mega-all" href="{root}all-tools/">See all {len(TOOLS)} tools {icon("arrow")}</a>'


def drawer_html(root):
    cats = "".join(f'<a href="{root}{CAT_PATH[c]}/" class="cat-{c}"><i class="dot"></i>{esc(cat_label(c))}<span class="count">{len(GROUPS[c])}</span></a>' for c, n in CATS[:8])
    pop = "".join(f'<a href="{root}{s}/" class="cat-{BY_SLUG[s]["primary"]}"><i class="dot"></i>{esc(BY_SLUG[s]["name"])}</a>' for s in POPULAR[:8])
    return f'<h4>Browse</h4>{cats}<a href="{root}all-tools/"><b>All {len(TOOLS)} tools</b></a><h4>Popular</h4>{pop}'


def at_items(ts, root):
    return "".join(f'<a class="at-item cat-{t["primary"]}" href="{root}{t["slug"]}/"><span class="mini-ico">{icon(t["icon"])}</span><span><b>{esc(t["name"])}</b><small>{esc(t["short"])}</small></span></a>' for t in ts)


def all_tools_html(root):
    names = dict(CATS)
    return "".join(f'<section class="at-sec" id="{c}"><h2><a href="{root}{CAT_PATH[c]}/">{esc(cat_label(c))}</a> <span class="count">{len(ts)}</span></h2><div class="at-grid">{at_items(ts, root)}</div></section>' for c, ts in GROUPS.items())


PARTIALS = {name[:-5]: read(os.path.join(SRC, "partials", name)) for name in os.listdir(os.path.join(SRC, "partials"))}


def render(template, ctx):
    # partial includes first (one level deep is enough; partials may contain {{vars}})
    template = re.sub(r"\{\{>\s*(\w+)\s*\}\}", lambda m: PARTIALS[m.group(1)], template)

    def sub(m):
        key = m.group(1)
        if key not in ctx:
            raise KeyError(f"missing template key: {key}")
        return str(ctx[key])

    return re.sub(r"\{\{(\w+)\}\}", sub, template)


# the only inline scripts a page may run: the theme line and the preload rules in partials/head.html
INLINE = re.findall(r'<script(?: type="speculationrules")?>(.*?)</script>', read(os.path.join(SRC, "partials", "head.html")), re.S)


def csp(ai=False, evals=False):
    """Content Security Policy: which addresses a page may load code from and talk to. If ads are ever switched on
    (config.js), Google's ad addresses must be added here. AI tools fetch their free models from jsDelivr / img.ly;
    'unsafe-eval' is only for
    the iPhone photo (HEIC) reader and the background remover, whose libraries are built that way."""
    cdn = " https://cdn.jsdelivr.net" if ai else ""
    return "; ".join([
        "default-src 'self'",
        "script-src 'self' blob: 'wasm-unsafe-eval'" + (" 'unsafe-eval'" if evals else "") + "".join(" 'sha256-" + base64.b64encode(hashlib.sha256(s.encode()).digest()).decode() + "'" for s in INLINE) + " https://www.googletagmanager.com" + cdn,
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: blob: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "media-src 'self' data: blob:",
        "connect-src 'self' data: blob: https://script.google.com https://script.googleusercontent.com https://fonts.googleapis.com https://fonts.gstatic.com https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com" + (cdn + " https://staticimgly.com" if ai else ""),
        "worker-src 'self' blob:", "frame-src 'self' blob: data:", "object-src 'none'", "base-uri 'self'", "form-action 'self'"])


def base_ctx(root, page, title, desc, path, robots="index,follow,max-image-preview:large,max-snippet:-1", jsonld=None, extra_head="", og="home"):
    ctx = {
        "og_image": f"{SITE_URL}/assets/img/og/{og}.png",
        "foot_guides": "".join(f'<li><a href="{root}{k}/">{esc(g["short"])}</a></li>' for k, g in GUIDES.items()),
        "foot_cats": "".join(f'<li><a href="{root}{CAT_PATH[c]}/">{esc(cat_label(c))}</a></li>' for c, n in CATS[:8]),
        "csp": csp(),
        "root": root,
        "home": root if root else "./",
        "page": page,
        "title": esc(title),
        "desc": esc(desc),
        "canonical": f"{SITE_URL}/{path}",
        "robots": robots,
        "site_url": SITE_URL,
        "ver": VER,
        "year": YEAR,
        "logo": LOGO,
        "mascot": MASCOT,
        "mega": mega_html(root),
        "drawer": drawer_html(root),
        "extra_head": extra_head,
        "jsonld": json.dumps(jsonld or {"@context": "https://schema.org", "@type": "WebPage", "name": title, "url": f"{SITE_URL}/{path}"}, ensure_ascii=False).replace("</", "<\\/"),
    }
    for key, slugs in FOOT.items():
        ctx[key] = "".join(f'<li><a href="{root}{s}/">{esc(BY_SLUG[s]["name"])}</a></li>' for s in slugs)
    for name in ICONS:
        ctx["i_" + name] = icon(name)
    return ctx


def tool_ctx(t, root, url, title, desc, path, jsonld):
    exts = []
    for part in t["accept"].split(","):
        part = part.strip()
        if part.startswith("."):
            e = part[1:].upper()
            if e == "JPEG":
                continue
            exts.append(e)
    c = HOME_CAT[t["slug"]]
    ctx = base_ctx(root, "tool", title, desc, path, jsonld=jsonld, og=c)
    if t["group"] == "ai" or t["slug"] == "searchable-pdf":
        ctx["csp"] = csp(ai=True, evals=t["slug"] in ("background-remover", "passport-photo-maker"))
    elif t["group"] == "image-more":
        ctx["csp"] = csp(evals=True)
    ctx.update({
        "slug": t["slug"], "name": esc(t["name"]), "h1": esc(t["h1"]), "sub": esc(t["sub"]), "primary": t["primary"], "icon_svg": icon(t["icon"]), "accept": esc(t["accept"]),
        "multiple": "true" if t.get("multiple") else "false", "min_files": str(t.get("minFiles", 1)), "formats": esc(",".join(exts)),
        "formats_html": "".join(f"<span>{e}</span>" for e in exts[:7]) or "<span>Any file</span>",
        "drop_word": "your files" if t.get("multiple") else "your file", "no_files": "true" if t.get("noFiles") else "false",
        "scripts_html": "".join(f'<script src="{root}assets/js/{s}.js?v={VER}" defer></script>\n' for s in t.get("deps", []) + ["tools/" + t["group"]]),
        "cat_label": esc(cat_label(c)), "cat_url": f"{root}{CAT_PATH[c]}/", "crumb_mid": "", "crumb_here": esc(t["name"]), "preset": "", "how_h": "How to use " + esc(t["name"]),
        "steps_html": "".join(f"<li>{esc(s)}</li>" for s in t["steps"]),
        "related_html": "".join(tool_card(BY_SLUG[s], root) for s in t["related"]),
    })
    return ctx, c


def build_tools():
    tpl = read(os.path.join(SRC, "templates", "tool.html"))
    root, built = "../", []
    for t in TOOLS:
        s, url = SEO[t["slug"]], f'{SITE_URL}/{t["slug"]}/'
        title, desc, qa = full_title(s["T"]), s.get("D") or t["desc"], [tuple(x) for x in t["faqs"]] + s["QA"]
        c = HOME_CAT[t["slug"]]
        jsonld = {"@context": "https://schema.org", "@graph": [app_ld(t["name"], url, desc), faq_ld(qa), crumbs_ld([("Home", SITE_URL + "/"), (cat_label(c), f"{SITE_URL}/{CAT_PATH[c]}/"), (t["name"], url)])]}
        ctx, _ = tool_ctx(t, root, url, title, desc, f'{t["slug"]}/', jsonld)
        ctx.update({"about_html": about_html(s, root, t["slug"]), "faq_html": faq_html(qa), "sizes_html": variant_chips(t["slug"], root)})
        out = render(tpl, ctx)
        write(os.path.join(ROOT, t["slug"], "index.html"), out)
        built.append((f'{t["slug"]}/', "0.9", out))
    for slug, v in VARIANTS.items():
        t, url = BY_SLUG[v["BASE"]], f"{SITE_URL}/{slug}/"
        title, c = full_title(v["T"]), HOME_CAT[v["BASE"]]
        app = app_ld(v["N"], url, v["D"])
        if checks(v):
            app.update({"dateModified": CHECKED, "citation": [{"@type": "DigitalDocument", "name": n, "url": u} for n, u in checks(v)]})
        jsonld = {"@context": "https://schema.org", "@graph": [app, faq_ld(v["QA"]), crumbs_ld([("Home", SITE_URL + "/"), (cat_label(c), f"{SITE_URL}/{CAT_PATH[c]}/"), (t["name"], f'{SITE_URL}/{v["BASE"]}/'), (v["SHORT"], url)])]}
        ctx, _ = tool_ctx(t, root, url, title, v["D"], f"{slug}/", jsonld)
        ctx.update({
            "h1": esc(v["N"]), "sub": esc(v["L"]), "preset": f' data-preset="{esc(v["SET"])}" data-preset-name="{esc(v["SHORT"])}"', "how_h": "How to " + esc(v["N"][0].lower() + v["N"][1:]) if v["BASE"] in ("compress-pdf", "compress-image-to-kb") else "How to use the " + esc(v["N"]),
            "crumb_mid": f'<a href="{root}{v["BASE"]}/">{esc(t["name"])}</a><span>/</span>', "crumb_here": esc(v["SHORT"]),
            "steps_html": "".join(f"<li>{esc(s)}</li>" for s in v["S"]), "about_html": about_html(v, root, slug), "faq_html": faq_html(v["QA"]), "sizes_html": variant_chips(v["BASE"], root, slug),
            "related_html": "".join(tool_card(BY_SLUG[s], root) for s in ([v["BASE"]] + t["related"])[:4]),
        })
        out = render(tpl, ctx)
        write(os.path.join(ROOT, slug, "index.html"), out)
        built.append((f"{slug}/", "0.8", out))
    print(f"  {len(TOOLS)} tool pages, {len(VARIANTS)} exact-need pages")
    return built


def md_html(text, root):
    """The small part of Markdown the guides use: headings, paragraphs, lists, tables, bold, italics, links, one picture form."""
    def inline(t):
        t = esc(t)
        t = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda m: f'<a href="{root + m.group(2)[1:] if m.group(2).startswith("/") else m.group(2)}"' + ("" if m.group(2).startswith("/") else ' rel="noopener"') + f">{m.group(1)}</a>", t)
        t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
        return re.sub(r"(?<![\w*])\*([^*]+)\*(?![\w*])", r"<em>\1</em>", t)
    out, lines, i = [], text.split("\n"), 0
    while i < len(lines):
        l = lines[i].strip()
        if not l:
            i += 1; continue
        m = re.match(r"!\[(.*?)\]\((\S+) (\d+) (\d+) (.*)\)$", l)
        if m:
            alt, src, w, h, cap = m.groups()
            assert os.path.exists(os.path.join(ROOT, src)), src
            out.append(f'<figure><img src="{root}{src}" width="{w}" height="{h}" alt="{esc(alt)}" loading="lazy" decoding="async"><figcaption>{esc(cap)}</figcaption></figure>'); i += 1; continue
        m = re.match(r"(#{2,3}) (.+)", l)
        if m:
            n = len(m.group(1)); slug = re.sub(r"[^a-z0-9]+", "-", m.group(2).lower()).strip("-")
            out.append(f'<h{n} id="{slug}">{inline(m.group(2))}</h{n}>'); i += 1; continue
        if l.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")]); i += 1
            head, rest = rows[0], rows[2:]
            out.append('<div class="table-wrap"><table class="stack"><thead><tr>' + "".join(f"<th>{inline(c)}</th>" for c in head) + "</tr></thead><tbody>" +
                       "".join("<tr>" + "".join(f'<td data-l="{esc(head[k])}">{inline(c)}</td>' for k, c in enumerate(r)) + "</tr>" for r in rest) + "</tbody></table></div>"); continue
        m = re.match(r"(\d+\.|-) ", l)
        if m:
            tag, items = ("ul" if m.group(1) == "-" else "ol"), []
            while i < len(lines) and re.match(r"(\d+\.|-) ", lines[i].strip()):
                items.append(inline(re.sub(r"^(\d+\.|-) ", "", lines[i].strip()))); i += 1
            out.append(f"<{tag}>" + "".join(f"<li>{x}</li>" for x in items) + f"</{tag}>"); continue
        para = []
        while i < len(lines) and lines[i].strip() and not re.match(r"(#{2,3} |\||(\d+\.|-) |!\[)", lines[i].strip()):
            para.append(lines[i].strip()); i += 1
        q = re.fullmatch(r"\*\*(.+\?)\*\*", para[0])
        out.append(f"<h3>{inline(q.group(1))}</h3>" + (f'<p>{inline(" ".join(para[1:]))}</p>' if para[1:] else "") if q else f'<p>{inline(" ".join(para))}</p>')
    return "\n".join(out)


def read_guides():
    out, d = {}, os.path.join(SRC, "guides")
    for name in sorted(os.listdir(d)) if os.path.isdir(d) else []:
        m = re.match(r"<!--guide\n(.*?)\n-->\n(.*)", read(os.path.join(d, name)), re.S)
        g = dict(l.split(": ", 1) for l in m.group(1).split("\n")); g["body"] = m.group(2)
        out[name[:-3]] = g
    return out


GUIDES = read_guides()


def build_guides():
    tpl = read(os.path.join(SRC, "templates", "guide.html"))
    root, built = "../", []
    for slug, g in GUIDES.items():
        assert slug not in BY_SLUG and slug not in VARIANTS
        url, c = f"{SITE_URL}/{slug}/", g["category"]
        faq = [(q, re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", " ".join(a.split("\n")))) for q, a in re.findall(r"(?m)^\*\*(.+\?)\*\*\n((?:.+\n?)+)", g["body"])]
        cites = [{"@type": "DigitalDocument", "name": n, "url": u} for n, u in re.findall(r"\[([^\]]+)\]\((https://[^)]+)\)", g["body"])]
        img = re.search(r"!\[.*?\]\((\S+)", g["body"])
        art = {"@type": "Article", "@id": url + "#article", "headline": g["h1"], "description": g["desc"], "url": url, "mainEntityOfPage": url, "inLanguage": "en-IN", "datePublished": g["published"], "dateModified": g["checked"],
               "author": {"@type": "Person", "name": g["author"]} if g.get("author") else {"@id": SITE_URL + "/#organization"}, "publisher": ORG, "isPartOf": {"@id": SITE_URL + "/#website"}, "image": [f"{SITE_URL}/assets/img/og/{c}.png"] + ([f"{SITE_URL}/{img.group(1)}"] if img else []), "citation": cites}
        jsonld = {"@context": "https://schema.org", "@graph": [art] + ([faq_ld(faq)] if faq else []) + [crumbs_ld([("Home", SITE_URL + "/"), (cat_label(c), f"{SITE_URL}/{CAT_PATH[c]}/"), (g["short"], url)])]}
        ctx = base_ctx(root, "guide", g["title"], g["desc"], slug + "/", jsonld=jsonld, og=c)
        d = datetime.date.fromisoformat(g["checked"])
        ctx.update({"cat": c, "cat_label": esc(cat_label(c)), "cat_url": f"{root}{CAT_PATH[c]}/", "short": esc(g["short"]), "h1": esc(g["h1"]), "lead": esc(g["lead"]), "author": esc(g.get("author") or "MiThinkBot"), "checked": g["checked"], "checked_text": f"{d.day} {d:%B %Y}", "basis": esc(g.get("basis", "the official notices")),
                    "body": md_html(g["body"], root), "tools": "".join(tool_card(BY_SLUG[x.strip()], root) for x in g["tools"].split(","))})
        out = render(tpl, ctx)
        write(os.path.join(ROOT, slug, "index.html"), out)
        built.append((slug + "/", "0.8", out))
    print(f"  {len(built)} guides")
    return built


def build_categories():
    tpl = read(os.path.join(SRC, "templates", "category.html"))
    root, built = "../", []
    for c, name in CATS[:8]:
        s, ts = CAT_SEO[c], GROUPS[c]
        ts = sorted(ts, key=lambda t: POPULAR.index(t["slug"]) if t["slug"] in POPULAR else 999)
        path = CAT_PATH[c] + "/"
        url = f"{SITE_URL}/{path}"
        also = [t for t in TOOLS if c in t["cats"] and HOME_CAT[t["slug"]] != c][:12]
        jsonld = {"@context": "https://schema.org", "@graph": [
            {"@type": "CollectionPage", "@id": url + "#page", "name": s["N"], "url": url, "description": s["D"], "inLanguage": "en-IN", "isPartOf": {"@id": SITE_URL + "/#website"}, "publisher": ORG,
             "mainEntity": {"@type": "ItemList", "numberOfItems": len(ts), "itemListElement": [{"@type": "ListItem", "position": i + 1, "name": t["name"], "url": f'{SITE_URL}/{t["slug"]}/'} for i, t in enumerate(ts)]}},
            faq_ld(s["QA"]), crumbs_ld([("Home", SITE_URL + "/"), (cat_label(c), url)])]}
        ctx = base_ctx(root, "category", full_title(s["T"]), s["D"], path, jsonld=jsonld, og=c)
        sizes = [(k, v) for k, v in VARIANTS.items() if HOME_CAT[v["BASE"]] == c]
        ctx.update({
            "cat": c, "cat_label": esc(cat_label(c)), "all_label": "All " + esc(cat_label(c)), "h1": esc(s["N"]), "lead": esc(s["L"]), "count": str(len(ts)), "items": at_items(ts, root), "about_html": about_html(s, root, ""), "faq_html": faq_html(s["QA"]),
            "also_html": f'<section class="at-sec"><h2>More tools that work with {esc(name)} files</h2><div class="at-grid">{at_items(also, root)}</div></section>' if also else "",
            "sizes_html": '<nav class="sizes" aria-label="Popular needs"><span>Popular:</span>' + "".join(f'<a class="chip" href="{root}{k}/">{esc(v["SHORT"])}</a>' for k, v in sizes) + "</nav>" if sizes else "",
            "guides_html": "".join(f'<a class="guide-link" href="{root}{k}/">{icon("book") if "book" in ICONS else icon("check")} <span><b>Guide: {esc(g["short"])}</b><small>{esc(g["lead"])}</small></span></a>' for k, g in GUIDES.items() if g["category"] == c),
            "other_cats": "".join(f'<a class="chip cat-{o}" href="{root}{CAT_PATH[o]}/">{esc(cat_label(o))}</a>' for o, n in CATS[:8] if o != c),
        })
        out = render(tpl, ctx)
        write(os.path.join(ROOT, CAT_PATH[c], "index.html"), out)
        built.append((path, "0.9", out))
    print(f"  {len(built)} category pages")
    return built


def build_pages():
    pages_dir = os.path.join(SRC, "pages")
    built = []
    for name in sorted(os.listdir(pages_dir)):
        if not name.endswith(".html"):
            continue
        raw = read(os.path.join(pages_dir, name))
        m = re.match(r"\s*<!--meta\s*(\{.*?\})\s*-->\s*", raw, re.S)
        if not m:
            raise SystemExit(f"{name}: missing <!--meta {{...}} --> header")
        meta = json.loads(m.group(1))
        body = raw[m.end():]
        path = meta["path"]  # "" | "about/" | "404.html"
        if path == "404.html":
            root = BASE_PATH
        else:
            root = "../" * path.count("/")
        jsonld = meta.get("jsonld")
        if path == "":
            faqs = [(html.unescape(q), html.unescape(re.sub(r"<[^>]+>", "", x))) for q, x in re.findall(r"<details><summary>(.*?)</summary><p>(.*?)</p></details>", body.replace("{{tool_count}}", str(len(TOOLS))), re.S)]
            jsonld = {"@context": "https://schema.org", "@graph": [WEBSITE, ORG, app_ld("MiThinkBot", SITE_URL + "/", meta["desc"]), faq_ld(faqs)]}
        elif path and path != "404.html" and not jsonld:
            kind = {"about/": "AboutPage", "contact/": "ContactPage"}.get(path, "WebPage")
            jsonld = {"@context": "https://schema.org", "@graph": [{"@type": kind, "name": meta["title"], "url": f"{SITE_URL}/{path}", "description": meta["desc"], "inLanguage": "en-IN", "isPartOf": {"@id": SITE_URL + "/#website"}, "publisher": ORG} | ({"mainEntity": {"@id": SITE_URL + "/#organization"}} if path == "about/" else {}),
                crumbs_ld([("Home", SITE_URL + "/"), (meta["title"].split(" — ")[0].split(" | ")[0], f"{SITE_URL}/{path}")])]}
        ctx = base_ctx(root, meta.get("page", name[:-5]), meta["title"], meta["desc"], "" if path == "404.html" else path,
                       robots=meta.get("robots", "index,follow,max-image-preview:large,max-snippet:-1"), jsonld=jsonld, extra_head=meta.get("extra_head", ""))
        if path == "all-tools/":
            ctx["jsonld"] = json.dumps({"@context": "https://schema.org", "@type": "ItemList", "name": "All MiThinkBot tools", "numberOfItems": len(TOOLS), "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "name": t["name"], "url": f'{SITE_URL}/{t["slug"]}/'} for i, t in enumerate(TOOLS)]}, ensure_ascii=False)
            ctx["all_tools"] = all_tools_html(root)
            ctx["cat_links"] = "".join(f'<a class="chip cat-{c}" href="#{c}">{esc(n)}</a>' for c, n in CATS[:8])
            ctx["need_links"] = "".join(f'<a class="chip" href="{root}{k}/">{esc(v["SHORT"])}</a>' for k, v in VARIANTS.items())
        if path == "":
            ctx["need_links"] = "".join(f'<a class="chip" href="{root}{k}/">{esc(v["SHORT"])}</a>' for k, v in VARIANTS.items())
            ctx["cat_cards"] = "".join(f'<a class="cat-card cat-{c}" href="{root}{CAT_PATH[c]}/"><b>{esc(cat_label(c))}</b><span>{esc(CAT_SEO[c]["L"])}</span><small>{len(GROUPS[c])} tools</small></a>' for c, n in CATS[:8])
            ctx["tool_cards"] = "".join(tool_card(t, root, hidden=t["slug"] not in POPULAR) for t in sorted(TOOLS, key=lambda t: POPULAR.index(t["slug"]) if t["slug"] in POPULAR else 999))
            tab = lambda c, n, k, on="false": f'<button class="cat-tab" role="tab" aria-selected="{on}" data-cat="{c}">{esc(n)} <span class="count">{k}</span></button>'
            ctx["cat_tabs"] = tab("popular", "Popular", len(POPULAR), "true") + tab("all", "All", len(TOOLS)) + "".join(tab(c, n, sum(1 for t in TOOLS if c in t["cats"])) for c, n in CATS)
        ctx["tool_count"] = str(len(TOOLS))
        doc = "{{> head}}\n{{> header}}\n" + body + "\n{{> footer}}\n{{> scripts}}\n" + "".join(
            f'<script src="{{{{root}}}}{s}?v={{{{ver}}}}" defer></script>\n' for s in meta.get("scripts", [])
        ) + "</body>\n</html>\n"
        out = os.path.join(ROOT, path if path.endswith(".html") else os.path.join(path, "index.html"))
        page = render(doc, ctx)
        write(out, page)
        if meta.get("sitemap", True) and path != "404.html" and "noindex" not in meta.get("robots", ""):
            built.append((path, meta.get("priority", "0.6"), page))
    print(f"  {len(built)} content pages")
    return built


STOP = set("a an and are as at be by can for free from get in into is it its no not of on online one or so that the them this to up use with without you your every each file files make stays stay browser device download choose".split())


def keywords(t):
    """Search words that aren't already in the name or short text (keeps the registry small)."""
    have = set(re.findall(r"[a-z0-9]+", (t["name"] + " " + t["short"]).lower()))
    out = []
    for w in re.findall(r"[a-z0-9]+", (SEO[t["slug"]]["T"] + " " + t["title"].split("|")[0] + " " + t["desc"]).lower()):
        if w not in STOP and w not in have and w not in out:
            out.append(w)
    return " ".join(out)


def build_registry():
    tools = [
        {k: t[k] for k in ("slug", "name", "short", "cats", "primary", "icon") if k in t} | ({"badge": t["badge"]} if t.get("badge") else {}) |
        ({"from": t["from"], "to": t["to"]} if t.get("from") else {}) | {"kw": keywords(t)}
        for t in TOOLS
    ]
    js = (
        "/* generated by build.py — do not edit */\n"
        f"window.YP_SITE={json.dumps({'name': SITE['name'], 'url': SITE_URL, 'email': SITE['email']})};\n"
        f"window.YP_TOOLS={json.dumps(tools, ensure_ascii=False)};\n"
        f"window.YP_ICONS={json.dumps(ICONS)};\n"
    )
    write(os.path.join(ROOT, "assets", "js", "registry.js"), js)


SW = r"""/* generated by build.py — MiThinkBot service worker
   • app shell precached          • engines (assets/vendor) cache-first, kept across deploys
   • pages / css / js: stale-while-revalidate (instant repeat visits, refresh in background)
   Files the user processes never touch this cache — only the site's own code. */
const VER = "__VER__";
const SHELL = "yp-shell-" + VER, PAGES = "yp-pages-" + VER, VENDOR = "yp-vendor-v1", FONTS = "yp-fonts-v1";
const PRECACHE = __PRECACHE__;
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => ![SHELL, PAGES, VENDOR, FONTS].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
const swr = (cacheName, req) => caches.open(cacheName).then((c) => c.match(req, { ignoreSearch: false }).then((hit) => {
  const net = fetch(req).then((res) => { if (res && res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
  return hit || net;
}));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.includes("/assets/vendor/")) {
      e.respondWith(caches.open(VENDOR).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }))));
      return;
    }
    if (url.pathname.includes("/admin/") || url.pathname.endsWith("sw.js") || url.pathname.includes("/api")) return;
    e.respondWith(swr(req.mode === "navigate" ? PAGES : SHELL, req));
    return;
  }
  if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) e.respondWith(swr(FONTS, req));
});
"""


def build_sw():
    shell = ["./", "assets/css/app.css?v=" + VER] + [f"assets/js/{n}.js?v={VER}" for n in ("config", "registry", "core", "auth", "workspace")] + ["assets/img/favicon.svg", "manifest.webmanifest"]
    write(os.path.join(ROOT, "sw.js"), SW.replace("__VER__", VER).replace("__PRECACHE__", json.dumps(shell)))


def build_sitemap(pages):
    """lastmod changes only when the page's own content does (kept in src/lastmod.json)."""
    store = os.path.join(SRC, "lastmod.json")
    old = json.loads(read(store)) if os.path.exists(store) else {}
    new, body = {}, ""
    for path, pr, page in pages:
        main = re.search(r"<main.*?</main>", page, re.S).group(0)
        head = re.search(r"<title>.*?<link rel=\"canonical\"", page, re.S).group(0)
        h = hashlib.sha1(re.sub(r"\?v=\d+", "", head + main).encode("utf8")).hexdigest()[:12]
        date = old[path][1] if path in old and old[path][0] == h else TODAY
        new[path] = [h, date]
        body += f"  <url><loc>{SITE_URL}/{path}</loc><lastmod>{date}</lastmod><priority>{pr}</priority></url>\n"
    write(store, json.dumps(new, indent=0, ensure_ascii=False) + "\n")
    write(os.path.join(ROOT, "sitemap.xml"), f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{body}</urlset>\n')
    write(os.path.join(ROOT, "robots.txt"), f"User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /dev/\n\nSitemap: {SITE_URL}/sitemap.xml\n")
    print(f"  {len(pages)} addresses in the sitemap")


def build_llms():
    """A plain list of the tools for AI assistants (llmstxt.org)."""
    out = [f"# MiThinkBot\n\n> {len(TOOLS)} free online tools for PDF, Word, Excel, PowerPoint, image, text and file jobs. Everything runs in the visitor's browser: files are never uploaded, there is no watermark and no sign-up. Made in India, with exam, GST and rupee formats built in.\n"]
    out.append("\n## Facts\n\n- Name: MiThinkBot, one word (also written mithinkbot or Mi Think Bot); official website mithinkbot.com, Instagram @mithinkbot\n- Price: free, with no paid plan, no watermark and no daily limit\n- Sign-up: not needed; an account is optional\n- Files: processed in the visitor's browser, never uploaded\n- Limits: up to 50 files at a time and 250 MB for each file in most tools; ZIP and file tools take up to 1,000 files and 1 GB each\n"
               "- Text recognition: 21 languages, including Hindi and nine other Indian languages\n- Not offered: PowerPoint to PDF, PDF/A, old .doc and .ppt files, RAR and 7z\n- Exam sizes: read in the official 2026 notices on 23 December 2026 (Railway: reported by exam websites)\n"
               f"- Independent website, not connected with any exam body, bank or government office, or with products of a similar name\n- Contact: {SITE['email']}\n")
    for c, n in CATS[:8]:
        out.append(f"\n## {cat_label(c)}\n\n- [{CAT_SEO[c]['N']}]({SITE_URL}/{CAT_PATH[c]}/): {CAT_SEO[c]['L']}\n" + "".join(f'- [{t["name"]}]({SITE_URL}/{t["slug"]}/): {t["short"]}\n' for t in GROUPS[c]))
    out.append("\n## Ready-made settings\n\n" + "".join(f'- [{v["N"]}]({SITE_URL}/{k}/): {v["L"]}\n' for k, v in VARIANTS.items()))
    out.append("\n## Guides\n\n" + "".join(f'- [{g["h1"]}]({SITE_URL}/{k}/): {g["lead"]} Checked against {g.get("basis", "the official notices")} on {g["checked"]}.\n' for k, g in GUIDES.items()))
    out.append(f"\n## About\n\n- [About MiThinkBot]({SITE_URL}/about/)\n- [Privacy policy]({SITE_URL}/privacy/)\n- [Contact]({SITE_URL}/contact/)\n")
    write(os.path.join(ROOT, "llms.txt"), "".join(out))


if __name__ == "__main__":
    print("Building MiThinkBot…")
    build_registry()
    tools = build_tools()
    cats = build_categories()
    guides = build_guides()
    pages = build_pages()
    build_sitemap(pages[:1] + cats + tools + guides + pages[1:] if pages and pages[0][0] == "" else pages + cats + guides + tools)
    build_llms()
    build_sw()
    print("Done.")
