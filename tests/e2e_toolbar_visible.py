"""Primary navigation and every grouped action remain reachable at all supported sizes."""
from browser_support import CHROME, APP_URL, TEST_WORKSPACE
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
from pathlib import Path
SIZES=[(320,568),(390,844),(430,932),(844,390),(820,1180),(1180,820),(1280,600),(1440,900),(1920,1080)]
TOP='.view-switch > button,.view-switch > .workspace-nav-group > button,.header-meta > .workspace-nav-group > button,.help-menu > button'
REQUIRED=['#performance-toggle','[data-view=all]','[data-view=booth]','[data-view=A]','[data-view=mixer]','[data-view=efx]','[data-view=rmx]','[data-view=B]','[data-control=cloud-music]','[data-control=prep-library]','[data-control=cue-setup]','[data-control=arrange-gear]','[data-control=studio]','[data-view=djs]','[data-view=ignite]','#tracks-toggle','#rbx-toggle','#audio-toggle','#mp-toggle','#midimap-toggle','#rec-toggle','#help-menu-btn','[data-control=connect-full-rig]','[data-control=disconnect-full-rig]','[data-control=rig-presets]']
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=w<1200);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
   def signed_in_header(route):
    response=route.fetch();badge='<span class="m3-user" style="margin-left:12px;font-size:11px;font-weight:400;white-space:nowrap">performer.with.long.address@example.test · <a href="/auth/account">Account</a> · <a href="/auth/logout">Sign out</a></span>'
    route.fulfill(response=response,body=response.text().replace('</h1>',badge+'</h1>',1))
   c.route('**/index.html',signed_in_header)
   g.goto(APP_URL);g.wait_for_function('window.__cdj?.navigation && window.__cdj?.cueSetup && window.__cdj?.musicLibrary && window.__cdj?.preparationLibrary && window.__cdj?.samplerRack')
   g.wait_for_function("document.querySelector('.view-switch [data-view=ignite]')")
   def reachable(loc):
    r=loc.bounding_box();assert r,(name,w,h,'hidden',str(loc))
    x,y=r['x']+r['width']/2,r['y']+r['height']/2
    assert r['width']>0 and r['height']>=35 and 0<=x<=w and 0<=y<=h and loc.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y]),(name,w,h,'action unreachable',loc.inner_text(),r)
    return x,y
   def check():
    assert g.locator('.view-switch').evaluate('(n)=>n.scrollWidth<=n.clientWidth+1'),(name,w,h,'toolbar needs horizontal scrolling')
    for loc in g.locator(TOP).all():reachable(loc)
    assert g.locator('[data-nav-toggle]').count()==4
   def press(loc):
    loc=open_navigation(g,loc);loc.scroll_into_view_if_needed();x,y=reachable(loc)
    if w<1200:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up()
   check()
   # Check every item through its disclosure, including lower setup actions.
   for selector in REQUIRED:
    loc=open_navigation(g,selector);loc.scroll_into_view_if_needed();reachable(loc)
    g.keyboard.press('Escape')
   for view in ['A','efx','djs','ignite']:
    press(g.locator(f'.view-switch [data-view={view}]'));g.wait_for_function('(v)=>window.__cdj.mobile.current===v',arg=view);g.wait_for_timeout(100);check()
    assert g.locator('[data-nav-toggle=equipment]').get_attribute('aria-expanded')=='false'
    assert 'has-current' in g.locator('[data-nav-toggle=equipment]').get_attribute('class')
   press(g.locator('#performance-toggle'));g.wait_for_function('__cdj.performanceView.opened');check()
   if w in [390,1440]:g.screenshot(path=str(Path(TEST_WORKSPACE)/'cdj-mobile'/f'toolbar-grouped-{name}-{w}.png'))
   press(g.locator('[data-view=all]'));g.wait_for_function('!__cdj.performanceView.opened');check()
   press(g.locator('[data-control=cue-setup]'));g.get_by_role('dialog',name='Headphone cue setup').wait_for(state='visible');press(g.get_by_role('button',name='Close headphone setup',exact=True));check()
   assert not errors,errors;print(name,w,h,'grouped navigation / every action reachable / views / setup PASS',flush=True);c.close()
  b.close()
