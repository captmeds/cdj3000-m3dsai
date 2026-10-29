"""Regression: older Android array APIs must not leave an empty workspace."""
from browser_support import CHROME, APP_URL
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
SIZES = [(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser = p.chromium.launch(executable_path=CHROME) if name == 'chromium' else p.webkit.launch()
  for width,height in SIZES:
   context = browser.new_context(viewport={'width':width,'height':height},has_touch=True)
   context.add_init_script('delete Array.prototype.at; delete Array.prototype.findLast;')
   page = context.new_page(); errors=[]
   page.on('pageerror',lambda error:errors.append(str(error)))
   page.goto(APP_URL)
   page.wait_for_function('window.__cdj?.navigation && window.__cdj?.samplerRack')
   assert page.locator('#stage .deck').count()==2
   assert page.locator('#stage .mixer').count()==1
   assert page.locator('.startup-error').count()==0
   for view,selector in [('A','.deck[data-midi-scope=deckA]'),('mixer','.mixer'),('B','.deck[data-midi-scope=deckB]')]:
    control=open_navigation(page,f'[data-view={view}]');control.tap()
    page.wait_for_timeout(300)
    rect=page.locator(selector).bounding_box()
    assert rect and rect['width']>100 and rect['height']>100,(name,width,view,rect)
    assert rect['x']<width and rect['y']<height and rect['x']+rect['width']>0 and rect['y']+rect['height']>0,(name,width,view,rect)
   assert page.evaluate('__cdj.deckPanels.get("A").regionAt(1,1)===undefined')
   assert page.evaluate('__cdj.engine.ctx.state!=="running"')
   assert not errors,errors
   print(name,width,height,'legacy array APIs / decks / mixer / touch navigation PASS',flush=True)
   context.close()
  browser.close()
