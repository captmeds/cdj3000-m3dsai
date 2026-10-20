from playwright.sync_api import sync_playwright
URL='http://localhost:8766/index.html'
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome') if name=='chromium' else p.webkit.launch()
    for w,h,mob in [(1440,900,False),(1024,768,False),(390,844,True)]:
      ctx=b.new_context(viewport={'width':w,'height':h}, has_touch=mob); pg=ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); pg.wait_for_timeout(1500)
      r={}
      btn=pg.locator('#help-menu-btn'); 
      if mob: btn.tap()
      else: btn.click()
      r['open']=pg.locator('#help-menu-list').is_visible()
      bb=pg.locator('#help-menu-list').bounding_box(); r['inView']=bb['x']>=0 and bb['x']+bb['width']<=w
      pg.screenshot(path=f'/workspace/cdj-mobile/menu-help-{name}-{w}.png', clip={'x':0,'y':0,'width':w,'height':min(h,320)})
      pg.mouse.click(w//2, h-200); r['outsideCloses']=not pg.locator('#help-menu-list').is_visible()
      btn.focus(); pg.keyboard.press('ArrowDown'); r['kbFocus']=pg.evaluate("document.activeElement.textContent")
      pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowDown'); r['kb4']=pg.evaluate("document.activeElement.textContent")
      pg.keyboard.press('Escape'); r['escCloses']=not pg.locator('#help-menu-list').is_visible() and pg.evaluate("document.activeElement.id")=='help-menu-btn'
      btn.click(); pg.locator('#keys-toggle').click(); r['helpSheet']=pg.evaluate("document.getElementById('help').classList.contains('open')"); pg.keyboard.press('Escape'); pg.wait_for_timeout(200); r['helpEsc']=not pg.evaluate("document.getElementById('help').classList.contains('open')")
      if not r['helpEsc']: pg.locator('#keys-close').click()
      btn.click(); pg.locator('.manual-btn').first.click(); pg.wait_for_timeout(300); r['manual']=pg.evaluate("document.getElementById('manual').classList.contains('open')"); pg.keyboard.press('Escape')
      btn.click(); pg.locator('#changelog-btn').click(); pg.wait_for_selector('.cl-entry'); r['changelog']=pg.locator('.cl-entry').count()
      pg.screenshot(path=f'/workspace/cdj-mobile/changelog-{name}-{w}.png'); pg.keyboard.press('Escape'); r['clClosed']=pg.locator('.changelog-modal').count()==0
      print(name,w,r,errs[:2]); ctx.close()
    b.close()
