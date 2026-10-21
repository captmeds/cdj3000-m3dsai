from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# BEAT SYNC precision regression: renders the real rig offline (src/dev/sync-probe.js) and
# fails if any scenario's phase error exceeds 2 ms or drift exceeds 1 ms (60 s each, Chromium + WebKit).
import json, os, sys, time
from playwright.sync_api import sync_playwright
import fixture_tracks
HERE = os.path.dirname(os.path.abspath(__file__))
ONLY = ["base 128/125", "174/172", "half 174", "fractional", "master A jog", "B hot cue jump (Q off)", "B 4-beat"]
bad = []
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name == 'chromium' else p.webkit.launch()
    for n in ONLY:
      started=time.monotonic()
      pg = b.new_page(); pg.set_default_timeout(60000); pg.set_default_navigation_timeout(30000); pg.goto(APP_URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg)
      r = pg.evaluate(f"window.__SECS=70; window.__ONLY={json.dumps([n])};" + open(os.path.join(HERE, 'sync_suite.js')).read())
      for k, v in r.items():
        ok = v and abs(v['maxAbsMs']) < 2 and abs(v['driftOverRunMs']) < 1
        print(name, k, {x: v.get(x) for x in ('meanMs', 'maxAbsMs', 'driftOverRunMs')} if v else v, 'OK' if ok else 'FAIL', flush=True)
        if not ok: bad.append((name, k))
      pg.evaluate("async()=>{const c=window.__cdj?.engine?.ctx;if(c&&c.state!=='closed')await c.close()}")
      pg.close(); print(name, n, 'scenario + teardown seconds', round(time.monotonic()-started,2), flush=True)
    started=time.monotonic(); b.close(); print(name, 'browser closed seconds',round(time.monotonic()-started,2),flush=True)
sys.exit(1 if bad else 0)
