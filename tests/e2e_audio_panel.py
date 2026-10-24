from navigation_support import open_navigation
from browser_support import CHROME, TEST_WORKSPACE, APP_URL
from playwright.sync_api import sync_playwright
import fixture_tracks
URL=APP_URL
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path=CHROME, args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
    for w,h,mob in [(1440,900,False),(390,844,True)]:
      ctx=b.new_context(viewport={'width':w,'height':h}, has_touch=mob); pg=ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.mouse.click(5,500); pg.wait_for_timeout(2500)
      open_navigation(pg,pg.locator('#audio-toggle')).click(); pg.wait_for_selector('.audio-panel'); pg.wait_for_timeout(1800)
      info=pg.evaluate("""(()=>{const b=document.querySelector('.audio-panel'); const q=k=>b.querySelector(`[data-k="${k}"]`); return {note:q('note').hidden?'':q('note').textContent.slice(0,70), masterOpts:q('master').options.length, masterDisabled:q('master').disabled, phonesDisabled:q('phones').disabled};})()""")
      pg.locator('.audio-panel [data-k="testMaster"]').click(); t1=pg.evaluate("window.__cdj.engine.lastTestTone")
      pg.locator('.audio-panel [data-k="testPhones"]').click(); t2=pg.evaluate("window.__cdj.engine.lastTestTone")
      pg.locator('.audio-panel [data-k="mix"]').fill('0.4'); pg.locator('.audio-panel [data-k="split"]').check()
      pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/audio-{name}-{w}.png')
      st=pg.evaluate("[window.__cdj.rig.mixer.headphones.A.mix, window.__cdj.rig.mixer.headphones.A.monoSplit, localStorage.getItem('cdj:audioConfig')]")
      pg.reload(); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.evaluate("window.__cdj.powerOn()"); pg.wait_for_timeout(1500)
      after=pg.evaluate("[window.__cdj.rig.mixer.headphones.A.mix, window.__cdj.rig.mixer.headphones.A.monoSplit]")
      print(name,w,info,'tones',t1,t2,'set',st,'after reload',after,'errors',errs[:2]); ctx.close()
    b.close()
