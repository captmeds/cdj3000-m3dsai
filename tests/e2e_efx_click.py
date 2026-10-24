from navigation_support import open_navigation
from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# EFX-1000 click-through with REAL input: mouse down, a held moment (frames pass, as with a
# hand on a mouse or trackpad), up at the element's on-screen centre; on phones a touch
# held the same way. No dispatchEvent. Regression for v0.0.76: every frame the panel set
# its LEDs from the model, which reset the button's press state between down and up, so
# 1/8..8/1 (and every button whose lamp was off) did nothing. Also checks nothing covers
# the controls (the fixed footer, the header) at the default fit, the FX view preset, a
# trackpad (ctrl+wheel) zoom, a drag pan and a wheel scroll. Chromium + WebKit.
import os, re, sys
from playwright.sync_api import sync_playwright
URL = os.environ.get('APP_URL', APP_URL); fails = []; OUT = f'{TEST_WORKSPACE}/cdj-mobile'; os.makedirs(OUT, exist_ok=True)
def check(ok, what):
  if not ok: fails.append(what)
BEATS = ['1/8', '1/4', '1/2', '3/4', '1/1', '2/1', '4/1', '8/1']
# (selector, label, JS reading the model, value expected afterwards or None = "changed")
def cases():
  c = [('.efx-beatbtn', b, 'u.state().beat', b) for b in BEATS[::-1]] + [('.efx-beatbtn', '1/8', 'u.state().beat', '1/8')]
  c += [('.efx-beat .efx-fx', n, 'u.beatEffect', n) for n in ['ECHO', 'PITCH ECHO', 'TRANS', 'FLANGER', 'FILTER', 'PHASER', 'DELAY']]
  c += [('.efx-jog .efx-fx', n, 'u.jogEffect', n) for n in ['VOCODER', 'JET', 'PHASE SHIFTER', 'WAH']]
  c += [('.efx-band', n, f"u.bands['{n}']", None) for n in ['LOW', 'MID', 'HI']]
  c += [('.efx-bypass', 'B', 'u.bypass', True), ('.efx-bypass', 'B', 'u.bypass', False), ('.efx-link', 'L', 'u.linkMode', None)]
  return c
READ = "(e)=>{const u=__cdj.efx; return String(eval(e))}"
def run(pg, name, tag, touch, cdp, shots):
  done = 0
  for sel, lab, expr, want in cases():
    loc = pg.locator(sel, has_text=re.compile('^\\s*' + re.escape(lab) + '\\s*$')).first
    if loc.count() == 0: check(False, f'{name} {tag} missing {sel} {lab}'); continue
    bb = loc.bounding_box(); x, y = bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2
    vw = pg.viewport_size
    if not (0 < x < vw['width'] and 0 < y < vw['height']): continue  # off screen in this framing
    hit = pg.evaluate("([x,y,s,l])=>{const t=document.elementFromPoint(x,y); const b=t&&t.closest('button'); return b&&b.matches(s)&&b.textContent.trim()===l ? 'ok' : (t?String(t.className||t.tagName).slice(0,40):'none')}", [x, y, sel, lab])
    if hit != 'ok' and ('panned' in tag or 'scrolled' in tag or 'zoom' in tag) and pg.evaluate("([x,y])=>!!document.elementFromPoint(x,y)?.closest('.app-header')", [x, y]):
      continue  # the user moved this part of the rig under the header bar
    if hit != 'ok':
      check(False, f'{name} {tag} {lab} covered by {hit}'); continue
    before = pg.evaluate(READ, expr)
    if touch and cdp:
      cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); pg.wait_for_timeout(120)
      cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    elif touch: pg.touchscreen.tap(x, y)
    else:
      pg.mouse.move(x, y); pg.mouse.down(); pg.wait_for_timeout(120); pg.mouse.up()
    pg.wait_for_timeout(30)
    after = pg.evaluate(READ, expr)
    ok = (after != before) if want is None else (after == (str(want).lower() if isinstance(want, bool) else str(want)))
    check(ok, f'{name} {tag} {lab}: {before} -> {after} (want {want})'); done += 1
  check(done >= 6, f'{name} {tag} only {done} controls on screen')
  return done
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name == 'chromium' else p.webkit.launch()
    for w, h, mob, tag in [(1440, 900, False, 'desktop'), (1280, 720, False, 'desktop-720'), (1920, 1080, False, 'desktop-1080'), (1512, 862, False, 'macbook'), (390, 844, True, 'iphone'), (430, 932, True, 'iphone-max'), (844, 390, True, 'iphone-land'), (820, 1180, True, 'ipad'), (1180, 820, True, 'ipad-land')]:
      ctx = b.new_context(viewport={'width': w, 'height': h}, is_mobile=mob and name == 'chromium', has_touch=mob, device_scale_factor=2 if mob else 1)
      pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
      cdp = ctx.new_cdp_session(pg) if (mob and name == 'chromium') else None
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.efxPanel'); pg.wait_for_timeout(1200)
      counts = {}
      if not mob:
        # Full Rig now uses width-sized hardware in a real vertical scroll area.
        pg.locator('.efx1000').scroll_into_view_if_needed(); pg.wait_for_timeout(300)
        counts['scrolled-rig'] = run(pg, name, tag + ' scrolled rig', mob, cdp, False)
      sw = open_navigation(pg,'.view-switch [data-view="efx"]')
      assert sw.is_visible(), 'Equipment disclosure must expose the FX view'
      (sw.tap() if mob else sw.click()); pg.wait_for_timeout(900)
      counts['fx-view'] = run(pg, name, tag + ' FX view', mob, cdp, True)
      pg.screenshot(path=f'{OUT}/efx-click-{name}-{tag}.png')
      if not mob:
        # Individual hardware views retain pinch/drag zoom; Full Rig uses scrolling.
        open_navigation(pg,pg.locator('.view-switch [data-view="efx"]')).click(); pg.wait_for_timeout(900)
        fx = pg.locator('.efx1000').bounding_box(); cx, cy = fx['x'] + fx['width'] / 2, fx['y'] + fx['height'] / 2
        pg.mouse.move(cx, cy); pg.keyboard.down('Control'); pg.mouse.wheel(0, -100); pg.keyboard.up('Control'); pg.wait_for_timeout(500)
        counts['pinch-zoom'] = run(pg, name, tag + ' ctrl-wheel zoom', False, None, False)
        pg.mouse.move(6, h // 2); pg.mouse.down(); pg.mouse.move(40, h // 2 + 20, steps=4); pg.mouse.up(); pg.wait_for_timeout(400)
        counts['panned'] = run(pg, name, tag + ' panned', False, None, False)
        pg.mouse.move(cx, cy); pg.mouse.wheel(0, 60); pg.wait_for_timeout(400)
        counts['scrolled'] = run(pg, name, tag + ' wheel-scrolled', False, None, False)
      # Lit lamps after a run of real presses: 1/8 selected, its lamp on, the others off.
      lamps = pg.evaluate("[...document.querySelectorAll('.efx-beatbtn')].map(b=>b.classList.contains('on')?1:0)")
      check(lamps == [1, 0, 0, 0, 0, 0, 0, 0], f'{name} {tag} beat lamps {lamps}')
      pg.locator('.efx1000').screenshot(path=f'{OUT}/efx-click-unit-{name}-{tag}.png')
      # Native keyboard activation follows the same model action exactly once.
      key = pg.locator('.efx-beatbtn', has_text=re.compile('^\\s*1/4\\s*$')).first
      key.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(50)
      check(pg.evaluate('__cdj.efx.state().beat') == '1/4', f'{name} {tag} keyboard Enter')
      print(name, tag, counts, flush=True)
      check(not errs, f'{name} {tag} errors {errs}')
      pg.evaluate('async()=>{__cdj.rig.stopAll();if(__cdj.engine.ctx?.state==="running")await __cdj.engine.ctx.suspend();}')
      ctx.close()
    b.close()
print('FAILS', len(fails)); [print(' -', f) for f in fails]

sys.exit(1 if fails else 0)
