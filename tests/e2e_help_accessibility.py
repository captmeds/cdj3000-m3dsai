"""Help focus/Escape and product disclosure remain accessible on narrow viewports."""
from browser_support import APP_URL,CHROME
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for width,height in [(1440,900),(1024,768),(390,844)]:
   page=browser.new_page(viewport={'width':width,'height':height},has_touch=True);page.goto(APP_URL);page.wait_for_function('window.__cdj?.samplerRack')
   def press(selector):
    node=page.locator(selector);node.scroll_into_view_if_needed();r=node.bounding_box();x,y=r['x']+r['width']/2,r['y']+r['height']/2
    if width<600:page.touchscreen.tap(x,y)
    else:page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(110);page.mouse.up()
   press('#help-menu-btn');press('#keys-toggle')
   assert page.evaluate('document.querySelector("#help").classList.contains("open") && document.querySelector("#help").contains(document.activeElement)'),(name,width,'help did not receive focus')
   page.keyboard.press('Escape')
   assert page.evaluate('!document.querySelector("#help").classList.contains("open") && document.activeElement.id==="help-menu-btn"'),(name,width,'Escape failed or focus not restored')
   page.locator('footer .workspace-legal > summary').click()
   disclosure=page.locator('footer .m3-disclaimer');assert disclosure.is_visible() and 'PRODJ3000 is an independent M3DS AI product' in disclosure.inner_text(),(name,width,'disclosure hidden')
   assert page.locator('footer').evaluate('(n)=>n.clientHeight>0 && n.scrollHeight>=n.clientHeight'),(name,width,'footer is unreachable')
   page.evaluate('__cdj.engine.ctx?.close()');page.close();print(name,width,'native help / focus / Escape / visible footer disclosure PASS',flush=True)
  browser.close()
