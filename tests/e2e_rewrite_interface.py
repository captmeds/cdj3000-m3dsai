"""Independent layout contract: named views isolate real instruments; ALL retains every device."""
from navigation_support import open_navigation
from browser_support import APP_URL, CHROME
from playwright.sync_api import sync_playwright
SIZES=[(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   page=browser.new_page(viewport={'width':w,'height':h},has_touch=True)
   errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(APP_URL);page.wait_for_function('window.__cdj?.samplerRack')
   def press(button):
    open_navigation(page,button)
    button.scroll_into_view_if_needed();page.wait_for_timeout(80)
    r=button.bounding_box();x,y=r['x']+r['width']/2,r['y']+r['height']/2
    if (w<600 or h<500):page.touchscreen.tap(x,y)
    else:page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(110);page.mouse.up()
   for view,scope in [('A','deckA'),('mixer','mixer'),('efx','efx'),('rmx','rmx'),('B','deckB'),('djs','djs'),('ignite','ignite')]:
    press(page.locator(f'.view-switch [data-view="{view}"]'))
    page.wait_for_function('(scope)=>{const roots=[...document.querySelectorAll(".stage [data-midi-scope]")].filter(n=>getComputedStyle(n).display!=="none");return roots.length===1&&roots[0].dataset.midiScope===scope}',arg=scope)
    page.wait_for_timeout(100)
    result=page.locator(f'.stage [data-midi-scope="{scope}"]').evaluate('(n)=>{const r=n.getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,right:r.right,top:r.top,bottom:r.bottom}}')
    assert result['width']>70 and result['height']>70,(name,w,h,view,result)
    assert result['left']>=-1 and result['right']<=w+1,(name,w,h,view,result)
   press(page.locator('[data-view=all]'));page.wait_for_function('!document.querySelector(".stage").classList.contains("single-view")')
   assert page.evaluate('[...document.querySelectorAll(".stage [data-midi-scope]")].filter(n=>getComputedStyle(n).display!=="none").length')==7
   assert not errors,(name,w,h,errors)
   page.evaluate('__cdj.engine.ctx?.close()');page.close();print(name,w,h,'isolated named views / all seven devices PASS',flush=True)
  browser.close()
