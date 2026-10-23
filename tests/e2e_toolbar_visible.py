"""Every top toolbar action is visible without container scrolling in every workspace."""
from browser_support import CHROME, APP_URL, TEST_WORKSPACE, scroll_control_into_view, close_audio_context
from playwright.sync_api import sync_playwright
from pathlib import Path
SIZES=[(320,568),(390,844),(430,932),(844,390),(820,1180),(1180,820),(1280,600),(1440,900),(1920,1080)]
JS="""() => ({labels:[...document.querySelectorAll('.view-switch button,.header-meta>button,.help-menu>button')].map(n=>n.textContent.trim())})"""
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  for w,h in SIZES:
   b=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
   print('starting toolbar case',name,w,h,flush=True)
   c=b.new_context(viewport={'width':w,'height':h},has_touch=w<1200);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
   def signed_in_header(route):
    response=route.fetch();badge='<span class="m3-user" style="margin-left:12px;font-size:11px;font-weight:400;white-space:nowrap">performer.with.long.address@example.test · <a href="/auth/account">Account</a> · <a href="/auth/logout">Sign out</a></span>'
    route.fulfill(response=response,body=response.text().replace('</h1>',badge+'</h1>',1))
   c.route('**/index.html',signed_in_header)
   g.goto(APP_URL);g.wait_for_function('window.__cdj?.cueSetup && window.__cdj?.musicLibrary && window.__cdj?.preparationLibrary && window.__cdj?.samplerRack')
   g.wait_for_function("document.querySelector('.view-switch [data-view=ignite]')")
   def check():
    state=g.evaluate(JS)
    assert g.locator('.view-switch').evaluate('(n)=>n.scrollWidth<=n.clientWidth+1'),(name,w,h,'toolbar needs horizontal scrolling')
    for loc in g.locator('.view-switch button,.header-meta>button,.help-menu>button').all():
     r=loc.bounding_box();x,y=r['x']+r['width']/2,r['y']+r['height']/2
     assert r['width']>0 and r['height']>0 and 0<=x<=w and 0<=y<=h and loc.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y]),(name,w,h,'toolbar action unreachable',loc.inner_text(),r)
    for label in ['PERFORMANCE','ALL','FULL RIG','DECK 1','MIXER','FX','RMX','DECK 2','MY MUSIC','PREP LIBRARY','HEADPHONE SETUP','ARRANGE GEAR','PADS','IGNITE','TRACKS','REKORDBOX','AUDIO','MULTIPLAYER','MIDI MAP','● REC','HELP ▾']:assert label in state['labels'],(label,state)
   def press(loc):
    scroll_control_into_view(g,loc);r=loc.bounding_box();x,y=r['x']+r['width']/2,r['y']+r['height']/2
    assert loc.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y])
    if w<1200:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up()
   check()
   if w in [390,1440]:g.screenshot(path=str(Path(TEST_WORKSPACE)/'cdj-mobile'/f'toolbar-visible-{name}-{w}.png'))
   for view in ['A','efx','djs','ignite']:
    press(g.locator(f'.view-switch [data-view={view}]'));g.wait_for_timeout(350);check()
   press(g.locator('#performance-toggle'));g.wait_for_timeout(350);check();press(g.locator('[data-view=all]'));g.wait_for_timeout(350);check()
   press(g.locator('[data-control=cue-setup]'));g.get_by_role('dialog',name='Headphone cue setup').wait_for(state='visible');press(g.get_by_role('button',name='Close headphone setup',exact=True));check()
   assert not errors,errors;print(name,w,h,'all toolbar actions reachable / views / setup PASS',flush=True);close_audio_context(g);print('closing toolbar context',name,w,h,flush=True);c.close();print('closed toolbar context',name,w,h,flush=True)
   print('closing toolbar browser',name,w,h,flush=True);b.close();print('closed toolbar browser',name,w,h,flush=True)
