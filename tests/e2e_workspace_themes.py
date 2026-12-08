"""Saved theme selection and direct rig controls through native UI in both engines."""
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from playwright.sync_api import sync_playwright
from pathlib import Path
import os,json
out=Path(TEST_WORKSPACE)/'themes';out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for w,h in json.loads(os.environ.get('THEME_SIZES','[[320,568],[390,844],[844,390],[1440,900]]')):
   c=b.new_context(viewport={'width':w,'height':h});g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack');g.wait_for_timeout(300)
   selector=g.get_by_label('Workspace theme',exact=True)
   def reachable(loc):
    r=loc.bounding_box();assert r and r['x']>=0 and r['y']>=0 and r['x']+r['width']<=w+1 and r['y']+r['height']<=h+1,(name,w,r)
    assert loc.evaluate('(n)=>{const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}')
   for theme in ['light','dark','neon']:
    reachable(selector);selector.select_option(theme);assert g.locator('body').get_attribute('data-ui-theme')==theme
    assert g.locator('body').evaluate('(n)=>getComputedStyle(n).getPropertyValue("--ui-bg").trim()')=={'light':'#f7f8fa','dark':'#101116','neon':'#090516'}[theme]
    g.locator('#performance-toggle').click();g.wait_for_timeout(100)
    reachable(selector)
    for action in ['connect-full-rig','disconnect-full-rig','power-off-rig']:reachable(g.locator('footer [data-control='+action+']'))
    if w in [390,1440]:g.screenshot(path=str(out/f'{name}-{w}-{theme}-performance.png'))
    g.locator('[data-view=all]').click();g.wait_for_timeout(100)
    if w==1440:g.screenshot(path=str(out/f'{name}-{w}-{theme}-studio.png'))
    for action in ['connect-full-rig','disconnect-full-rig','power-off-rig','power-on-rig']:
     button=g.locator('footer [data-control='+action+']');reachable(button);button.click();g.wait_for_timeout(150)
     if action=='connect-full-rig':assert g.evaluate('__cdj.samplerRack.patch.isConnected()')
     elif action=='disconnect-full-rig':assert g.evaluate('__cdj.samplerRack.patch.disconnected')
     elif action=='power-off-rig':assert g.evaluate('__cdj.samplerRack.patch.poweredOff && __cdj.engine.ctx.state==="suspended"')
     else:g.wait_for_function('__cdj.engine.ctx.state==="running" && !__cdj.samplerRack.patch.poweredOff')
   g.locator('[data-control=power-off-rig]').click();selector.select_option('light');assert g.evaluate('__cdj.engine.ctx.state==="suspended"')
   g.reload();g.wait_for_function('window.__cdj?.samplerRack');assert selector.input_value()=='light';assert g.locator('body').get_attribute('data-ui-theme')=='light'
   assert not errors,errors;print(name,w,'three themes / native rig controls / cold change / persistence PASS',flush=True);c.close()
  b.close()
