"""Continue with Google, from the button to the dashboard, with a pretend Google.   py -X utf8 dev/test-google.py [folder for pictures]
Starts its own copy of the site on port 4439 with its own empty data, signs the notes with a made-up key and never talks to the real Google."""
import importlib.util, json, os, re, sys, tempfile, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PICS = sys.argv[1] if len(sys.argv) > 1 else None
PORT, CID = 4439, "123-test.apps.googleusercontent.com"
B, LIVE = f"http://localhost:{PORT}", "https://mithinkbot.com"
TMP = tempfile.mkdtemp(prefix="mtb-google-")
bad = []


def ok(name, good, note=""):
    print("PASS" if good else "FAIL", name, "" if good else note)
    good or bad.append(name)


os.environ["YP_GOOGLE_CLIENT_ID"], os.environ["YP_GOOGLE_KEYS"] = CID, os.path.join(TMP, "keys.json")
spec = importlib.util.spec_from_file_location("site_server", os.path.join(ROOT, "server.py")); server = importlib.util.module_from_spec(spec); spec.loader.exec_module(server)
server.DATA, server.STORE, server.XLSX, server.ADMIN, server.MAILCFG = TMP, *(os.path.join(TMP, n) for n in ("store.json", "data.xlsx", "admin.json", "mail.json"))
server.Handler.log_message = lambda *a: None
threading.Thread(target=server.Server(("127.0.0.1", PORT), server.Handler).serve_forever, daemon=True).start()
SENT, real = [], server.handle
server.handle = lambda p: (p.get("action") == "google" and SENT.append(p), real(p))[1]  # remember what the site sent
users = lambda: json.load(open(server.STORE, encoding="utf-8"))["users"]

WHO = {}  # what the pretend Google says about the visitor
ASKED = []  # the addresses the site opened at Google
GOOGLE = """<!doctype html><meta name=viewport content="width=device-width"><h1>Pretend Google</h1><button id=yes>Continue</button><button id=no>Cancel</button><script>
const q = new URLSearchParams(location.search), b64 = (x) => btoa(typeof x === 'string' ? unescape(encodeURIComponent(x)) : String.fromCharCode(...new Uint8Array(x))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
document.querySelector('#no').onclick = () => (location.href = q.get('redirect_uri') + '#error=access_denied&state=' + q.get('state'));
document.querySelector('#yes').onclick = async () => {
  const now = Math.floor(Date.now() / 1000), c = Object.assign({ iss: 'https://accounts.google.com', azp: q.get('client_id'), aud: q.get('client_id'), sub: '1101', email: 'riya@gmail.com', email_verified: true, name: 'Riya Sharma', picture: 'https://lh3.example/x', nonce: q.get('nonce'), iat: now, exp: now + 3600 }, __WHO__);
  const key = await crypto.subtle.importKey('jwk', __KEY__, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']), t = b64(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })) + '.' + b64(JSON.stringify(c));
  location.href = q.get('redirect_uri') + '#state=' + q.get('state') + '&id_token=' + t + '.' + b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(t))) + '&authuser=0&prompt=consent&version_info=x';
};</script>"""

with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); errs, csp, outside = [], [], []
    k = b.new_page(); k.goto(B + "/robots.txt")
    KEY = k.evaluate("""async () => { const k = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
        return { priv: await crypto.subtle.exportKey('jwk', k.privateKey), pub: await crypto.subtle.exportKey('jwk', k.publicKey) }; }"""); k.close()
    json.dump({"keys": [dict(KEY["pub"], kid="k1", alg="RS256", use="sig")]}, open(os.environ["YP_GOOGLE_KEYS"], "w"))

    def config(r, base=None):
        u = r.request.url.split("?")[0].replace(LIVE, B); body = r.request.frame.page.context.request.get(u).body().decode("utf-8")
        r.fulfill(content_type="text/javascript", body=re.sub(r'GOOGLE_CLIENT_ID: "[^"]*"', f'GOOGLE_CLIENT_ID: "{CID if config.on else ""}"', body))
    config.on = True

    def google(r):
        ASKED.append(r.request.url); r.fulfill(content_type="text/html", body=GOOGLE.replace("__WHO__", json.dumps(WHO)).replace("__KEY__", json.dumps(KEY["priv"])))

    def site(r):  # the local copy answers as if it were https://mithinkbot.com
        a = r.request.frame.page.context.request.get(r.request.url.replace(LIVE, B)); r.fulfill(status=a.status, headers={h: v for h, v in a.headers.items() if h == "content-type"}, body=a.body())

    def online(r):  # the live account service, answered by the local one
        if r.request.method == "GET": return r.fulfill(content_type="application/json", body='{"ok":true,"docs":5}')
        try: out = server.handle(json.loads(r.request.post_data))
        except server.ApiError as e: out = {"ok": False, "error": str(e)}
        r.fulfill(content_type="application/json", body=json.dumps(out), headers={"Access-Control-Allow-Origin": "*"})

    def visitor(w=1280, h=860, ua=None, phone=False, theme="light", clean=True):
        c = b.new_context(service_workers="block", viewport={"width": w, "height": h}, user_agent=ua, is_mobile=phone, has_touch=phone, device_scale_factor=2 if phone else 1)
        c.add_init_script(f"try {{ localStorage.getItem('yp-theme') || localStorage.setItem('yp-theme', '{theme}') }} catch (e) {{}}")
        c.route(LIVE + "/**", site); c.route("**/assets/js/config.js*", config); c.route("https://accounts.google.com/**", google); c.route("https://script.google.com/**", online)
        c.route(lambda u: "googletagmanager" in u or "google-analytics" in u, lambda r: (outside.append(r.request.url), r.fulfill(content_type="text/javascript", body="")))
        c.set_default_timeout(6000); c.set_default_navigation_timeout(20000); g = c.new_page(); g.on("pageerror", lambda e: errs.append(str(e))); g.on("console", lambda m: "Content Security Policy" in m.text and csp.append(m.text[:200])); return g

    def shot(g, name, full=False):
        if PICS: g.wait_for_timeout(350); g.screenshot(path=os.path.join(PICS, name + ".png"), full_page=full)

    def login(g, who=None, site_url=B, query=""):
        WHO.clear(); WHO.update(who or {}); g.goto(f"{site_url}/account/{query}"); g.click("[data-google]"); g.wait_for_url("https://accounts.google.com/**"); g.click("#yes"); g.wait_for_url(lambda u: u.startswith(site_url)); g.wait_for_timeout(200)

    # ------------------------------------------------ the page
    g = visitor(); n = len(ASKED); g.goto(B + "/account/"); g.wait_for_selector("[data-google]")
    ok("button on the log in form, above the email box", g.locator('[data-form="login"] [data-google]').is_visible() and g.locator("[data-google]").bounding_box()["y"] < g.locator("#li-email").bounding_box()["y"])
    ok("it says Continue with Google", g.inner_text("[data-google]").strip() == "Continue with Google"); ok("nothing goes to Google before the click", len(ASKED) == n and g.evaluate("sessionStorage.length") == 0)
    ok("no line about where data is stored", not re.search(r"stored in|google sheet|spreadsheet|excel server", g.inner_text("main"), re.I), g.inner_text("main")[-200:]); shot(g, "1-login")
    g.click('.auth-tabs [data-mode="signup"]'); ok("same button on the create account form", g.locator('[data-form="signup"] [data-google]').is_visible() and g.locator("[data-google]").count() == 1); shot(g, "2-signup", True)
    g.click('.auth-tabs [data-mode="login"]'); g.click("[data-forgot]"); ok("not on the forgot password form", not g.locator("[data-google]").is_visible() and g.locator("#rs-email").is_visible())
    # ------------------------------------------------ the way to Google and back
    g.goto(B + "/account/"); g.dblclick("[data-google]"); g.wait_for_url("https://accounts.google.com/**"); from urllib.parse import parse_qs, urlparse
    q = {a: v[0] for a, v in parse_qs(urlparse(ASKED[-1]).query).items()}
    ok("asks Google only for name and email", q["scope"] == "openid email profile" and q["response_type"] == "id_token" and q["client_id"] == CID and q["prompt"] == "select_account" and q["redirect_uri"] == B + "/account/", q)
    ok("fresh secret and state", len(q["nonce"]) == 64 and len(q["state"]) == 48 and len(ASKED) - n == 1, (q, len(ASKED) - n))
    g.click("#yes"); g.wait_for_selector("[data-dash-view]:not([hidden])"); ok("first time: account made, dashboard open", "Riya" in g.inner_text("[data-uname]") and "account is ready" in g.inner_text("#toasts"), g.inner_text("#toasts"))
    ok("Google only gets the fingerprint of the secret, the site's own server gets the secret", server.hashlib.sha256(SENT[-1]["nonce"].encode()).hexdigest() == q["nonce"] and SENT[-1]["nonce"] not in ASKED[-1] and len(SENT[-1]["nonce"]) == 48, SENT[-1]["nonce"])
    ok("the address bar is clean", g.url == B + "/account/", g.url); ok("the note is not kept in the browser", "eyJ" not in g.evaluate("JSON.stringify([localStorage, sessionStorage])") and g.evaluate("sessionStorage.length") == 0)
    u = users()["riya@gmail.com"]; ok("only name, email and Google number are saved", u["google"] == "1101" and not u["hash"] and not u["role"] and not u["phone"] and "picture" not in json.dumps(u), u); shot(g, "3-dashboard")
    ok("nothing is guessed: no role chosen", g.input_value("#pf-role") == "" and g.inner_text("[data-usub]").startswith("Member since 20"), g.inner_text("[data-usub]"))
    g.select_option("#pf-role", "Business"); g.click('[data-form="profile"] [type=submit]'); g.wait_for_timeout(400); ok("profile can be completed", users()["riya@gmail.com"]["role"] == "Business" and g.inner_text("[data-usub]").startswith("Business · member since"), g.inner_text("[data-usub]"))
    g.reload(); g.wait_for_timeout(500); ok("still logged in after a reload", g.locator("[data-dash-view]").is_visible() and g.locator(".avatar").inner_text() == "RS")
    g.locator("[data-dash-view] [data-logout]").click(); g.wait_for_selector("[data-google]:visible"); login(g); ok("second time: welcome back, same account", "Welcome back, Riya" in g.inner_text("#toasts") and len(users()) == 1 and users()["riya@gmail.com"]["logins"] == 2, g.inner_text("#toasts"))
    # ------------------------------------------------ things that go wrong
    g = visitor(); g.goto(B + "/account/"); g.click("[data-google]"); g.wait_for_url("https://accounts.google.com/**"); g.click("#no"); g.wait_for_selector("[data-msg]:visible"); ok("Cancel at Google: friendly line, form ready", "cancelled" in g.inner_text("[data-msg]") and g.locator("#li-email").is_visible() and g.url == B + "/account/", g.inner_text("[data-msg]"))
    g.click("[data-google]"); g.wait_for_url("https://accounts.google.com/**"); g.go_back(); g.wait_for_timeout(400); ok("Back button: the button can be pressed again", g.locator("[data-google]").is_enabled())
    n = len(users()); g.goto(B + "/about/"); g.goto(B + "/account/#state=abc&id_token=aaa.bbb.ccc"); g.wait_for_selector("[data-msg]:visible"); ok("a link with someone else's login does nothing", "expired" in g.inner_text("[data-msg]") and len(users()) == n and g.locator(".avatar").count() == 0 and "#" not in g.url, g.inner_text("[data-msg]"))
    login(g, {"email_verified": False, "email": "x@yahoo.com", "sub": "9"}); ok("email not confirmed by Google: refused", "not confirmed" in g.inner_text("[data-msg]") and len(users()) == n, g.inner_text("[data-msg]"))
    login(g, {"aud": "other"}); ok("note for another website: refused", "did not work" in g.inner_text("[data-msg]") and len(users()) == n); shot(g, "4-message")
    g.goto(B + "/account/"); g.evaluate("() => { Storage.prototype.setItem = () => { throw new Error('blocked') } }"); g.click("[data-google]"); g.wait_for_timeout(200); ok("storage blocked: says so, button works again", "blocks storage" in g.inner_text("[data-msg]") and g.locator("[data-google]").is_enabled())
    # ------------------------------------------------ an account with a password exists already
    g = visitor(); g.goto(B + "/account/?mode=signup")
    for a, v in (("#su-name", "Aman"), ("#su-email", "aman@gmail.com"), ("#su-pw", "old-pass-123")): g.fill(a, v)
    g.check('[name="terms"]'); g.click('[data-form="signup"] [type=submit]'); g.wait_for_selector("[data-dash-view]:not([hidden])"); ok("email and password still work", users()["aman@gmail.com"]["hash"] != "")
    g2 = visitor(); login(g2, {"sub": "77", "email": "aman@gmail.com", "name": "Aman K"}); g2.wait_for_selector("[data-dash-note]:visible"); ok("same email: same account, note about the old password", "switched off" in g2.inner_text("[data-dash-note]") and "Aman" in g2.inner_text("[data-uname]") and len([1 for x in users() if x == "aman@gmail.com"]) == 1); shot(g2, "5-note")
    g.reload(); g.wait_for_selector("[data-google]:visible"); ok("the old login elsewhere is ended", g.locator("[data-dash-view]").is_hidden()); g.click('.auth-tabs [data-mode="login"]'); g.fill("#li-email", "aman@gmail.com"); g.fill("#li-pw", "old-pass-123"); g.click('[data-form="login"] [type=submit]'); g.wait_for_selector("[data-msg]:visible"); ok("old password: told to use Google", "opens with Google" in g.inner_text("[data-msg]"), g.inner_text("[data-msg]"))
    # ------------------------------------------------ as the real website: address, visit counting, security rules
    g = visitor(); login(g, {"sub": "55", "email": "live@gmail.com", "name": "Live Person"}, LIVE, "?next=merge-pdf/"); g.wait_for_url(LIVE + "/merge-pdf/"); ok("mithinkbot.com: goes on to the page the visitor wanted", g.locator(".avatar").inner_text() == "LP", g.url)
    ok("Google is told to come back to mithinkbot.com only", f"redirect_uri=https%3A%2F%2Fmithinkbot.com%2Faccount%2F" in ASKED[-1], ASKED[-1][:200]); g.goto(LIVE + "/account/"); g.evaluate("YP.auth.logout()"); g.wait_for_timeout(300)
    WHO.clear(); g.goto(LIVE + "/account/"); g.click("[data-google]"); g.wait_for_url("https://accounts.google.com/**"); g.click("#yes"); g.wait_for_selector("[data-dash-view]:not([hidden])"); L = g.evaluate("JSON.stringify(dataLayer.map((x) => x.length === undefined ? x : [...x]))")
    ok("visit counting never sees the note, name or email", '"page_location":"https://mithinkbot.com/account/"' in L and not re.search(r"eyJ|id_token|riya|Riya|state=", L + "".join(outside)), L[:400]); ok("it counts a login by Google", '"login",{"method":"google"}' in L, L[-300:])
    g = visitor(); g.route("https://script.google.com/**", lambda r: r.abort()); login(g, None, LIVE); g.wait_for_selector("[data-msg]:visible"); ok("no connection: says so, form ready", "Can't reach" in g.inner_text("[data-msg]") and g.locator("#li-email").is_visible(), g.inner_text("[data-msg]"))
    # ------------------------------------------------ phones
    for w in (320, 375, 412):
        g = visitor(w, 740, phone=True); g.goto(B + "/account/"); g.wait_for_selector("[data-google]"); g.wait_for_timeout(150); x = g.locator("[data-google]").bounding_box(); ok(f"phone {w}: fits, big enough, no keyboard over it", x["width"] <= w - 40 and x["height"] >= 48 and x["y"] + x["height"] < 740 and g.evaluate("document.documentElement.scrollWidth") <= w and g.evaluate("document.activeElement.tagName") == "BODY", (x, g.evaluate("document.activeElement.tagName")))
        if w == 375: shot(g, "6-phone"); g.click('.auth-tabs [data-mode="signup"]'); shot(g, "7-phone-signup", True); login(g); g.wait_for_selector("[data-dash-view]:not([hidden])"); ok("login works on the phone", "Riya" in g.inner_text("[data-uname]")); shot(g, "8-phone-dashboard")
    AND = "Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36"; IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
    for name, ua, app, br in (("Instagram on Android", AND + " Instagram 361.0.0.46.88 Android", "Instagram", "Chrome"), ("Instagram on iPhone", IOS + " Instagram 361.0.0.33.88", "Instagram", "Safari"), ("Facebook on Android", AND + " [FB_IAB/FB4A;FBAV/491.0.0.56.80;]", "Facebook", "Chrome"), ("another app on Android", AND, "another app", "Chrome"), ("another app on iPhone", IOS, "another app", "Safari")):
        g = visitor(375, 700, ua, True); g.goto(B + "/account/"); g.wait_for_selector("[data-google-app]:visible"); t = g.inner_text("[data-google-app]"); ok(f"{name}: says to open {br}, email form stays", app in t and br in t and not g.locator("[data-google]").is_visible() and g.locator("#li-email").is_visible(), t)
        if name == "Instagram on iPhone": shot(g, "9-instagram")
    for name, ua in (("Chrome on Android", AND.replace("; wv", "").replace("Version/4.0 ", "")), ("Safari on iPhone", IOS.replace("Mobile/15E148", "Version/18.1 Mobile/15E148 Safari/604.1")), ("Chrome on iPhone", IOS.replace("Mobile/15E148", "CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1"))):
        g = visitor(375, 700, ua, True); g.goto(B + "/account/"); ok(f"{name}: the button is there", g.locator("[data-google]").is_visible())
    g = visitor(theme="dark"); g.goto(B + "/account/"); g.wait_for_selector("[data-google]"); ok("dark mode: white button, dark text", g.evaluate("getComputedStyle(document.querySelector('.btn-google')).backgroundColor + getComputedStyle(document.querySelector('.btn-google')).color") == "rgb(255, 255, 255)rgb(31, 31, 31)"); shot(g, "10-dark")
    config.on = False; g = visitor(); g.goto(B + "/account/"); g.wait_for_timeout(300); ok("without a client ID there is no Google button", not g.locator("[data-google-box]").is_visible() and g.locator("#li-email").is_visible())
    ok("nothing blocked by the page's own security rules", not csp, csp[:2]); ok("no script errors", not errs, errs[:3]); b.close()
print("ALL OK" if not bad else f"{len(bad)} FAILED: {bad}"); sys.exit(bool(bad))
