# Deck Society is the default wallpaper (new / never-picked users), a saved choice is kept,
# the picker lists it, and portrait phones get the portrait asset. Chromium + WebKit.
import os, sys
from playwright.sync_api import sync_playwright
URL = os.environ.get('APP_URL', 'http://localhost:8766/index.html'); fails = []
os.makedirs('/workspace/cdj-mobile', exist_ok=True)
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome') if name == 'chromium' else p.webkit.launch()
    for w, h, mob in [(1440, 900, False), (390, 844, True)]:
      ctx = b.new_context(viewport={'width': w, 'height': h}, has_touch=mob); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); pg.wait_for_timeout(1500)
      img = pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--wall-img')")
      want = 'wall-decksociety-portrait' if mob else 'wall-decksociety-1920'
      if want not in img: fails.append((name, w, 'default not decksociety', img[:120]))
      ok = pg.evaluate("fetch(getComputedStyle(document.documentElement).getPropertyValue('--wall-img').match(/url\\(\"([^\"]+\\.jpg)/)[1]).then(r=>r.status)")
      if ok != 200: fails.append((name, w, 'asset status', ok))
      pg.screenshot(path=f'/workspace/cdj-mobile/wallpaper-decksociety-{name}-{w}.png')
      pg.locator('#help-menu-btn').click(); pg.locator('#wallpaper-btn').click(); pg.wait_for_selector('.wall-picker')
      lab = pg.inner_text('.wp-opt[data-k=decksociety]')
      if 'Deck Society' not in lab: fails.append((name, w, 'picker label', lab))
      if pg.get_attribute('.wp-opt[data-k=decksociety]', 'aria-checked') != 'true': fails.append((name, w, 'not marked current'))
      pg.locator('.wp-opt[data-k=astro]').click(); pg.wait_for_timeout(300)
      pg.reload(); pg.wait_for_function('window.__cdj && window.__cdj.rig'); pg.wait_for_timeout(800)
      if 'wall-astro' not in pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--wall-img')"): fails.append((name, w, 'saved choice lost'))
      if errs: fails.append((name, w, 'page errors', errs[:2]))
      print(name, w, 'done', flush=True); ctx.close()
    b.close()
print('FAILS', fails); sys.exit(1 if fails else 0)
