from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# Plain dark startup; Deck Society is opt-in and saved choices survive reload.
import os, sys
from playwright.sync_api import sync_playwright
URL = os.environ.get('APP_URL', APP_URL); fails = []
SIZES = [(390, 844, True), (430, 932, True), (844, 390, True), (820, 1180, True), (1180, 820, True), (1440, 900, False)]
def press(pg, selector, touch):
  loc = pg.locator(selector); loc.scroll_into_view_if_needed(); r = loc.bounding_box()
  x, y = r['x'] + r['width']/2, r['y'] + r['height']/2
  if touch:
    pg.touchscreen.tap(x, y)
  else:
    pg.mouse.move(x, y); pg.mouse.down(); pg.wait_for_timeout(120); pg.mouse.up()
def ready(pg):
  pg.wait_for_function('window.__cdj && window.__cdj.rig && window.__dsLogo')
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name == 'chromium' else p.webkit.launch()
    for w, h, mob in SIZES:
      ctx = b.new_context(viewport={'width': w, 'height': h}, has_touch=mob)
      pg = ctx.new_page(); errs = []; reqs = []
      pg.on('pageerror', lambda e: errs.append(str(e)))
      pg.on('request', lambda r: reqs.append(r.url))
      pg.goto(URL); ready(pg)
      state = pg.evaluate("({off: document.documentElement.classList.contains('wallpaper-off'), logoHidden: document.querySelector('.ds-logo').hidden})")
      if not state['off'] or not state['logoHidden']: fails.append((name, w, 'default not plain', state))
      if any('ds-tile' in u or 'wall-decksociety-' in u for u in reqs): fails.append((name, w, 'default requested logo'))
      pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/wallpaper-plain-{name}-{w}.png')
      press(pg, '#help-menu-btn', mob); press(pg, '#wallpaper-btn', mob)
      pg.wait_for_selector('.wall-picker')
      if pg.get_attribute('.wp-opt[data-k=none]', 'aria-checked') != 'true': fails.append((name, w, 'plain not selected'))
      press(pg, '.wp-opt[data-k=decksociety]', mob)
      pg.wait_for_function("document.documentElement.classList.contains('wallpaper-ds') && !document.querySelector('.ds-logo').hidden")
      pg.reload(); ready(pg)
      if not pg.evaluate("document.documentElement.classList.contains('wallpaper-ds') && !document.querySelector('.ds-logo').hidden"): fails.append((name, w, 'explicit Deck Society lost'))
      press(pg, '#help-menu-btn', mob); press(pg, '#wallpaper-btn', mob)
      press(pg, '.wp-opt[data-k=astro]', mob)
      pg.reload(); ready(pg)
      if 'wall-astro' not in pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--wall-img')"): fails.append((name, w, 'saved choice lost'))
      if errs: fails.append((name, w, 'page errors', errs[:2]))
      print(name, w, h, 'done', flush=True); ctx.close()
    b.close()
print('FAILS', fails); sys.exit(1 if fails else 0)
