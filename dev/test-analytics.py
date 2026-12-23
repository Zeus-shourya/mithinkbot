"""Checks what would be sent to Google Analytics, without sending anything.   py -X utf8 dev/test-analytics.py
Serves the local site as if it were https://mithinkbot.com; every Google request is blocked. Needs the server on port 4431."""
import json, sys
from playwright.sync_api import sync_playwright

B = "http://localhost:4431"; ID = "G-TEST123456"; bad = []
def ok(name, good, note=""):
    print("PASS" if good else "FAIL", name, note); good or bad.append(name)

with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); hits = []; csp = []
    def site(r):
        c = r.request.frame.page.context
        u = r.request.url.replace("https://mithinkbot.com", B)
        a = c.request.get(u); body = a.body()
        if "/config.js" in u: body = __import__("re").sub(rb'GA4_ID: "[^"]*"', b'GA4_ID: "' + ID.encode() + b'"', body)
        r.fulfill(status=a.status, headers={k: v for k, v in a.headers.items() if k in ("content-type",)}, body=body)
    errs = []
    def visitor(tz="Asia/Kolkata", gpc=False):
        c = b.new_context(service_workers="block", timezone_id=tz)
        if gpc: c.add_init_script("Object.defineProperty(navigator, 'globalPrivacyControl', { value: true })")
        c.route("https://mithinkbot.com/**", site)
        c.route(lambda u: "googletagmanager" in u or "google-analytics" in u or "script.google" in u, lambda r: (hits.append(r.request.url), r.abort()))
        g = c.new_page(); g.on("pageerror", lambda e: errs.append(str(e))); g.on("console", lambda m: "Content Security Policy" in m.text and csp.append(m.text[:200])); return g
    g = visitor()
    layer = lambda: g.evaluate("JSON.parse(JSON.stringify(dataLayer.map(x => x.length === undefined ? x : [...x])))")
    ga = lambda: [h for h in hits if "gtag/js?id=" + ID in h]
    conf = lambda L: next((x[2] for x in L if isinstance(x, list) and x[0] == "config"), None)

    g.goto("https://mithinkbot.com/amount-to-words/?o_text=SECRET-WORDS&utm_source=instagram&utm_medium=social&q=abc"); g.wait_for_timeout(600)
    L = layer(); k = conf(L)
    ok("real site loads Analytics once", len(ga()) == 1, str(len(ga())))
    ok("address is clean, utm kept", k and k["page_location"] == "https://mithinkbot.com/amount-to-words/?utm_source=instagram&utm_medium=social", k and k["page_location"])
    ok("ads features off", k and k["allow_google_signals"] is False and k["allow_ad_personalization_signals"] is False)
    cons = [x[2] for x in L if isinstance(x, list) and x[0] == "consent"]
    ok("counted in India, ad storage denied", len(cons) == 1 and cons[0]["analytics_storage"] == "granted" and cons[0]["ad_storage"] == "denied")
    ok("consent comes before config", [x[0] for x in L if isinstance(x, list)][:3] == ["consent", "js", "config"])
    ok("cookie box is shown once", g.locator(".cookie-bar").count() == 1 and "Turn off" in g.inner_text(".cookie-bar"))
    g.evaluate("YP.track('ask_bot', { q: 'SECRET-WORDS', pick: 'merge-pdf' })")
    ok("typed text is never in the data", "SECRET" not in json.dumps(layer()), "")
    ok("event reaches Analytics", ["event", "ask_bot", {"pick": "merge-pdf"}] in layer())
    g.evaluate("location.href = 'https://mithinkbot.com/merge-pdf/'"); g.wait_for_url("**/merge-pdf/"); g.wait_for_timeout(500)
    ok("previous page is clean too", conf(layer())["page_referrer"].startswith("https://mithinkbot.com/amount-to-words/?utm") and "SECRET" not in json.dumps(layer()), conf(layer())["page_referrer"])
    n = len(ga()); g.goto("https://mithinkbot.com/admin/"); g.wait_for_timeout(500)
    ok("admin page is not counted", len(ga()) == n)
    n = len(hits); g.goto(B + "/merge-pdf/"); g.wait_for_timeout(500)
    ok("localhost is not counted", not [h for h in hits[n:] if "googletagmanager" in h] and conf(layer()) is None)
    g.goto("https://mithinkbot.com/privacy/"); ok("privacy page names Google Analytics", "We use Google Analytics to count visits" in g.inner_text("body"))
    # the visitor's choice
    g.goto("https://mithinkbot.com/"); g.evaluate("document.cookie = '_ga=GA1.1.5.5; path=/; domain=.mithinkbot.com'"); g.click('.cookie-bar [data-c="no"]')
    ok("Turn off: cookies deleted, Analytics told, box gone", "_ga" not in g.evaluate("document.cookie") and g.evaluate("window['ga-disable-" + ID + "']") is True and ["consent", "update", {"analytics_storage": "denied"}] in layer() and g.locator(".cookie-bar").count() == 0, g.evaluate("document.cookie"))
    n = len(ga()); g.goto("https://mithinkbot.com/merge-pdf/"); g.wait_for_timeout(500); ok("after Turn off nothing is loaded or asked again", len(ga()) == n and g.locator(".cookie-bar").count() == 0)
    g.click(".site-footer [data-cookie-settings]"); g.click('.cookie-bar [data-c="yes"]'); g.wait_for_timeout(300); ok("can be switched on again", len(ga()) == n + 1)
    e = visitor("Europe/Berlin"); n = len(ga()); e.goto("https://mithinkbot.com/"); e.wait_for_timeout(500)
    ok("Europe: nothing before Accept", len(ga()) == n and "Reject" in e.inner_text(".cookie-bar")); e.click('.cookie-bar [data-c="yes"]'); e.wait_for_timeout(300); ok("Europe: counted after Accept", len(ga()) == n + 1)
    q = visitor(gpc=True); n = len(ga()); q.goto("https://mithinkbot.com/"); q.wait_for_timeout(500); ok("Global Privacy Control: off, no box", len(ga()) == n and q.locator(".cookie-bar").count() == 0)
    v = visitor(); v.route("https://other.example/", lambda r: r.fulfill(content_type="text/html", body='<iframe src="https://mithinkbot.com/account/" width="600" height="500"></iframe>'))
    v.goto("https://other.example/"); v.wait_for_timeout(900); fr = v.frames[1]; ok("login page refuses to show inside another website", "Open MiThinkBot to log in" in fr.inner_text("body") and fr.locator("input").count() == 0)
    v.set_viewport_size({"width": 375, "height": 667}); v.goto("https://mithinkbot.com/"); v.wait_for_timeout(500); box, ask = v.locator(".cookie-bar").bounding_box(), v.locator("[data-hero-search]").bounding_box(); ok("cookie box is small on a phone", box["height"] < 125 and box["width"] <= 375, str(box["height"]))
    ok("nothing blocked by the page's own policy", not csp, str(csp[:2]))
    ok("no script errors", not errs, str(errs[:2])); b.close()
print("ALL OK" if not bad else f"{len(bad)} FAILED"); sys.exit(bool(bad))
