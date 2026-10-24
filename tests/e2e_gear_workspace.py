"""Move the actual live panels with native pointers; persist, reset and restore."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
SIZES=[(320,568),(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
def check_stack(g,arranging=False):
 # The actual visible panels (including restored homes) remain in the requested order.
 boxes=g.evaluate('''arranging=>{
  const nodes=arranging?[...document.querySelectorAll('.gear-card')]:[...document.querySelectorAll('#stage [data-midi-scope]')];
  return Object.fromEntries(nodes.map(n=>{const r=n.getBoundingClientRect();return[n.dataset.gear||n.dataset.midiScope,{x:r.x,y:r.y,w:r.width,h:r.height}];}));
 }''',arranging)
 a,m,b=[boxes[k] for k in ['deckA','mixer','deckB']]
 if not arranging and g.evaluate('innerWidth<=760 && document.body.classList.contains("rig-scroll-active")'):
  assert a['y']+a['h']<=b['y'] and b['y']+b['h']<=m['y'],boxes
 else:
  assert abs(a['y']-m['y'])<1 and abs(b['y']-m['y'])<1,boxes
  assert a['x']+a['w']<m['x'] and m['x']+m['w']<b['x'],boxes
 if not arranging and g.evaluate('innerWidth>760 && document.body.classList.contains("rig-scroll-active")'):
  # The full studio uses the requested paired rows; custom arrangement retains
  # its independently saved default stack. Both layouts must remain nonoverlapping.
  bottom=max(unit['y']+unit['h'] for unit in [a,m,b])
  for left,right in [('efx','rmx'),('djs','ignite')]:
   l,r=boxes[left],boxes[right]
   assert l['y']>=bottom-1 and abs(l['y']-r['y'])<1 and l['x']+l['w']<r['x'],boxes
   assert abs(l['w']-r['w'])<1 and l['x']>=a['x']-1 and r['x']+r['w']<=b['x']+b['w']+1,boxes
   assert abs((l['x']+l['w']/2+r['x']+r['w']/2)/2-(m['x']+m['w']/2))<1,boxes
   bottom=max(l['y']+l['h'],r['y']+r['h'])
 else:
  above=m
  for key in ['efx','rmx','djs','ignite']:
   unit=boxes[key]
   assert abs(unit['x']+unit['w']/2-m['x']-m['w']/2)<1,(key,boxes)
   assert unit['y']>=above['y']+above['h'],(key,boxes)
   above=unit
 if arranging:
  assert g.evaluate('''()=>[...document.querySelectorAll('.gear-card')].every(card=>{
   const r=card.getBoundingClientRect(),body=card.querySelector('.gear-content>*').getBoundingClientRect();
   return body.width<=r.width+1 && body.height+44<=r.height+2;
  })'''),'the live artwork must fit inside each card without cropping'
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=name=='chromium' and w<900);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack?.workspace');g.locator('[data-view=all]').click();g.wait_for_timeout(350)
   def press(sel,touch=False):
    open_navigation(g,g.locator(sel).first)
    loc=g.locator(sel).first;loc.scroll_into_view_if_needed();box=loc.bounding_box();x,y=box['x']+box['width']/2,box['y']+box['height']/2
    assert 0<=x<=w and 0<=y<=h,(name,w,h,sel,box)
    assert loc.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,'covered',sel)
    if touch:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(110);g.mouse.up()
    g.wait_for_timeout(140)
   g.wait_for_timeout(700);check_stack(g)
   # The scroll band stops above persistent playback even with a wrapped footer.
   if w==320:
    box=g.locator('.rig-scroll').bounding_box()
    header=g.locator('.app-header').bounding_box();bar=g.locator('.rig-playback').bounding_box()
    assert box['y']>=header['y']+header['height']-1 and box['y']+box['height']<=bar['y']+1,(name,'wrapped footer',box,header,bar)
   press('[data-control=arrange-gear]',True);g.wait_for_selector('.gear-workspace[open]');assert g.locator('.gear-card').count()==7
   check_stack(g,True)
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
   press('[data-control=power-on-rig]')
   # The context can run before sampler restoration and the UI frame clears inert.
   g.wait_for_function('__cdj.engine.ctx.state==="running" && __cdj.samplerRack.audio.ready && !__cdj.samplerRack.patch.poweredOff && !document.body.classList.contains("rig-powered-off") && !document.querySelector(".gear-card .deck").inert',timeout=5000)
   assert g.evaluate('!document.querySelector(".gear-card .deck").inert')
   g.get_by_label('Focus gear',exact=True).select_option('efx');press('.gear-card[data-gear=efx] .efx-beatbtn:has-text("1/2")');assert g.evaluate('__cdj.efx.state().beat')=='1/2'
   custom=g.evaluate('__cdj.samplerRack.workspace.settings().gear')
   press('.gear-workspace button:has-text("CLOSE ARRANGEMENT")',True);g.wait_for_selector('.gear-workspace',state='detached');g.wait_for_timeout(400);assert g.evaluate('document.querySelector("footer .master-rig-controls")!==null&&document.querySelector(".stage>.deck")!==null');check_stack(g)
   g.reload();g.wait_for_function('window.__cdj?.samplerRack?.workspace');g.locator('[data-view=all]').click();g.wait_for_timeout(350);press('[data-control=arrange-gear]');saved=g.evaluate('__cdj.samplerRack.workspace.settings().gear.deckA');assert saved==moved,(name,saved,moved)
   assert g.evaluate('__cdj.samplerRack.workspace.settings().gear')==custom,(name,'all custom positions must survive reload')
   press('.gear-workspace button:has-text("RESET LAYOUT")',True);assert g.evaluate('__cdj.samplerRack.workspace.settings().gear.deckA.x')==20;check_stack(g,True)
   press('.gear-workspace button:has-text("CLOSE ARRANGEMENT")')
   # Moving panels into the centre column must preserve every hardware view's
   # framing, including CSS zoom and fixed bars after the power status changes.
   for view,scope in [('A','deckA'),('mixer','mixer'),('B','deckB'),('efx','efx'),('rmx','rmx'),('djs','djs'),('ignite','ignite')]:
    press(f'.view-switch [data-view={view}]',w<900);g.wait_for_timeout(400)
    box=g.locator(f'#stage [data-midi-scope={scope}]').bounding_box()
    header=g.locator('.app-header').bounding_box();footer=g.locator('.rig-playback').bounding_box()
    assert box['x']>=-1 and box['x']+box['width']<=w+1 and box['y']>=header['y']+header['height']-1 and box['y']+box['height']<=footer['y']+1,(name,w,h,'hardware framing',view,box,header,footer)
   assert not errors,(name,w,h,errors);print(name,w,h,'stack/move/keyboard/persist/reset/live power/restore/all hardware views PASS',flush=True)
   g.evaluate('async()=>{__cdj.rig.stopAll();if(__cdj.engine.ctx?.state==="running")await __cdj.engine.ctx.suspend();}')
   c.close()
  b.close()
