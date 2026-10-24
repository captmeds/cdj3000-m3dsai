"""Open cue setup from the visible menu and keep close controls in the viewport."""
from navigation_support import open_navigation
from browser_support import CHROME, APP_URL, TEST_WORKSPACE
from playwright.sync_api import sync_playwright
from pathlib import Path
SIZES = [(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900),(1280,600)]
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=w<1200);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
   g.goto(APP_URL);g.wait_for_function('window.__cdj?.cueSetup')
   def press(loc):
    open_navigation(g,loc)
    r=loc.bounding_box();assert r
    x,y=r['x']+r['width']/2,r['y']+r['height']/2
    assert 0<=x<w and 0<=y<h,(name,w,h,'outside viewport',r)
    assert loc.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y]),(name,w,h,'covered control')
    if w<1200:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up()
   press(g.locator('#help-menu-btn'));press(g.get_by_role('menuitem',name='Headphone setup',exact=True))
   box=g.get_by_role('dialog',name='Headphone cue setup',exact=True);box.wait_for(state='visible')
   assert not g.locator('#help-menu-list').is_visible()
   assert box.evaluate('(n)=>n.scrollWidth<=n.clientWidth+2')
   done=box.get_by_role('button',name='DONE',exact=True);close=box.get_by_role('button',name='Close headphone setup',exact=True)
   for control in [done,close]:
    r=control.bounding_box();assert r['y']>=0 and r['y']+r['height']<=h,(name,w,h,r)
   body=box.locator('.cue-setup-body')
   # The dialog can scroll while its closing controls stay fixed in place.
   before=done.bounding_box()['y'];body.evaluate('(n)=>n.scrollTop=n.scrollHeight')
   assert abs(done.bounding_box()['y']-before)<1
   if w>=820:assert box.locator('.cue-setup-actions').evaluate('(n)=>getComputedStyle(n).gridTemplateColumns.split(" ").length')==2
   if w in [390,1440]:g.screenshot(path=str(Path(TEST_WORKSPACE)/'cdj-mobile'/f'cue-menu-{name}-{w}.png'))
   press(done);box.wait_for(state='detached')
   press(g.locator('#help-menu-btn'));press(g.get_by_role('menuitem',name='Headphone setup',exact=True));press(g.get_by_role('button',name='Close headphone setup',exact=True));box.wait_for(state='detached')
   assert not errors,errors
   print(name,w,h,'visible menu / compact layout / persistent close PASS',flush=True);c.close()
  b.close()
