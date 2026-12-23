"""Known attacks on old SheetJS versions must not work.   py -X utf8 dev/test-xlsx-safe.py   (server on 4431)"""
import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); g = b.new_context(service_workers="block").new_page(); g.goto("http://localhost:4431/excel-to-csv/"); g.wait_for_timeout(500)
    r = g.evaluate("""async () => { await YP.loadScript(YP.root + 'assets/vendor/xlsx-0.20.3.full.min.js'); const X = XLSX, out = { version: X.version };
      // CVE-2023-30533: a comment or sheet aimed at "__proto__" could change every object in the page
      const wb = X.utils.book_new(), ws = X.utils.aoa_to_sheet([['a', 1], ['b', 2]]); X.utils.book_append_sheet(wb, ws, 'S'); ws.A1.c = [{ a: 'x', t: 'note' }]; let u = X.write(wb, { type: 'array', bookType: 'xlsx' });
      const JS = await YP.lib.jszip(), z = await JS.loadAsync(u); for (const n of Object.keys(z.files).filter((n) => /comments/.test(n))) z.file(n, (await z.file(n).async('string')).replace('ref="A1"', 'ref="__proto__"')); u = await z.generateAsync({ type: 'uint8array' });
      const back = X.read(u, { type: 'array' }); out.polluted = ({}).c !== undefined || ({}).t !== undefined || Object.keys(Object.prototype).length; out.rows = X.utils.sheet_to_json(back.Sheets.S, { header: 1 });
      // CVE-2024-22363: a crafted text could freeze the page
      const t = performance.now(); try { X.read('<table>' + '<'.repeat(60000), { type: 'string' }); } catch (e) {} try { X.read('<!--'.repeat(30000), { type: 'string' }); } catch (e) {} out.ms = Math.round(performance.now() - t); return out; }""")
    b.close()
good = r["version"] == "0.20.3" and not r["polluted"] and r["rows"] == [["a", 1], ["b", 2]] and r["ms"] < 3000
print("PASS" if good else "FAIL", r); sys.exit(not good)
