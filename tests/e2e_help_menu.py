from browser_support import CHROME, TEST_WORKSPACE, APP_URL
from playwright.sync_api import sync_playwright
import fixture_tracks
URL=APP_URL
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
    for w,h,mob in [(1440,900,False),(1024,768,False),(390,844,True)]:
      ctx=b.new_context(viewport={'width':w,'height':h}, has_touch=mob); pg=ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.wait_for_timeout(1500)
      r={}
      btn=pg.locator('#help-menu-btn'); 
      if mob: btn.tap()
      else: btn.click()
      r['open']=pg.locator('#help-menu-list').is_visible()
      bb=pg.locator('#help-menu-list').bounding_box(); r['inView']=bb is not None and bb['x']>=0 and bb['y']>=0 and bb['x']+bb['width']<=w and bb['y']+bb['height']<=h
      pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/menu-help-{name}-{w}.png', clip={'x':0,'y':0,'width':w,'height':min(h,320)})
      pg.mouse.click(w//2, h-200); r['outsideCloses']=not pg.locator('#help-menu-list').is_visible()
      btn.focus(); pg.keyboard.press('ArrowDown'); r['kbFocus']=pg.evaluate("document.activeElement.textContent")
      pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowDown'); r['kb4']=pg.evaluate("document.activeElement.textContent")
      pg.keyboard.press('Escape'); r['escCloses']=not pg.locator('#help-menu-list').is_visible() and pg.evaluate("document.activeElement.id")=='help-menu-btn'
      btn.click(); pg.locator('#keys-toggle').click(); r['helpSheet']=pg.evaluate("document.getElementById('help').classList.contains('open')"); pg.keyboard.press('Escape'); pg.wait_for_timeout(200); r['helpEsc']=not pg.evaluate("document.getElementById('help').classList.contains('open')")
      if not r['helpEsc']: pg.locator('#keys-close').click()
      hrefs=pg.eval_on_selector_all('.manual-link', "els=>els.map(e=>e.href+'|'+e.target)"); r['manual']=len(hrefs)==2 and all(h.startswith('https://support.alphatheta.com/') and h.endswith('|_blank') for h in hrefs)
      btn.click(); pg.locator('#about-btn').click(); pg.wait_for_selector('.about-modal'); t=pg.inner_text('.about-modal'); r['about']=('PRODJ3000 is an independent M3DS AI product' in t) and pg.get_attribute('#about-notices','href')=='/THIRD-PARTY-NOTICES.md'; r['ownership']=pg.locator('.about-ownership').is_visible() and 'proprietary to M3DS AI' in pg.locator('.about-ownership').inner_text(); r['vendorRights']=pg.locator('.about-vendors').is_visible() and 'respective authors' in pg.locator('.about-vendors').inner_text(); pg.keyboard.press('Escape'); r['aboutClosed']=pg.locator('.about-modal').count()==0
      pg.locator('footer .workspace-legal > summary').click()
      r['footer']='PRODJ3000 is an independent M3DS AI product' in pg.inner_text('footer') and 'PRODJ3000' in pg.title()
      btn.click(); pg.locator('#changelog-btn').click(); pg.wait_for_selector('.cl-entry'); r['changelog']=pg.locator('.cl-entry').count()
      pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/changelog-{name}-{w}.png'); pg.keyboard.press('Escape'); r['clClosed']=pg.locator('.changelog-modal').count()==0
      print(name,w,r,errs[:2])
      assert all(r[key] for key in ['open','inView','outsideCloses','escCloses','helpSheet','helpEsc','manual','about','ownership','vendorRights','aboutClosed','footer','clClosed']),(name,w,h,r)
      assert r['kbFocus']=='Headphone setup' and r['kb4']=='DJM-A9 Manual ↗',(name,w,h,r)
      assert r['changelog']>0 and not errs,(name,w,h,r,errs)
      ctx.close()
    b.close()
