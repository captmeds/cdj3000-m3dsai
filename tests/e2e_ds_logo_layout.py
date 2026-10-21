# Deck Society logo sits in the band between the header and the rig: fully inside the
# viewport, never intersecting any control, hidden (not squashed) when the band is too small.
# iPhone 390x844 / 430x932 (+ landscape), iPad 820x1180 / 1180x820, desktop 1440x900. Chromium + WebKit.
import os, sys
from playwright.sync_api import sync_playwright
URL = os.environ.get('APP_URL', 'http://localhost:8766/index.html'); fails = []
CTRL = "button, input, select, textarea, canvas, a, [role=button], [role=slider], .hw, .knob-dial, .rotary-dial, .slider, [data-control]"
JS = """(sel) => { const l = document.querySelector('.ds-logo'); if (!l || l.hidden) return {shown:false};
  const r = l.getBoundingClientRect(); const hits = [];
  for (const el of document.querySelectorAll(sel)) { if (el === l) continue; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    if (!b.width || !b.height || cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) hits.push((el.id || el.className || el.tagName).toString().slice(0,40)); }
  return {shown:true, r:[r.left,r.top,r.width,r.height], inView: r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight, hits: hits.slice(0,5), ratio: r.width/r.height}; }"""
SIZES = [(390, 844, True, 'iphone'), (430, 932, True, 'iphone-max'), (844, 390, True, 'iphone-land'), (820, 1180, True, 'ipad'), (1180, 820, True, 'ipad-land'), (1440, 900, False, 'desktop')]
os.makedirs('/workspace/cdj-mobile', exist_ok=True)
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome') if name == 'chromium' else p.webkit.launch()
    for w, h, mob, tag in SIZES:
      ctx = b.new_context(viewport={'width': w, 'height': h}, has_touch=mob, is_mobile=mob and name == 'chromium'); pg = ctx.new_page()
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig && window.__dsLogo'); pg.wait_for_timeout(1800)
      views = ['default'] + (['all'] if pg.locator('[data-view=all]').first.is_visible() else [])
      for v in views:
        if v == 'all': pg.locator('[data-view=all]').first.click(); pg.wait_for_timeout(900)
        res = pg.evaluate(JS, CTRL)
        if res['shown']:
          if res['hits']: fails.append((name, tag, v, 'overlaps', res['hits']))
          if not res['inView']: fails.append((name, tag, v, 'outside viewport', res['r']))
          import math; R = 7212/3065; t = math.radians(9); want = (R*math.cos(t)+math.sin(t)) / (R*math.sin(t)+math.cos(t))  # rotated -9deg box
          if abs(res['ratio'] - want) > 0.05: fails.append((name, tag, v, 'squashed or not tilted', res['ratio']))
          if pg.evaluate("getComputedStyle(document.querySelector('.ds-logo')).transform") in ('none', ''): fails.append((name, tag, v, 'not rotated'))
        print(name, tag, v, res, flush=True)
        pg.screenshot(path=f'/workspace/cdj-mobile/wallpaper-decksociety-logo-{name}-{tag}-{v}.png')
        if name == 'webkit' and tag == 'iphone' and v == 'default': pg.screenshot(path='/workspace/cdj-mobile/logo-tilt-webkit-iphone.png')
      ctx.close()
    b.close()
print('FAILS', fails); sys.exit(1 if fails else 0)
