"""Move the actual live panels with native pointers; persist, reset and restore."""
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
SIZES=[(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=name=='chromium' and w<900);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack?.workspace')
   def press(sel,touch=False):
    loc=g.locator(sel).first;loc.scroll_into_view_if_needed();box=loc.bounding_box();x,y=box['x']+box['width']/2,box['y']+box['height']/2
    assert 0<=x<=w and 0<=y<=h,(name,w,h,sel,box)
    assert loc.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,'covered',sel)
    if touch:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(110);g.mouse.up()
    g.wait_for_timeout(140)
   press('[data-control=arrange-gear]',True);g.wait_for_selector('.gear-workspace[open]');assert g.locator('.gear-card').count()==7
   # The same real panels have moved, not decorative clones.
   assert g.evaluate('__cdj.samplerRack.panels.djs.root===document.querySelector(".gear-card[data-gear=djs] .djs-unit")')
   before=g.evaluate('__cdj.samplerRack.workspace.settings().gear.deckA')
   handle=g.get_by_role('button',name='Move DECK A',exact=True);box=handle.bounding_box();x,y=box['x']+box['width']/2,box['y']+box['height']/2
   g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(110);g.mouse.move(x+55,y+35,steps=8);g.mouse.up();g.wait_for_timeout(120)
   after=g.evaluate('__cdj.samplerRack.workspace.settings().gear.deckA');assert after['x']>before['x']+30 and after['y']>before['y']+20,(before,after)
   if name=='chromium' and w==390:
    handle.scroll_into_view_if_needed();bb=handle.bounding_box();tx,ty=bb['x']+bb['width']/2,bb['y']+bb['height']/2;cdp=c.new_cdp_session(g)
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':tx,'y':ty,'id':1}]});g.wait_for_timeout(120)
    for step in range(1,6):cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':tx+step*6,'y':ty+step*3,'id':1}]})
    cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});g.wait_for_timeout(120)
    touched=g.evaluate('__cdj.samplerRack.workspace.settings().gear.deckA');assert touched['x']>after['x']+20 and touched['y']>after['y']+10,(name,'native touch drag',after,touched);after=touched
   # Keyboard placement uses a genuine focused handle, without triggering deck shortcuts.
   handle.press('ArrowRight');handle.press('Shift+ArrowDown');moved=g.evaluate('__cdj.samplerRack.workspace.settings().gear.deckA');assert moved['x']==after['x']+8 and moved['y']==after['y']+40
   g.get_by_label('Workspace zoom',exact=True).press('Home');g.get_by_label('Workspace zoom',exact=True).press('ArrowRight');g.get_by_label('Workspace zoom',exact=True).press('ArrowRight');g.get_by_label('Workspace zoom',exact=True).press('Tab')
   press('[data-control=power-off-rig]',True);assert g.evaluate('document.body.classList.contains("rig-powered-off")&&[...document.querySelectorAll(".gear-content>section,.gear-content>.deck")].every(n=>n.inert)')
   press('[data-control=power-on-rig]');g.wait_for_function('__cdj.engine.ctx.state==="running"');assert g.evaluate('!document.querySelector(".gear-card .deck").inert')
   g.get_by_label('Focus gear',exact=True).select_option('efx');press('.gear-card[data-gear=efx] .efx-beatbtn:has-text("1/2")');assert g.evaluate('__cdj.efx.state().beat')=='1/2'
   press('.gear-workspace button:has-text("CLOSE ARRANGEMENT")',True);g.wait_for_selector('.gear-workspace',state='detached');assert g.evaluate('document.querySelector("footer .master-rig-controls")!==null&&document.querySelector(".stage>.deck")!==null')
   g.reload();g.wait_for_function('window.__cdj?.samplerRack?.workspace');press('[data-control=arrange-gear]');saved=g.evaluate('__cdj.samplerRack.workspace.settings().gear.deckA');assert saved==moved,(name,saved,moved)
   press('.gear-workspace button:has-text("RESET LAYOUT")',True);assert g.evaluate('__cdj.samplerRack.workspace.settings().gear.deckA.x')==20
   press('.gear-workspace button:has-text("CLOSE ARRANGEMENT")');assert not errors,(name,w,h,errors);print(name,w,h,'move/keyboard/persist/reset/live power/restore PASS',flush=True)
   if g.evaluate('!!__cdj.engine.ctx'):g.evaluate('__cdj.engine.ctx.close()')
   c.close()
  b.close()
