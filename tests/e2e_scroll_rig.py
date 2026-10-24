"""Width-sized live hardware, native scrolling and persistent transport on desktop/phones."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from playwright.sync_api import sync_playwright,Error as BrowserError
from pathlib import Path
import json,math,os,re,struct,wave
ART=Path(os.environ.get('SCROLL_RIG_ARTIFACT_DIR',Path(TEST_WORKSPACE)/'cdj-mobile'/'scroll-rig'));ART.mkdir(parents=True,exist_ok=True)
FIX=Path(TEST_WORKSPACE)/'scroll-rig-tone.wav'
with wave.open(str(FIX),'wb') as f:
 f.setnchannels(1);f.setsampwidth(2);f.setframerate(16000);f.writeframes(b''.join(struct.pack('<h',int(9000*math.sin(2*math.pi*220*i/16000))) for i in range(16000*60)))
SIZES=json.loads(os.environ.get('SCROLL_RIG_SIZES','[[320,568],[390,844],[430,932],[844,390],[820,1180],[1180,820],[1440,900]]'))
results=[]
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   c=browser.new_context(viewport={'width':w,'height':h},has_touch=True);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
   def header(route):
    response=route.fetch();badge='<span class="m3-user" style="margin-left:12px;font-size:11px;font-weight:400;white-space:nowrap">performer.with.long.address@example.test · <a href="/auth/account">Account</a> · <a href="/auth/logout">Sign out</a></span>'
    route.fulfill(response=response,body=response.text().replace('</h1>',badge+'</h1>',1))
   c.route('**/index.html',header)
   def press(loc,touch=False):
    open_navigation(g,loc)
    # Metadata refreshes can replace a row before geometry is acquired. Retry only
    # that pre-input detach; every activation below still uses native held input.
    for attempt in range(3):
     try:
      loc.scroll_into_view_if_needed();bb=loc.bounding_box()
      if bb is not None:break
     except BrowserError as error:
      if 'not attached' not in str(error) or attempt==2:raise
     g.wait_for_timeout(80)
    assert bb is not None
    x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
    assert 0<=x<=w and 0<=y<=h,(name,w,h,'outside',bb)
    assert loc.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y]),(name,w,h,'covered',loc)
    if touch:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up()
    g.wait_for_timeout(130)
   def bar_bounds():
    bar=g.locator('.rig-playback').bounding_box();footer=g.locator('footer').bounding_box();head=g.locator('.app-header').bounding_box();sc=g.locator('.rig-scroll').bounding_box()
    assert sc['y']>=head['y']+head['height']-1 and sc['height']>=44,(name,w,h,'scroll band',sc,head)
    assert sc['y']+sc['height']<=bar['y']+1 and bar['y']+bar['height']<=footer['y']+1,(name,w,h,'fixed controls',sc,bar,footer)
    for loc in g.locator('.rig-playback button,.rig-playback input').all():
     bb=loc.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
     assert bb['height']>=35 and 0<=x<=w and 0<=y<=h and loc.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y]),(name,w,h,'bar target',bb)
   g.goto(APP_URL);g.wait_for_function('window.__cdj?.rigPlayback && window.__cdj?.samplerRack?.workspace');g.wait_for_timeout(650)
   assert g.evaluate('document.body.classList.contains("rig-scroll-active")')
   bar_bounds();scroller=g.locator('.rig-scroll');assert scroller.evaluate('(n)=>n.scrollHeight>n.clientHeight+30 && n.scrollWidth<=n.clientWidth+1')
   boxes=g.evaluate('''()=>Object.fromEntries([...document.querySelectorAll('#stage [data-midi-scope]')].map(n=>[n.dataset.midiScope,n.getBoundingClientRect().toJSON()]))''')
   a,m,b=[boxes[k] for k in ['deckA','mixer','deckB']]
   if w<=760:
    assert a['width']>w*.7 and a['bottom']<=b['top'] and b['bottom']<=m['top'],boxes
   else:
    assert abs(a['top']-m['top'])<1 and abs(b['top']-m['top'])<1 and a['width']>w*.28,boxes
   if w<=760:
    previous=m
    for key in ['efx','rmx','djs','ignite']:
     box=boxes[key];assert box['top']>=previous['bottom']-1 and abs(box['x']+box['width']/2-m['x']-m['width']/2)<1,(key,boxes);previous=box
   else:
    previous_bottom=max(a['bottom'],m['bottom'],b['bottom'])
    for left,right in [('efx','rmx'),('djs','ignite')]:
     l,r=boxes[left],boxes[right]
     assert l['top']>=previous_bottom-1 and abs(l['top']-r['top'])<1 and l['right']<r['left'],boxes
     assert abs(l['left']-a['left'])<1 and abs(r['right']-b['right'])<1,boxes
     previous_bottom=max(l['bottom'],r['bottom'])
   # Genuine WAV loading reuses the existing dock and public deck path.
   press(g.locator('#performance-toggle'),True);g.get_by_label('Add performance tracks',exact=True).set_input_files(str(FIX))
   toggle=g.get_by_label('Toggle performance library',exact=True)
   if toggle.get_attribute('aria-expanded')!='true':press(toggle,True)
   press(g.locator('.perf-track-row [data-load=A]'),True);g.wait_for_function('__cdj.rig.deckA.loaded',timeout=60000)
   press(g.locator('.perf-track-row [data-load=B]'));g.wait_for_function('__cdj.rig.deckB.loaded',timeout=60000)
   press(g.locator('[data-view=all]'),True);g.wait_for_timeout(400);bar_bounds()
   play=g.get_by_label('Rig Deck 1 play or pause',exact=True);cue=g.get_by_label('Rig Deck 1 cue',exact=True)
   # Held CUE, release away, keyboard release and focus cancellation.
   bb=cue.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
   g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(140);assert g.evaluate('__cdj.rig.deckA.cueSampler && __cdj.rig.deckA.playing')
   g.mouse.move(1,1);g.mouse.up();g.wait_for_timeout(80);assert not g.evaluate('__cdj.rig.deckA.cueSampler || __cdj.rig.deckA.playing')
   cue.focus();g.keyboard.down('Space');g.wait_for_timeout(140);assert g.evaluate('__cdj.rig.deckA.cueSampler');g.keyboard.up('Space');assert not g.evaluate('__cdj.rig.deckA.cueSampler')
   cue.focus();g.keyboard.down('Space');g.wait_for_timeout(140);g.keyboard.press('Tab');assert not g.evaluate('__cdj.rig.deckA.cueSampler');g.keyboard.up('Space')
   if name=='chromium' and w==390:
    cdp=c.new_cdp_session(g);cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y,'id':1}]});g.wait_for_timeout(140);assert g.evaluate('__cdj.rig.deckA.cueSampler');cdp.send('Input.dispatchTouchEvent',{'type':'touchCancel','touchPoints':[]});assert not g.evaluate('__cdj.rig.deckA.cueSampler')
   press(play,True);press(g.get_by_label('Rig Deck 2 play or pause',exact=True));g.wait_for_function('__cdj.rig.deckA.playing && __cdj.rig.deckB.playing')
   identity=g.evaluate('[__cdj.rig.deckA.track.pcmId,__cdj.rig.deckB.track.pcmId]');position=g.evaluate('__cdj.rig.deckA.position')
   if name=='chromium' and w==390:
    # Native touch pan on bare hardware background, with the fixed bar untouched.
    # Chromium adjusts finger hits toward nearby buttons even when the exact
    # pixel is bare metal. Choose observed background with finger-sized clearance.
    background=g.evaluate('''()=>{const sc=document.querySelector('.rig-scroll'),r=sc.getBoundingClientRect(),selector='button,input,select,textarea,canvas,[role=slider],.knob-dial,.rotary-dial,.slider,.x-pad,[data-control]',controls=[...sc.querySelectorAll(selector)].map(n=>n.getBoundingClientRect()).filter(b=>b.width&&b.height);for(let y=r.bottom-24;y>=r.top+144;y-=8)for(let x=12;x<r.right-12;x+=8){const n=document.elementFromPoint(x,y);if(!n||!sc.contains(n)||n.closest(selector))continue;if(controls.every(b=>x<b.left-32||x>b.right+32||y<b.top-32||y>b.bottom+32))return {x,y};}return null;}''')
    assert background is not None,(name,w,h,'no safe bare-metal gesture surface')
    tx,ty=background['x'],background['y']
    g.evaluate('''()=>{window.rigPanTarget=null;document.querySelector('.rig-scroll').addEventListener('pointerdown',e=>{window.rigPanTarget={tag:e.target.tagName,className:e.target.className,interactive:!!e.target.closest('button,input,select,textarea,canvas,[role=slider],.knob-dial,.rotary-dial,.slider,.x-pad,[data-control]')};queueMicrotask(()=>{window.rigPanTarget.defaultPrevented=e.defaultPrevented;});},{once:true,capture:true});}''')
    pan_start=g.evaluate('''(point)=>{const target=document.elementFromPoint(...point),chain=[];for(let n=target;n;n=n.parentElement){const s=getComputedStyle(n);chain.push({tag:n.tagName,className:n.className,control:n.dataset.control,touchAction:s.touchAction,overflow:s.overflow,rect:n.getBoundingClientRect().toJSON()});}const sc=document.querySelector('.rig-scroll');return {point,target:target?.outerHTML,chain,scrollTop:sc.scrollTop,scrollHeight:sc.scrollHeight,clientHeight:sc.clientHeight,active:document.activeElement?.outerHTML};}''',[tx,ty])
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':tx,'y':ty,'id':1}]});g.wait_for_timeout(120)
    for step in range(1,9):
     cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':tx,'y':ty-step*15,'id':1}]});g.wait_for_timeout(20)
    cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});g.wait_for_timeout(250)
    pan_end=scroller.evaluate('(n)=>({scrollTop:n.scrollTop,scrollHeight:n.scrollHeight,clientHeight:n.clientHeight,inert:n.inert,bodyClass:document.body.className,stageTransform:document.querySelector("#stage").style.transform})')
    if pan_end['scrollTop']<=30:
     screenshot=ART/f'scroll-rig-{name}-{w}-touch-pan-failed.png';g.screenshot(path=str(screenshot))
     print(json.dumps({'browser':name,'viewport':[w,h],'native_pan_start':pan_start,'native_pan_end':pan_end,'screenshot':str(screenshot)}),flush=True)
    assert g.evaluate('rigPanTarget && !rigPanTarget.interactive && !rigPanTarget.defaultPrevented'),(name,w,h,g.evaluate('rigPanTarget'))
    assert pan_end['scrollTop']>30,(name,w,h,pan_start,pan_end)
   # Wheel and keyboard scroll the real hardware region, never a synthetic event.
   scroller.focus();g.keyboard.press('End');g.wait_for_timeout(350);assert scroller.evaluate('(n)=>n.scrollTop>30')
   bar_bounds();assert g.evaluate('__cdj.rig.deckA.playing && __cdj.rig.deckA.position')>position
   lower=g.locator('.ignite-unit [data-control=lever-fx-REVERB]');before=g.evaluate('__cdj.samplerRack.ignite.leverFx');press(lower,True)
   assert g.evaluate('__cdj.samplerRack.ignite.leverFx')==(None if before=='REVERB' else 'REVERB');bar_bounds()
   before=scroller.evaluate('(n)=>n.scrollTop');bb=scroller.bounding_box();g.mouse.move(w-22,bb['y']+bb['height']/2);g.mouse.wheel(0,-180);g.wait_for_timeout(250);assert scroller.evaluate('(n)=>n.scrollTop')<before
   # Fixed mixer controls continue to target the deck's actual channel assignment.
   hp=g.get_by_label('Rig Deck 1 headphone cue',exact=True);before=g.evaluate('__cdj.rig.mixer.channels[0].cueA');press(hp,True);assert g.evaluate('__cdj.rig.mixer.channels[0].cueA')!=before
   g.evaluate('__cdj.rig.patchDeck("A",3)');before=g.evaluate('__cdj.rig.mixer.channels[3].cueA');press(hp);assert g.evaluate('__cdj.rig.mixer.channels[3].cueA')!=before;g.evaluate('__cdj.rig.patchDeck("A",0)')
   fader=g.get_by_label('Rig crossfader',exact=True);fader.focus();fader.press('End');assert g.evaluate('__cdj.rig.mixer.crossfader')==1;fader.press('Home');assert g.evaluate('__cdj.rig.mixer.crossfader')==-1
   for _ in range(100):fader.press('ArrowRight')
   assert g.evaluate('__cdj.rig.mixer.crossfader')==0
   g.screenshot(path=str(ART/f'scroll-rig-{name}-{w}-lower.png'))
   press(g.get_by_label('Back to decks and mixer',exact=True),True);assert scroller.evaluate('(n)=>n.scrollTop')<1
   assert g.evaluate('[__cdj.rig.deckA.track.pcmId,__cdj.rig.deckB.track.pcmId]')==identity
   # Individual hardware still fits above persistent playback and returns to scroll mode.
   press(g.locator('[data-view=mixer]'),True);g.wait_for_timeout(450);assert not g.evaluate('document.body.classList.contains("rig-scroll-active")')
   r=g.locator('.mixer').bounding_box();bar=g.locator('.rig-playback').bounding_box();assert r['x']>=-1 and r['x']+r['width']<=w+1 and r['y']+r['height']<=bar['y']+1,(name,w,h,r,bar)
   press(g.locator('[data-view=all]'),True);g.wait_for_timeout(400);assert g.evaluate('document.body.classList.contains("rig-scroll-active")')
   press(g.locator('[data-control=arrange-gear]'),True);g.wait_for_selector('.gear-workspace[open]');assert g.locator('.gear-card').count()==7 and g.locator('.rig-playback').is_hidden()
   press(g.get_by_role('button',name='CLOSE ARRANGEMENT',exact=True));g.wait_for_selector('.gear-workspace',state='detached');g.wait_for_timeout(400)
   assert g.evaluate('document.body.classList.contains("rig-scroll-active") && __cdj.rig.deckA.playing');bar_bounds()
   if w==390:
    g.set_viewport_size({'width':844,'height':390});g.wait_for_timeout(450);assert g.evaluate('document.body.classList.contains("rig-scroll-active")')
    g.set_viewport_size({'width':w,'height':h});g.wait_for_timeout(450);assert g.evaluate('document.body.classList.contains("rig-scroll-active")');bar_bounds()
   press(g.locator('#performance-toggle'),True);assert g.locator('.rig-playback').is_hidden() and g.evaluate('__cdj.rig.deckA.playing && document.querySelector(".rig-scroll").inert')
   press(g.locator('[data-view=all]'),True);g.wait_for_timeout(400);bar_bounds();assert g.evaluate('__cdj.rig.deckA.playing && !document.querySelector(".rig-scroll").inert')
   press(g.locator('[data-control=power-off-rig]'),True);assert play.is_disabled() and cue.is_disabled() and fader.is_disabled();assert g.evaluate('__cdj.engine.ctx.state==="suspended" && !__cdj.rig.deckA.playing && !__cdj.rig.deckB.playing')
   press(g.locator('[data-view=mixer]'),True);press(g.locator('[data-view=all]'));g.wait_for_timeout(400);assert g.evaluate('__cdj.engine.ctx.state==="suspended"')
   press(g.locator('[data-control=power-on-rig]'),True);g.wait_for_function('__cdj.engine.ctx.state==="running"');assert not play.is_disabled()
   g.screenshot(path=str(ART/f'scroll-rig-{name}-{w}.png'))
   assert not errors,(name,w,h,errors);results.append({'browser':name,'viewport':[w,h],'passed':True});print(json.dumps(results[-1]),flush=True)
   g.evaluate('async()=>{__cdj.rig.stopAll();if(__cdj.engine.ctx?.state==="running")await __cdj.engine.ctx.suspend();}');c.close()
  browser.close()
(ART/'results.json').write_text(json.dumps(results,indent=2)+'\n')
