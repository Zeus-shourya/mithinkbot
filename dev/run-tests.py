"""Runs dev/backtest.html in several Edge windows at the same time.   py dev/run-tests.py [lanes]
   Needs the local server (py server.py) and: pip install playwright"""
import asyncio
import sys
import time

from playwright.async_api import async_playwright

N = int(sys.argv[1]) if len(sys.argv) > 1 else 5
T0 = time.time()
URL = "http://localhost:4431/dev/backtest.html"


async def lane(browser, query, name):
    ctx = await browser.new_context(viewport={"width": 1300, "height": 900}, service_workers="block")
    page = await ctx.new_page()
    await page.goto(URL + query)
    await page.evaluate("() => { runAll(); }")
    try:
        await page.wait_for_function("window.__done === true", timeout=400000)
    except Exception:
        print("lane", name, "didn't finish")
    res = await page.evaluate("R.map(r => [r.name, r.status, r.ms, r.detail.slice(0, 500)])")
    await ctx.close()
    print(f"  lane {name}: {sum(r[1] == 'pass' for r in res)}/{len(res)} at {time.time() - T0:.0f} s", flush=True)
    return res


async def main():
    t0 = time.time()
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="msedge")
        out = [r for part in await asyncio.gather(*(lane(b, f"?only=All pages {k} of", f"pages {k}") for k in (1, 2, 3, 4)), lane(b, "?only=Exam pictures", "exams"), *(lane(b, f"?lane={i + 1}/{N}", i + 1) for i in range(N))) for r in part]
        out += await lane(b, "?only=live counter", "counter")  # counts runs, so it must run alone
        await b.close()
    bad = [r for r in out if r[1] != "pass"]
    print(f"{len(out) - len(bad)}/{len(out)} passed in {time.time() - t0:.0f} s; slowest:", [(r[0][:40], round(r[2] / 1000)) for r in sorted(out, key=lambda r: -r[2])[:3]])
    for r in bad:
        print("FAIL", r[0], "::", r[3])
    sys.exit(1 if bad else 0)

asyncio.run(main())
