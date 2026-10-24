from navigation_support import open_navigation
from browser_support import CHROME, TEST_WORKSPACE, APP_URL
from playwright.sync_api import sync_playwright
import fixture_tracks
URL=APP_URL
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path=CHROME, args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
    for w in (1440, 390):
      pg=b.new_page(viewport={'width':w,'height':900}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.evaluate("window.__cdj.powerOn()"); pg.wait_for_timeout(1500)
      open_navigation(pg,pg.locator('#audio-toggle')).click(); pg.wait_for_selector('.audio-panel')
      pg.locator('.ap-lat summary').click()
      r={}
      r['info']=pg.locator('[data-k=latInfo]').inner_text()[:80]
      pg.locator('[data-k=lat]').fill('150'); r['val']=pg.locator('[data-k=latVal]').inner_text()
      pg.wait_for_timeout(200); r['delayOff']=pg.evaluate("window.__cdj.engine.masterDelay.delayTime.value")
      pg.locator('[data-k=delayMaster]').check(); pg.wait_for_timeout(300); r['delayOn']=round(pg.evaluate("window.__cdj.engine.masterDelay.delayTime.value"),3)
      pg.locator('[data-k=latAuto]').click(); r['auto']=pg.locator('[data-k=latVal]').inner_text()
      pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/audio-latency-{name}-{w}.png')
      pg.locator('[data-k=lat]').fill('120'); pg.reload(); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.evaluate("window.__cdj.powerOn()"); pg.wait_for_timeout(1500)
      pg.evaluate("window.__cdjAudioPanel && window.__cdjAudioPanel.restore()"); pg.wait_for_timeout(300)
      r['restored']=round(pg.evaluate("window.__cdj.engine.masterDelay.delayTime.value"),3); r['cfg']=pg.evaluate("localStorage.getItem('cdj:audioConfig')")
      print(name, w, r, errs[:2]); pg.close()
    b.close()
