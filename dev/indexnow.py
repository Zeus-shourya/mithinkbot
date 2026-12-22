"""Tells Bing, Yandex and other IndexNow search engines about pages changed on a date (default: today).
   py dev/indexnow.py [YYYY-MM-DD]      Run after the site is live. Google doesn't use IndexNow."""
import datetime
import glob
import json
import os
import re
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
key = next(os.path.basename(f)[:-4] for f in glob.glob(os.path.join(ROOT, "*.txt")) if re.fullmatch(r"[0-9a-f]{32}", os.path.basename(f)[:-4]))
day = sys.argv[1] if len(sys.argv) > 1 else datetime.date.today().isoformat()
sm = open(os.path.join(ROOT, "sitemap.xml"), encoding="utf8").read()
urls = [u for u, d in re.findall(r"<loc>(.*?)</loc><lastmod>(.*?)</lastmod>", sm) if d >= day]
if not urls:
    sys.exit("nothing changed since " + day)
body = json.dumps({"host": "mithinkbot.com", "key": key, "keyLocation": f"https://mithinkbot.com/{key}.txt", "urlList": urls}).encode()
r = urllib.request.urlopen(urllib.request.Request("https://api.indexnow.org/indexnow", body, {"Content-Type": "application/json; charset=utf-8"}), timeout=30)
print(len(urls), "addresses sent, answer", r.status)
