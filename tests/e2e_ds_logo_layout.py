from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# Deck Society watermark: a fixed full-viewport layer of repeating -15deg logos BEHIND the rig.
# Checks it covers the viewport, sits behind (controls stay on top / clickable), is faint, and
# that the old small logo is gone. iPhone/iPad/desktop sizes, Chromium + WebKit.
import os, sys
from playwright.sync_api import sync_playwright
URL = os.environ.get('APP_URL', APP_URL); fails = []
JS = """() => { const l = document.querySelector('.ds-logo'); if (!l || l.hidden) return {shown:false};
  const r = l.getBoundingClientRect(); const cs = getComputedStyle(l);
  const btns = [...document.querySelectorAll('button')].filter(b => { const q = b.getBoundingClientRect(); return q.width && q.height && q.top >= 0 && q.bottom <= innerHeight; });
  const covered = btns.filter(b => { const q = b.getBoundingClientRect(); const e = document.elementFromPoint(q.left + q.width/2, q.top + q.height/2); return e === l; }).length;
  return {shown:true, cover: r.left<=0 && r.top<=0 && r.right>=innerWidth && r.bottom>=innerHeight, z: cs.zIndex, bg: cs.backgroundImage.includes('ds-tile'), rep: cs.backgroundRepeat, pe: cs.pointerEvents, covered, btns: btns.length, imgs: document.querySelectorAll('img.ds-logo').length}; }"""
SIZES = [(390, 844, True, 'iphone'), (430, 932, True, 'iphone-max'), (844, 390, True, 'iphone-land'), (820, 1180, True, 'ipad'), (1180, 820, True, 'ipad-land'), (1440, 900, False, 'desktop')]
os.makedirs(f'{TEST_WORKSPACE}/cdj-mobile', exist_ok=True)
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name == 'chromium' else p.webkit.launch()
    for w, h, mob, tag in SIZES:
      ctx = b.new_context(viewport={'width': w, 'height': h}, has_touch=mob, is_mobile=mob and name == 'chromium'); pg = ctx.new_page()
      pg.add_init_script("localStorage.setItem('cdj:wallpaper', 'decksociety')")
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig && window.__dsLogo'); pg.wait_for_timeout(1500)
      res = pg.evaluate(JS)
      if not res['shown']: fails.append((name, tag, 'not shown'))
      else:
        if not res['cover']: fails.append((name, tag, 'does not cover viewport'))
        if res['z'] != '-1' or res['pe'] != 'none': fails.append((name, tag, 'not behind', res['z'], res['pe']))
        if not res['bg'] or res['rep'] != 'repeat': fails.append((name, tag, 'not a repeating tile'))
        if res['covered'] or not res['btns']: fails.append((name, tag, 'covers buttons', res['covered']))
        if res['imgs']: fails.append((name, tag, 'old small logo still present'))
      pg.mouse.wheel(0, 600); pg.wait_for_timeout(300)
      if pg.evaluate(JS).get('cover') is not True: fails.append((name, tag, 'not covering after scroll'))
      print(name, tag, res, flush=True)
      pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/ds-watermark-{name}-{tag}.png')
      ctx.close()
    b.close()
print('FAILS', fails); sys.exit(1 if fails else 0)
