"""
MiThinkBot local server — static site + accounts/data API that writes an Excel workbook.

    py server.py               # http://localhost:4431
    py server.py --port 8080

Every signup, login, tool use, contact message and newsletter entry is
stored in data/store.json and mirrored to data/MiThinkBot-Data.xlsx (one sheet each).
Passwords are hashed in the browser (SHA-256) and hashed again here with a
per-user salt; they are never written to the Excel file.

Pure standard library — no pip installs needed. The live site's account
service speaks the same JSON protocol.
"""
import argparse
import base64
import datetime as dt
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import threading
import urllib.request
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
from xml.sax.saxutils import escape

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ROOT, "data")
STORE = os.path.join(DATA, "store.json")
XLSX = os.path.join(DATA, "MiThinkBot-Data.xlsx")
ADMIN = os.path.join(DATA, "admin.json")
LOCK = threading.Lock()
SESSION_DAYS = 30
FAILS = {}  # email -> recent failed-login timestamps (in memory)
MAILCFG = os.path.join(DATA, "mail.json")


# ---------------------------------------------------------------- email (password reset)
def mail_config():
    """SMTP settings from data/mail.json, or YOPDFS_SMTP_* environment variables. None if not set up."""
    cfg = {}
    if os.path.exists(MAILCFG):
        with open(MAILCFG, encoding="utf-8") as f:
            cfg = json.load(f)
    cfg = {
        "host": os.environ.get("YOPDFS_SMTP_HOST", cfg.get("host", "smtp.gmail.com")),
        "port": int(os.environ.get("YOPDFS_SMTP_PORT", cfg.get("port", 587))),
        "user": os.environ.get("YOPDFS_SMTP_USER", cfg.get("user", "")),
        "password": os.environ.get("YOPDFS_SMTP_PASSWORD", cfg.get("app_password", "")),
        "from_name": cfg.get("from_name", "MiThinkBot"),
        "site": cfg.get("site", "https://mithinkbot.com/"),
    }
    return cfg if cfg["user"] and cfg["password"] else None


def reset_email_html(name, code, site):
    first = escape((name or "there").split(" ")[0])
    return f"""<!doctype html><html><body style="margin:0;background:#f5f0ff;font-family:Segoe UI,Arial,sans-serif;color:#1f1a3d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" style="max-width:480px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 10px 30px rgba(84,19,136,.15)">
<tr><td style="background:linear-gradient(115deg,#541388,#8A3FFC 45%,#FF2E97);padding:22px 28px;color:#fff;font-size:22px;font-weight:800">MiThinkBot</td></tr>
<tr><td style="padding:28px">
<p style="margin:0 0 12px;font-size:16px">Hi {first},</p>
<p style="margin:0 0 18px;font-size:15px;color:#4f4a72">Use this code to reset your MiThinkBot password. It expires in 15 minutes.</p>
<div style="font-size:34px;letter-spacing:10px;font-weight:800;text-align:center;padding:16px;border-radius:14px;background:#f5f0ff;color:#541388">{code}</div>
<p style="margin:18px 0 0;font-size:13px;color:#827da3">Didn't ask for this? You can ignore this email — your password stays the same. Never share this code with anyone.</p>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #eee;font-size:12px;color:#827da3"><a href="{escape(site)}" style="color:#8A3FFC;text-decoration:none">MiThinkBot</a> · free, private PDF &amp; image tools</td></tr>
</table></td></tr></table></body></html>"""


def send_reset_email(to, name, code):
    cfg = mail_config()
    if not cfg:
        print(f"  >> Password reset code for {to}: {code}   (email not set up — save data/mail.json first)")
        return False
    import smtplib
    from email.message import EmailMessage
    from email.utils import formataddr
    msg = EmailMessage()
    msg["Subject"] = f"{code} is your MiThinkBot reset code"
    msg["From"] = formataddr((cfg["from_name"], cfg["user"]))
    msg["To"] = to
    msg.set_content(f"Hi,\n\nYour MiThinkBot password reset code is {code}. It expires in 15 minutes.\n\nIf you didn't ask for this, ignore this email.\n\n— MiThinkBot\n{cfg['site']}")
    msg.add_alternative(reset_email_html(name, code, cfg["site"]), subtype="html")
    try:
        with smtplib.SMTP(cfg["host"], cfg["port"], timeout=20) as s:
            s.starttls()
            s.login(cfg["user"], cfg["password"])
            s.send_message(msg)
        print(f"  >> Reset email sent to {to}")
        return True
    except Exception as e:  # noqa
        print(f"  !! Could not send reset email to {to}: {e}. Code: {code}")
        return False

SHEETS = {
    "Users": ["User ID", "Name", "Email", "Role", "Organisation", "Phone", "Signed up", "Last login", "Logins", "Marketing consent"],
    "Logins": ["Time", "Email", "Event", "Device", "Visitor ID"],
    "ToolUsage": ["Time", "Email", "Visitor ID", "Tool", "Files", "Input KB", "Output KB", "Seconds", "Device", "Result"],
    "Contact": ["Time", "Name", "Email", "Subject", "Message", "Account email"],
    "Newsletter": ["Time", "Email", "Page"],
    "Suggestions": ["Time", "About", "Suggestion", "Tool", "Name", "Email", "Device", "Account email"],
}


def now():
    return dt.datetime.now().replace(microsecond=0).isoformat(sep=" ")


def load():
    if not os.path.exists(STORE):
        return {"users": {}, "sessions": {}, "resets": {}, "rows": {k: [] for k in SHEETS if k != "Users"}}
    with open(STORE, encoding="utf-8") as f:
        db = json.load(f)
    for k in SHEETS:
        if k != "Users":
            db["rows"].setdefault(k, [])
    db.setdefault("resets", {})
    return db


def save(db):
    os.makedirs(DATA, exist_ok=True)
    tmp = STORE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(db, f, ensure_ascii=False, indent=1)
    os.replace(tmp, STORE)
    try:
        write_xlsx(sheet_rows(db), XLSX)
    except PermissionError:
        print("  ! MiThinkBot-Data.xlsx is open in Excel — data saved to store.json; the workbook updates on the next write after you close it.")


def sheet_rows(db):
    out = {"Users": [SHEETS["Users"]]}
    for u in db["users"].values():
        out["Users"].append([u["id"], u["name"], u["email"], u.get("role", ""), u.get("org", ""), u.get("phone", ""),
                             u["created"], u.get("lastLogin", ""), u.get("logins", 0), "yes" if u.get("consent") else "no"])
    for k, header in SHEETS.items():
        if k != "Users":
            out[k] = [header] + db["rows"][k]
    return out


# ---------------------------------------------------------------- xlsx writer
def _col(n):
    s = ""
    n += 1
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def write_xlsx(sheets, path):
    names = list(sheets)
    ct = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>']
    ct += [f'<Override PartName="/xl/worksheets/sheet{i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for i in range(len(names))]
    ct.append("</Types>")
    rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
    wb = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
          'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
          + "".join(f'<sheet name="{escape(n)}" sheetId="{i + 1}" r:id="rId{i + 1}"/>' for i, n in enumerate(names)) + "</sheets></workbook>")
    wbrels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
              + "".join(f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i + 1}.xml"/>' for i in range(len(names)))
              + f'<Relationship Id="rId{len(names) + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
    styles = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
              '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>'
              '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
              '<fill><patternFill patternType="solid"><fgColor rgb="FF541388"/><bgColor indexed="64"/></patternFill></fill></fills>'
              '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
              '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
              '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
              '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>')
    with zipfile.ZipFile(path + ".tmp", "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", "".join(ct))
        z.writestr("_rels/.rels", rels)
        z.writestr("xl/workbook.xml", wb)
        z.writestr("xl/_rels/workbook.xml.rels", wbrels)
        z.writestr("xl/styles.xml", styles)
        for i, n in enumerate(names):
            rows = sheets[n]
            ncol = max(len(r) for r in rows)
            widths = [min(60, max(10, max(len(str(r[c])) if c < len(r) else 0 for r in rows) + 2)) for c in range(ncol)]
            x = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                 '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>']
            x += [f'<col min="{c + 1}" max="{c + 1}" width="{w}" customWidth="1"/>' for c, w in enumerate(widths)]
            x.append("</cols><sheetData>")
            for ri, row in enumerate(rows):
                x.append(f'<row r="{ri + 1}">')
                for ci, v in enumerate(row):
                    ref = f"{_col(ci)}{ri + 1}"
                    st = ' s="1"' if ri == 0 else ""
                    if isinstance(v, bool):
                        v = "yes" if v else "no"
                    if isinstance(v, (int, float)) and ri > 0:
                        x.append(f'<c r="{ref}"{st}><v>{v}</v></c>')
                    else:
                        x.append(f'<c r="{ref}" t="inlineStr"{st}><is><t xml:space="preserve">{escape(str(v if v is not None else ""))}</t></is></c>')
                x.append("</row>")
            x.append("</sheetData>")
            if len(rows) > 1:
                x.append(f'<autoFilter ref="A1:{_col(ncol - 1)}{len(rows)}"/>')
            x.append("</worksheet>")
            z.writestr(f"xl/worksheets/sheet{i + 1}.xml", "".join(x))
    os.replace(path + ".tmp", path)


# ---------------------------------------------------------------- API
class ApiError(Exception):
    pass


def salted(salt, client_hash):
    return hashlib.sha256((salt + ":" + client_hash).encode()).hexdigest()


def public(u):
    return {k: u.get(k) for k in ("id", "name", "email", "role", "org", "phone", "created", "lastLogin", "logins")}


def clean(s, n=300):
    return str(s or "").strip()[:n]


def new_session(db, email):
    token = secrets.token_urlsafe(32)
    db["sessions"][token] = {"email": email, "expires": (dt.datetime.now() + dt.timedelta(days=SESSION_DAYS)).isoformat()}
    return token


def session_user(db, token):
    s = db["sessions"].get(token or "")
    if not s:
        return None
    if s["expires"] < dt.datetime.now().isoformat():
        db["sessions"].pop(token, None)
        return None
    return db["users"].get(s["email"])


def admin_key():
    if not os.path.exists(ADMIN):
        os.makedirs(DATA, exist_ok=True)
        with open(ADMIN, "w", encoding="utf-8") as f:
            json.dump({"adminKey": secrets.token_urlsafe(12)}, f)
    with open(ADMIN, encoding="utf-8") as f:
        return json.load(f)["adminKey"]


# ---------------------------------------------------------------- Continue with Google
GOOGLE_KEYS = {}  # Google's public keys by number (in memory)


def google_client_id():
    """The same number the website uses: GOOGLE_CLIENT_ID in assets/js/config.js."""
    with open(os.path.join(ROOT, "assets", "js", "config.js"), encoding="utf-8") as f:
        m = re.search(r'GOOGLE_CLIENT_ID:\s*"([^"]*)"', f.read())
    return os.environ.get("YP_GOOGLE_CLIENT_ID") or (m.group(1) if m else "")


def unb64(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def google_key(kid):
    if kid not in GOOGLE_KEYS:
        test = os.environ.get("YP_GOOGLE_KEYS")  # a file with made-up keys, for tests only
        if test:
            with open(test, encoding="utf-8") as f:
                keys = json.load(f)["keys"]
        else:
            with urllib.request.urlopen("https://www.googleapis.com/oauth2/v3/certs", timeout=10) as r:
                keys = json.load(r)["keys"]
        GOOGLE_KEYS.update({k["kid"]: k for k in keys if k.get("kty") == "RSA"})
    return GOOGLE_KEYS.get(kid)


def google_user(p):
    """Who pressed "Continue with Google"? The note must be signed by Google (RS256), made for this website, fresh,
    and carry sha256 of a secret only that browser knows. The live account service does exactly the same."""
    no = ApiError("Google login did not work. Please press Continue with Google again.")
    cid = google_client_id()
    if not cid:
        raise ApiError("Google login is not switched on yet. Please use your email.")
    note = str(p.get("credential") or "")
    if len(note) > 6000 or not re.fullmatch(r"[\w-]+\.[\w-]+\.[\w-]+", note, re.ASCII):
        raise no
    a, b, c = note.split(".")
    try:
        head, claims, sig = json.loads(unb64(a)), json.loads(unb64(b)), unb64(c)
    except ValueError:
        raise no
    t = dt.datetime.now().timestamp()
    if not isinstance(head, dict) or not isinstance(claims, dict):
        raise no
    if head.get("alg") != "RS256" or claims.get("aud") != cid or claims.get("iss") not in ("https://accounts.google.com", "accounts.google.com"):
        raise no
    if not p.get("nonce") or claims.get("nonce") != hashlib.sha256(str(p["nonce"]).encode()).hexdigest():
        raise no
    if float(claims.get("exp") or 0) < t - 60 or float(claims.get("iat") or 0) > t + 300:
        raise ApiError("This Google login is too old. Please press Continue with Google again.")
    key = google_key(head.get("kid"))
    if not key:
        raise no
    n, e = int.from_bytes(unb64(key["n"]), "big"), int.from_bytes(unb64(key["e"]), "big")
    size = (n.bit_length() + 7) // 8
    tail = bytes.fromhex("003031300d060960864801650304020105000420") + hashlib.sha256(f"{a}.{b}".encode()).digest()
    want = b"\x00\x01" + b"\xff" * (size - 2 - len(tail)) + tail
    if size < 256 or len(sig) != size or pow(int.from_bytes(sig, "big"), e, n).to_bytes(size, "big") != want:
        raise no
    email = str(claims.get("email") or "").strip().lower()
    if not claims.get("sub") or "@" not in email or claims.get("email_verified") not in (True, "true"):
        raise ApiError("Google has not confirmed the email address of this account. Please use your email and a password.")
    return {"sub": str(claims["sub"]), "email": clean(email, 120), "name": clean(claims.get("name"), 80) or email.split("@")[0],
            "sure": email.endswith(("@gmail.com", "@googlemail.com")) or bool(claims.get("hd"))}


def docs_done(db):
    """Documents done so far: files of every successful run (same rule as the live site)."""
    return sum(max(1, int(r[4] or 0)) for r in db["rows"]["ToolUsage"] if r[9] == "ok")


def handle(p):
    action = p.get("action")
    g = google_user(p) if action == "google" else None
    with LOCK:
        db = load()
        me = session_user(db, p.get("token"))
        t = now()
        dev, vid = clean(p.get("device"), 20), clean(p.get("vid"), 64)

        if action == "ping":
            return {"ok": True, "backend": "python-excel"}

        if action == "signup":
            email = clean(p.get("email"), 120).lower()
            name = clean(p.get("name"), 80)
            if "@" not in email or "." not in email.split("@")[-1]:
                raise ApiError("Please enter a valid email address.")
            if len(name) < 2:
                raise ApiError("Please enter your name.")
            if len(clean(p.get("passHash"), 80)) != 64:
                raise ApiError("Invalid password.")
            if email in db["users"]:
                raise ApiError("An account with this email already exists. Try logging in.")
            salt = secrets.token_hex(8)
            u = {"id": "U" + secrets.token_hex(4).upper(), "name": name, "email": email, "role": clean(p.get("role"), 30),
                 "org": clean(p.get("org"), 120), "phone": clean(p.get("phone"), 30), "created": t, "lastLogin": t,
                 "logins": 1, "consent": bool(p.get("consent")), "salt": salt, "hash": salted(salt, p["passHash"])}
            db["users"][email] = u
            db["rows"]["Logins"].append([t, email, "signup", dev, vid])
            token = new_session(db, email)
            save(db)
            return {"ok": True, "token": token, "user": public(u)}

        if action == "login":
            email = clean(p.get("email"), 120).lower()
            u = db["users"].get(email)
            now_ts = dt.datetime.now().timestamp()
            recent = [x for x in FAILS.get(email, []) if now_ts - x < 900]
            if len(recent) >= 8:
                raise ApiError("Too many wrong attempts. Please wait 15 minutes or reset your password.")
            if not u or not hmac.compare_digest(u["hash"], salted(u["salt"], clean(p.get("passHash"), 80))):
                FAILS[email] = recent + [now_ts]
                db["rows"]["Logins"].append([t, email, "failed login", dev, vid])
                save(db)
                raise ApiError("This account opens with Google. Press Continue with Google, or choose Forgot password to make a password."
                               if u and not u["hash"] else "Wrong email or password.")
            FAILS.pop(email, None)
            u["lastLogin"] = t
            u["logins"] = u.get("logins", 0) + 1
            db["rows"]["Logins"].append([t, email, "login", dev, vid])
            token = new_session(db, email)
            save(db)
            return {"ok": True, "token": token, "user": public(u)}

        if action == "google":
            u = next((x for x in db["users"].values() if x.get("google") == g["sub"]), None)
            made = closed = False
            if not u:
                u = db["users"].get(g["email"])
                if u:
                    if not g["sure"]:
                        raise ApiError("This email already has an account here. Please log in with your password, or choose Forgot password.")
                    closed, u["hash"] = bool(u["hash"]), ""
                    db["sessions"] = {k: s for k, s in db["sessions"].items() if s["email"] != g["email"]}
                else:
                    made = True
                    u = db["users"][g["email"]] = {"id": "U" + secrets.token_hex(4).upper(), "name": g["name"], "email": g["email"], "role": "", "org": "",
                                                   "phone": "", "created": t, "logins": 0, "consent": False, "salt": secrets.token_hex(8), "hash": ""}
                u["google"] = g["sub"]
            u["lastLogin"], u["logins"] = t, u.get("logins", 0) + 1
            db["rows"]["Logins"].append([t, u["email"], "google signup" if made else "google linked" if closed else "google login", dev, vid])
            token = new_session(db, u["email"])
            save(db)
            return {"ok": True, "token": token, "user": public(u), "created": made, "passwordClosed": closed}

        if action == "me":
            if not me:
                raise ApiError("Session expired. Please log in again.")
            return {"ok": True, "user": public(me)}

        if action == "logout":
            s = db["sessions"].pop(p.get("token") or "", None)
            if s:
                db["rows"]["Logins"].append([t, s["email"], "logout", dev, vid])
                save(db)
            return {"ok": True}

        if action == "update_profile":
            if not me:
                raise ApiError("Please log in again.")
            for k, n in (("name", 80), ("role", 30), ("org", 120), ("phone", 30)):
                if k in p:
                    me[k] = clean(p[k], n)
            save(db)
            return {"ok": True, "user": public(me)}

        if action == "history":
            if not me:
                raise ApiError("Please log in again.")
            rows = [r for r in db["rows"]["ToolUsage"] if r[1] == me["email"]][-200:]
            items = [{"time": r[0], "tool": r[3], "files": r[4], "inBytes": r[5] * 1024, "outBytes": r[6] * 1024, "ms": r[7] * 1000, "ok": r[9] == "ok"} for r in reversed(rows)]
            return {"ok": True, "items": items}

        if action == "event":
            kb = lambda v: round((v or 0) / 1024, 1)
            db["rows"]["ToolUsage"].append([t, me["email"] if me else "", vid, clean(p.get("tool"), 40), int(p.get("files") or 0), kb(p.get("inBytes")),
                                            kb(p.get("outBytes")), round((p.get("ms") or 0) / 1000, 2), dev, "ok" if p.get("ok") else "error: " + clean(p.get("error"), 160)])
            save(db)
            return {"ok": True, "docs": docs_done(db)}

        if action == "contact":
            email = clean(p.get("email"), 120)
            if "@" not in email or not clean(p.get("message")):
                raise ApiError("Please add your email and a message.")
            db["rows"]["Contact"].append([t, clean(p.get("name"), 80), email, clean(p.get("subject"), 120), clean(p.get("message"), 4000), me["email"] if me else ""])
            save(db)
            return {"ok": True}

        if action == "suggest":
            text, email = clean(p.get("message"), 3000), clean(p.get("email"), 120)
            if len(text) < 5:
                raise ApiError("Please write your suggestion first.")
            if email and "@" not in email:
                raise ApiError("Please check your email address, or leave it empty.")
            if not p.get("website"):
                db["rows"]["Suggestions"].append([t, clean(p.get("kind"), 30), text, clean(p.get("tool"), 60), clean(p.get("name"), 80), email, dev, me["email"] if me else ""])
                save(db)
            return {"ok": True}

        if action == "newsletter":
            email = clean(p.get("email"), 120).lower()
            if "@" not in email:
                raise ApiError("Please enter a valid email.")
            if not any(r[1] == email for r in db["rows"]["Newsletter"]):
                db["rows"]["Newsletter"].append([t, email, clean(p.get("page"), 120)])
                save(db)
            return {"ok": True}

        if action == "reset_request":
            email = clean(p.get("email"), 120).lower()
            if email in db["users"]:
                prev = db["resets"].get(email)
                if prev and prev.get("sent", "") > (dt.datetime.now() - dt.timedelta(seconds=60)).isoformat():
                    raise ApiError("A code was just sent — please wait a minute before asking again.")
                code = f"{secrets.randbelow(10 ** 6):06d}"
                db["resets"][email] = {"code": code, "tries": 0, "sent": dt.datetime.now().isoformat(),
                                       "expires": (dt.datetime.now() + dt.timedelta(minutes=15)).isoformat()}
                save(db)
                name = db["users"][email]["name"]
                threading.Thread(target=send_reset_email, args=(email, name, code), daemon=True).start()
            return {"ok": True, "message": "If that email has an account, a reset code has been sent."}

        if action == "reset_confirm":
            email = clean(p.get("email"), 120).lower()
            r = db["resets"].get(email)
            if not r or r["expires"] < dt.datetime.now().isoformat():
                raise ApiError("That code is invalid or has expired.")
            if not hmac.compare_digest(r["code"], clean(p.get("code"), 10)):
                r["tries"] = r.get("tries", 0) + 1
                if r["tries"] >= 5:  # stop guessing: 5 wrong tries burns the code
                    db["resets"].pop(email, None)
                save(db)
                raise ApiError("That code is invalid or has expired." + (" Request a new code." if r["tries"] >= 5 else ""))
            if len(clean(p.get("passHash"), 80)) != 64:
                raise ApiError("Invalid password.")
            u = db["users"][email]
            u["salt"] = secrets.token_hex(8)
            u["hash"] = salted(u["salt"], clean(p.get("passHash"), 80))
            db["resets"].pop(email, None)
            db["rows"]["Logins"].append([t, email, "password reset", dev, vid])
            token = new_session(db, email)
            save(db)
            return {"ok": True, "token": token, "user": public(u)}

        if action == "admin_export":
            if not hmac.compare_digest(clean(p.get("adminKey"), 100), admin_key()):
                raise ApiError("Wrong admin key.")
            return {"ok": True, "sheets": sheet_rows(db)}

    raise ApiError("Unknown action.")


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm", ".mjs": "text/javascript",
                      ".js": "text/javascript", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml"}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):
        if args and "/api" in str(args[0]):
            sys.stderr.write("  api %s\n" % (fmt % args))

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        if self.path.startswith("/assets/vendor/"):
            self.send_header("Cache-Control", "public, max-age=86400")
        else:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def blocked(self):
        path = urlparse(self.path).path.lower()
        return path.startswith(("/data", "/.git", "/server.py", "/backend/"))

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/api/excel":
            key = (parse_qs(u.query).get("key") or [""])[0]
            if not hmac.compare_digest(key, admin_key()) or not os.path.exists(XLSX):
                return self.send_error(403)
            with open(XLSX, "rb") as f:
                body = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            self.send_header("Content-Disposition", 'attachment; filename="MiThinkBot-Data.xlsx"')
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if u.path == "/api" and (parse_qs(u.query).get("action") or [""])[0] == "stats":
            with LOCK:
                body = json.dumps({"ok": True, "docs": docs_done(load())}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if self.blocked():
            return self.send_error(404)
        return super().do_GET()

    def do_HEAD(self):
        if self.blocked():
            return self.send_error(404)
        return super().do_HEAD()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_POST(self):
        if urlparse(self.path).path != "/api":
            return self.send_error(404)
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n > 200_000:
                raise ApiError("Request too large.")
            p = json.loads(self.rfile.read(n) or b"{}")
            out = handle(p)
        except ApiError as e:
            out = {"ok": False, "error": str(e)}
        except Exception as e:  # noqa
            out = {"ok": False, "error": "Server error: " + str(e)}
        body = json.dumps(out).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Server(ThreadingHTTPServer):
    request_queue_size = 256  # the test runner opens many pages at once
    daemon_threads = True


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=4431)
    ap.add_argument("--test-email", metavar="ADDRESS", help="send a sample reset email to ADDRESS and exit")
    a = ap.parse_args()
    if a.test_email:
        ok = send_reset_email(a.test_email, "MiThinkBot tester", "123456")
        sys.exit(0 if ok else 1)
    key = admin_key()
    with LOCK:
        db = load()
        save(db)
    print(f"MiThinkBot running at http://localhost:{a.port}/")
    print(f"  Excel data file : {XLSX}")
    print(f"  Admin page      : http://localhost:{a.port}/admin/   (admin key: {key})")
    mc = mail_config()
    print(f"  Reset emails    : {'sent from ' + mc['user'] if mc else 'NOT set up (codes print here) — needs data/mail.json'}")
    Server(("127.0.0.1", a.port), Handler).serve_forever()
