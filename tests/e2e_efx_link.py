from browser_support import CHROME, TEST_WORKSPACE
# EFX-1000 extras: the UTILITY item opens the MIDI THRU / FADER FX dialog; Chromium lists
# Web MIDI outputs and THRU echoes input unchanged; WebKit (Safari) says "unsupported".
# The fader effect is off by default; once on, a DJM-A9 fader drives the jog break / DEPTH.
import os, sys
from playwright.sync_api import sync_playwright
URL = os.environ.get('APP_URL', 'http://localhost:8766/index.html'); fails = []
OUT = f'{TEST_WORKSPACE}/cdj-mobile'; os.makedirs(OUT, exist_ok=True)
def check(ok, what):
  if not ok: fails.append(what)
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path=CHROME, args=['--autoplay-policy=no-user-gesture-required']) if name == 'chromium' else p.webkit.launch()
    for w, h, mob, tag in [(1440, 900, False, 'desktop'), (390, 844, True, 'iphone'), (430, 932, True, 'iphone-max'), (844, 390, True, 'iphone-land'), (820, 1180, True, 'ipad'), (1180, 820, True, 'ipad-land')]:
      ctx = b.new_context(viewport={'width': w, 'height': h}, is_mobile=mob and name == 'chromium', has_touch=mob, device_scale_factor=2 if mob else 1)
      if name == 'chromium': ctx.grant_permissions(['midi'])
      pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.efx && window.__cdj.efxLink'); pg.wait_for_timeout(800)
      st = pg.evaluate("__cdj.efx.state()")
      check(st['faderFx'] is False and st['midiThru'] is False, f'{name} {tag} defaults {st}')
      pg.evaluate("__cdj.mixerPanel.runUtilityAction('efxLink')")
      pg.wait_for_selector('.efx-link-dialog[data-thru]', timeout=8000)
      bounds=pg.locator('.efx-link-dialog').bounding_box()
      check(bounds['x']>=0 and bounds['y']>=0 and bounds['x']+bounds['width']<=w+1 and bounds['y']+bounds['height']<=h+1, f'{name} {tag} dialog bounds {bounds}')
      thru = pg.evaluate("document.querySelector('.efx-link-dialog').dataset.thru")
      txt = pg.inner_text('.efx-link-dialog')
      if name == 'webkit':
        check(thru == 'unsupported' and 'unsupported' in txt, f'{name} {tag} Safari note {thru} {txt[:120]}')
      else:
        check(thru == 'supported' and pg.locator('.efx-link-dialog select').first.is_enabled(), f'{name} {tag} port picker {thru}')
        echo = pg.evaluate("""(()=>{const sent=[]; const out={name:'Test Out',send:(d)=>sent.push([...d])};
          __cdj.efxLink.access={outputs:new Map([['o',out]])}; __cdj.efx.setMidiThru(true); __cdj.efx.setMidiThruPort('Test Out');
          __cdj.efxLink.thru(new Uint8Array([0x90,60,100])); __cdj.efxLink.thru(new Uint8Array([0xf8]));
          __cdj.efx.setMidiThru(false); __cdj.efxLink.thru(new Uint8Array([0x80,60,0])); return sent;})()""")
        check(echo == [[0x90, 60, 100], [0xf8]], f'{name} {tag} THRU echo {echo}')
      pg.screenshot(path=f'{OUT}/efx-link-{name}-{tag}.png')
      done=pg.locator('.efx-link-dialog button', has_text='DONE'); done.scroll_into_view_if_needed(); bb=done.bounding_box(); x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
      if mob: pg.touchscreen.tap(x,y)
      else: pg.mouse.move(x,y); pg.mouse.down(); pg.wait_for_timeout(120); pg.mouse.up()
      # Fader effect through the live frame loop.
      pg.evaluate("__cdj.powerOn && __cdj.powerOn()"); pg.wait_for_function('window.__cdj.engine.efx', timeout=15000)
      r = pg.evaluate("""(async()=>{const u=__cdj.efx, m=__cdj.rig.mixer, wait=(t)=>new Promise(r=>setTimeout(()=>requestAnimationFrame(()=>requestAnimationFrame(r)),t));
        m.insert.sendChannel='CH1'; m.channels[0].fader=0.5; await wait(300); const off=u.jog;
        u.setFaderFx(true); await wait(300); const on=u.jog, jogOn=u.jogOn;
        m.channels[0].fader=1; await wait(300); const up=u.jogOn;
        u.setFaderTarget('DEPTH'); m.channels[0].fader=0.3; await wait(300); const depth=u.depth;
        u.setFaderSource('CROSSFADER'); m.crossfader=1; await wait(300); const xf=u.depth; u.setFaderFx(false);
        return {off,on,jogOn,up,depth,xf};})()""")
      check(r['off'] == 1080 and r['on'] == 1620 and r['jogOn'] and not r['up'] and abs(r['depth'] - 0.3) < 1e-6 and r['xf'] == 1, f'{name} {tag} fader fx {r}')
      check(not errs, f'{name} {tag} errors {errs}')
      ctx.close()
    b.close()
print('FAILS', len(fails)); [print(' -', f) for f in fails]

sys.exit(1 if fails else 0)
