"""Native Performance FX ownership, recall and transport reachability matrix."""
from browser_support import CHROME, APP_URL, TEST_WORKSPACE
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
from pathlib import Path
import os,json,math,struct,wave
ART=Path(os.environ.get('FX_ARTIFACT_DIR',Path(TEST_WORKSPACE)/'performance-fx'));ART.mkdir(parents=True,exist_ok=True)
FIX=Path(TEST_WORKSPACE)/'performance-fx-tone.wav'
if not FIX.exists():
 with wave.open(str(FIX),'wb') as f:
  f.setnchannels(1);f.setsampwidth(2);f.setframerate(8000)
  f.writeframes(b''.join(struct.pack('<h',int(10000*math.sin(2*math.pi*220*i/8000))) for i in range(8000*60)))
results=[]
with sync_playwright() as p:
 for engine in os.environ.get('BROWSERS','chromium webkit').split():
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if engine=='chromium' else p.webkit.launch()
  for w,h in json.loads(os.environ.get('FX_SIZES','[[320,568],[390,844],[430,932],[844,390],[820,1180],[1180,820],[1440,900]]')):
   ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=True)
   ctx.route('**/auth/me',lambda r:r.fulfill(status=401,json={'signedIn':False}))
   page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(APP_URL);page.wait_for_function('window.__cdj?.performanceView')
   def press(loc,touch=False):
    open_navigation(page, loc)
    if not loc.is_visible() and (loc.get_attribute('aria-label') or '').startswith('Quick '):
     page.locator('.perf-tool-panel[data-tool=fx]>summary').scroll_into_view_if_needed();page.wait_for_function('!document.querySelector(".perf-quick-controls").hidden')
    loc.scroll_into_view_if_needed();b=loc.bounding_box();x=b['x']+b['width']/2;y=b['y']+b['height']/2
    assert loc.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y]),('covered',engine,w,h)
    if touch:page.touchscreen.tap(x,y)
    else:page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(120);page.mouse.up()
    page.wait_for_timeout(100)
   press(page.locator('#performance-toggle'))
   toggle=page.get_by_label('Toggle performance library',exact=True)
   if toggle.get_attribute('aria-expanded')!='true':press(toggle,True)
   page.get_by_label('Add performance tracks',exact=True).set_input_files(str(FIX))
   page.wait_for_timeout(400)
   press(page.locator('.perf-track-row [data-load="A"]'),True)
   try:page.wait_for_function('__cdj.rig.deck("A").loaded',timeout=60000)
   except Exception:
    page.screenshot(path=str(ART/'load-failure.png'));print(page.locator('.perf-note').inner_text(),errors,flush=True);raise
   if page.locator('.perf-workspace-scroll').evaluate('(n)=>n.hidden'):press(toggle,True)
   press(page.get_by_label('Quick Deck 1 play or pause',exact=True),True)
   page.wait_for_function('__cdj.rig.deck("A").playing')
   position=page.evaluate('__cdj.rig.deck("A").position')
   press(page.get_by_role('button',name='Jump to FX',exact=True),True)
   pad=page.locator('[data-fx-pad="0"]');pad.scroll_into_view_if_needed();pad.focus()
   page.keyboard.down('Space');page.wait_for_timeout(150)
   assert page.evaluate('__cdj.rig.mixer.beatFx.active && __cdj.rig.mixer.beatFx.type==="ECHO"')
   page.keyboard.up('Space');page.wait_for_timeout(80);assert page.evaluate('!__cdj.rig.mixer.beatFx.active')
   page.keyboard.down('Enter');page.wait_for_timeout(120);assert page.evaluate('__cdj.rig.mixer.beatFx.active')
   page.keyboard.press('Tab');page.keyboard.up('Enter');page.wait_for_timeout(80);assert page.evaluate('!__cdj.rig.mixer.beatFx.active')
   if engine=='chromium':
    pad.scroll_into_view_if_needed();b=pad.bounding_box();cdp=ctx.new_cdp_session(page)
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':b['x']+b['width']/2,'y':b['y']+b['height']/2}]})
    page.wait_for_timeout(120);assert page.evaluate('__cdj.rig.mixer.beatFx.active')
    cdp.send('Input.dispatchTouchEvent',{'type':'touchCancel','touchPoints':[]});page.wait_for_timeout(80);assert page.evaluate('!__cdj.rig.mixer.beatFx.active');cdp.detach()
   pad.scroll_into_view_if_needed();b=pad.bounding_box();page.mouse.move(b['x']+b['width']/2,b['y']+b['height']/2);page.mouse.down();page.wait_for_timeout(150)
   assert page.evaluate('__cdj.rig.mixer.beatFx.active');page.mouse.up();page.wait_for_timeout(80);assert page.evaluate('!__cdj.rig.mixer.beatFx.active')
   press(page.locator('[data-fx-pad="3"]'),True);assert page.evaluate('__cdj.rig.mixer.beatFx.active')
   press(page.get_by_role('button',name='RESET FX',exact=True),True);assert page.evaluate('!__cdj.rig.mixer.beatFx.engaged')
   editor=page.locator('.perf-fx-card').nth(0);press(editor.locator('summary'))
   name=page.get_by_label('FX pad 1 name',exact=True);name.fill('My Echo');name.press('Tab')
   page.get_by_label('FX pad 1 target',exact=True).select_option('B')
   page.get_by_label('FX pad 1 mode',exact=True).select_option('latch')
   page.get_by_label('FX pad 1 effect',exact=True).select_option('ROLL')
   page.get_by_label('FX pad 1 beat / size',exact=True).select_option('0.5')
   amount=page.get_by_label('FX pad 1 amount',exact=True);amount.focus();amount.press('End');amount.press('ArrowLeft')
   page.evaluate('__cdj.rig.patchDeck("B",3)')
   press(editor.locator('summary'));press(pad,True);page.get_by_role('button',name='RESET FX',exact=True).scroll_into_view_if_needed();page.screenshot(path=str(ART/f'{engine}-{w}x{h}-active.png'));assert page.evaluate('__cdj.rig.mixer.beatFx.active && __cdj.rig.mixer.beatFx.channel==="CH"+(__cdj.rig.deck("B").mixerChannel+1) && __cdj.rig.mixer.beatFx.fraction===.5')
   assert pad.get_attribute('aria-pressed')=='true'
   assert page.evaluate('__cdj.rig.mixer.beatFx.level===.99 && __cdj.rig.mixer.beatFx.depth===.99')
   assert page.locator('.perf-quick-controls').count() or page.locator('.perf-quick').count()
   quick=page.get_by_label('Quick Deck 1 headphone cue',exact=True);press(quick,True)
   page.evaluate('__cdj.rig.patchDeck("B",2)');page.wait_for_timeout(120)
   assert page.evaluate('!__cdj.rig.mixer.beatFx.active')
   press(pad,True);assert page.evaluate('__cdj.rig.mixer.beatFx.channel==="CH3"')
   # A hardware edit must not be undone by the old pad release or view cleanup.
   page.evaluate('__cdj.rig.mixer.beatFx.setChannel("MASTER")');page.wait_for_timeout(120);assert pad.get_attribute('aria-pressed')=='false'
   press(page.get_by_role('button',name='RESET FX',exact=True))
   assert page.evaluate('__cdj.rig.deck("A").playing && __cdj.rig.deck("A").position')>position
   press(pad);press(page.locator('[data-view="all"]'));assert page.evaluate('!__cdj.rig.mixer.beatFx.active')
   press(page.locator('#performance-toggle'));page.reload();page.wait_for_function('window.__cdj?.performanceView?.opened')
   if page.locator('.perf-workspace-scroll').evaluate('(n)=>n.hidden'):press(page.get_by_label('Toggle performance library',exact=True),True)
   press(page.get_by_role('button',name='Jump to FX',exact=True),True)
   assert page.locator('[data-fx-pad="0"]').inner_text()=='My Echo'
   assert page.evaluate('JSON.stringify(__cdj.performanceView.session.settings.fxPads[0])')==json.dumps({'name':'My Echo','type':'ROLL','beat':.5,'amount':.99,'target':'B','mode':'latch'},separators=(',',':'))
   assert page.evaluate('!__cdj.rig.mixer.beatFx.engaged && __cdj.rig.decks.every(d=>!d.playing)')
   if page.locator('.perf-workspace-scroll').evaluate('(n)=>n.hidden'):press(page.get_by_label('Toggle performance library',exact=True),True)
   press(page.get_by_role('button',name='Jump to FX',exact=True),True)
   press(page.locator('[data-fx-pad="0"]'));press(page.locator('[data-control="power-off-rig"]'))
   assert page.evaluate('!__cdj.rig.mixer.beatFx.active && __cdj.samplerRack.patch.poweredOff')
   assert page.locator('[data-fx-pad="0"]').is_disabled()
   assert page.locator('.performance-view').evaluate('(n)=>n.scrollWidth<=innerWidth')
   assert not errors,errors
   page.screenshot(path=str(ART/f'{engine}-{w}x{h}.png'))
   page.evaluate('async()=>{__cdj.rig.stopAll();await __cdj.engine.ctx?.suspend()}');ctx.close()
   results.append({'engine':engine,'size':[w,h],'pass':True});print(results[-1],flush=True)
  browser.close()
(ART/'results.json').write_text(json.dumps(results,indent=2))
