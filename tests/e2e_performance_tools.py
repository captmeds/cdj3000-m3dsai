"""Native phase/nudge/jump/cue controls with genuine audio, not physical hardware.
Known beatgrids/cues are fixtures; tempo analysis accuracy is covered separately.
"""
from browser_support import CHROME, APP_URL, TEST_WORKSPACE
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright, Error as BrowserError
from pathlib import Path
import os,json,math,struct,wave
ART=Path(os.environ.get('TOOLS_ARTIFACT_DIR',Path(TEST_WORKSPACE)/'cdj-mobile'/'performance-tools'));ART.mkdir(parents=True,exist_ok=True)
FIX=Path(TEST_WORKSPACE)/'beat-tools-fixtures';FIX.mkdir(exist_ok=True)
for name,hz in [('Phase A',220),('Phase B',330)]:
 path=FIX/(name+'.wav')
 if not path.exists():
  with wave.open(str(path),'wb') as f:
   f.setparams((1,2,16000,16000*120,'NONE','not compressed'))
   f.writeframes(b''.join(struct.pack('<h',int(6000*math.sin(2*math.pi*hz*i/16000))) for i in range(16000*120)))
SIZES=json.loads(os.environ.get('PERFORMANCE_SIZES','[[320,568],[390,844],[430,932],[844,390],[820,1180],[1180,820],[1440,900]]'))
results=[]
with sync_playwright() as p:
 for browser_name in os.environ.get('BROWSERS','chromium webkit').split():
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required','--mute-audio']) if browser_name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   context=browser.new_context(viewport={'width':w,'height':h},has_touch=True);context.route('**/auth/me',lambda route:route.fulfill(status=401,json={'signedIn':False}))
   def signed_in_header(route):
    response=route.fetch();badge='<span class="m3-user" style="margin-left:12px;font-size:11px;white-space:nowrap">performer.with.long.address@example.test · Account · Sign out</span>'
    route.fulfill(response=response,body=response.text().replace('</h1>',badge+'</h1>',1))
   context.route('**/index.html',signed_in_header)
   page=context.new_page();errors=[];writes=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:writes.append(r.url) if r.method in ['POST','PUT','DELETE'] else None)
   def press(loc,touch=False):
    open_navigation(page, loc)
    # Desktop transports collapse only when the primary pair is visible. Scroll
    # to an actual tool section before testing the persistent fallback.
    if not loc.is_visible() and (loc.get_attribute('aria-label') or '').startswith('Quick '):
     page.locator('.perf-tool-panel[data-tool=fx]>summary').scroll_into_view_if_needed();page.wait_for_function('!document.querySelector(".perf-quick-controls").hidden')
    # Like Locator.click, resolve the live target again when asynchronous track
    # metadata replaces a row between scrolling, measuring and the hit test.
    # A genuinely covered or out-of-bounds control must still fail below.
    bb=None;hit=False
    for attempt in range(3):
     try:
      loc.scroll_into_view_if_needed();bb=loc.bounding_box()
      if bb is not None:
       x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
       hit=loc.evaluate('(n,p)=>n.isConnected && n.contains(document.elementFromPoint(...p))',[x,y])
       if hit:break
     except BrowserError as error:
      if 'not attached' not in str(error) or attempt==2:raise
     page.wait_for_timeout(80)
    assert bb is not None
    assert 0<=x<w and 0<=y<h,(browser_name,w,h,'outside',bb)
    if not hit:
     screenshot=ART/f'{browser_name}-{w}x{h}-covered-control.png'
     page.screenshot(path=str(screenshot))
     geometry=page.evaluate('''(point)=>({cover:document.elementFromPoint(...point)?.outerHTML,regions:[...document.querySelectorAll('.performance-view,.perf-workspace-scroll,.perf-quick-controls,.perf-library,.perf-library-content,.perf-track-list,.app-header,footer')].map(n=>({className:n.className,rect:n.getBoundingClientRect().toJSON(),scrollTop:n.scrollTop,scrollHeight:n.scrollHeight,overflow:getComputedStyle(n).overflow,position:getComputedStyle(n).position})),viewport:{width:innerWidth,height:innerHeight,scrollX,scrollY}})''',[x,y])
     print(json.dumps({'browser':browser_name,'viewport':[w,h],'covered_control':str(loc),'target':bb,'screenshot':str(screenshot),'geometry':geometry}),flush=True)
    assert hit,(browser_name,w,h,'covered',loc,bb)
    if touch:page.touchscreen.tap(x,y)
    else:page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(120);page.mouse.up()
    page.wait_for_timeout(80)
   def library(opened):
    t=page.get_by_label('Toggle performance library',exact=True)
    if (t.get_attribute('aria-expanded')=='true')!=opened:press(t,True)
   def nudge(direction):return page.get_by_label('Deck 1 nudge '+('faster' if direction>0 else 'slower'),exact=True)
   def phase(deck):return page.get_by_label('Deck '+str(deck)+' phase against tempo master',exact=True)
   def controls():
    if page.locator('.perf-quick-controls').is_hidden():
     page.locator('.perf-tool-panel[data-tool=fx]>summary').scroll_into_view_if_needed();page.wait_for_function('!document.querySelector(".perf-quick-controls").hidden')
    for label in ['Quick Deck 1 play or pause','Quick Deck 1 cue','Quick Deck 2 play or pause','Quick Deck 2 cue','Quick crossfader']:
     loc=page.get_by_label(label,exact=True);loc.scroll_into_view_if_needed();bb=loc.bounding_box();assert loc.is_visible() and bb['height']>=35 and bb['y']>=0 and bb['y']+bb['height']<=h,(w,h,label,bb)
     assert loc.evaluate('(n)=>{const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}'),label
   def setup_positions():
    page.evaluate('''()=>{const r=__cdj.rig;r.decks.forEach(d=>{d.setGridBpm(120);d.grid.offset=0;d.track.gridDetected=true;d.setSync(false);d.setQuantize(false);d.tempo.setSlider(0);});r.setMaster('A');r.deckA.seek(20.25);r.deckB.seek(20.125);}''');page.wait_for_timeout(100)
   def unchanged():return page.evaluate('({pcm:__cdj.rig.decks.map(d=>d.track.pcmId),tempo:__cdj.rig.decks.map(d=>d.tempo.slider),cues:__cdj.rig.decks.map(d=>JSON.stringify(d.cues.values)),faders:__cdj.rig.mixer.channels.map(c=>c.fader)})')
   page.goto(APP_URL);page.wait_for_function('window.__cdj?.performanceView && window.__cdj?.samplerRack')
   press(page.locator('#performance-toggle'),True);assert phase(2).get_attribute('aria-disabled')=='true'
   library(True);page.get_by_label('Add performance tracks',exact=True).set_input_files([str(FIX/'Phase A.wav'),str(FIX/'Phase B.wav')])
   page.wait_for_function('document.querySelectorAll(".perf-track-row").length===2')
   for name,deck in [('Phase A.wav','A'),('Phase B.wav','B')]:
    press(page.locator('.perf-track-row').filter(has_text=name).locator('[data-load='+deck+']'),True);page.wait_for_function('(id)=>__cdj.rig.deck(id).loaded && !document.querySelector(".perf-track-row [data-load]").disabled',arg=deck,timeout=60000)
   library(False);page.wait_for_timeout(100);assert nudge(1).is_disabled()
   for deck in ['A','B']:
    for tool in ['match','cues']:press(page.locator(f'.perf-deck[data-deck={deck}] .perf-deck-tools[data-tool={tool}]>summary'),True)
   page.evaluate('''async()=>{const {applyPerformance}=await import('/src/core/prepared-performance.js');applyPerformance(__cdj.rig.deckA,{duration:120,performance:{slots:[{at:0,name:'Intro',color:'#ff8844'},{at:16,out:24,name:'Build loop',color:'#c090ff'},{at:32,name:'<b>Break</b>',color:'#42dfbb'}]}});}''')
   setup_positions();assert phase(1).get_attribute('data-state')=='reference' and phase(2).get_attribute('data-state')=='paused'
   assert abs(float(phase(2).get_attribute('aria-valuenow'))-.25)<.001
   pad=page.get_by_label('Deck 1 hot cue A',exact=True);assert pad.locator('.perf-pad-name').inner_text()=='Intro' and '0:00' in pad.inner_text()
   assert pad.evaluate('(n)=>getComputedStyle(n).borderLeftColor')=='rgb(255, 136, 68)'
   escape_pad=page.get_by_label('Deck 1 hot cue C',exact=True);assert escape_pad.locator('.perf-pad-name').inner_text()=='<b>Break</b>' and escape_pad.locator('b').count()==0
   for deck in [1,2]:press(page.get_by_label(f'Quick Deck {deck} play or pause',exact=True),True)
   setup_positions();page.wait_for_function('document.querySelectorAll(".perf-phase")[1].dataset.state==="behind"')
   page.evaluate('__cdj.rig.deckB.track.gridDetected=false');page.wait_for_timeout(80);assert 'ESTIMATED' in phase(2).get_attribute('aria-valuetext');page.evaluate('__cdj.rig.deckB.track.gridDetected=true')
   before=unchanged();controls()
   # Measure a genuine change of playback frequency at the final master bus.
   page.evaluate('''()=>{const e=__cdj.engine;window.bendMeter=e.ctx.createAnalyser();bendMeter.fftSize=16384;e.masterFormat.connect(bendMeter);}''')
   faster=nudge(1);faster.scroll_into_view_if_needed();faster.focus()
   page.keyboard.down('Space');page.wait_for_timeout(500)
   for i in range(3):
    assert abs(page.evaluate('__cdj.rig.deckA.playhead.bend')-.25)<.00001;page.wait_for_timeout(50)
   spectrum=page.evaluate('''()=>{const d=new Float32Array(bendMeter.fftSize);bendMeter.getFloatTimeDomainData(d);const out={};for(const f of [220,228.8,330]){let re=0,im=0;for(let i=0;i<d.length;i++){const a=2*Math.PI*f*i/__cdj.engine.ctx.sampleRate,v=d[i]*(.5-.5*Math.cos(2*Math.PI*i/(d.length-1)));re+=v*Math.cos(a);im+=v*Math.sin(a);}out[f]=4*Math.hypot(re,im)/d.length;}return out;}''')
   assert spectrum['228.8']>.025 and spectrum['228.8']>spectrum['220']*3 and spectrum['330']>.025,(browser_name,w,h,spectrum)
   page.keyboard.up('Space');page.wait_for_timeout(100);assert page.evaluate('__cdj.rig.deckA.playhead.bend')==0
   assert unchanged()==before and page.evaluate('__cdj.rig.decks.every(d=>d.playing)')
   # Real held mouse keeps bending even outside the target, then releases capture.
   slower=nudge(-1);slower.scroll_into_view_if_needed();bb=slower.bounding_box();page.mouse.move(bb['x']+bb['width']/2,bb['y']+bb['height']/2);page.mouse.down();page.wait_for_timeout(300)
   bend=page.evaluate('__cdj.rig.deckA.playhead.bend')
   if bend!=-.25:page.screenshot(path=str(ART/f'{browser_name}-{w}x{h}-negative-failed.png'))
   assert bend==-.25,(browser_name,w,h,bb,page.evaluate('(p)=>({workspace:document.querySelector(".perf-workspace-scroll").getBoundingClientRect().toJSON(),header:document.querySelector(".app-header").getBoundingClientRect().toJSON(),point:document.elementFromPoint(...p)?.outerHTML})',[bb['x']+bb['width']/2,bb['y']+bb['height']/2]))
   page.mouse.move(2,2);page.mouse.up();page.wait_for_timeout(80);assert page.evaluate('__cdj.rig.deckA.playhead.bend')==0
   # Blur and pauses cancel holds; they cannot restart on a later frame.
   faster.focus();page.keyboard.down('Enter');page.wait_for_timeout(120);slower.focus();page.keyboard.up('Enter');assert page.evaluate('__cdj.rig.deckA.playhead.bend')==0
   faster.focus();page.keyboard.down('Space');page.wait_for_timeout(120);page.evaluate('__cdj.rig.deckA.pause()');page.wait_for_timeout(100);assert page.evaluate('__cdj.rig.deckA.playhead.bend')==0;page.keyboard.up('Space')
   press(page.get_by_label('Quick Deck 1 play or pause',exact=True),True);page.wait_for_timeout(80);assert page.evaluate('__cdj.rig.deckA.playhead.bend')==0
   if browser_name=='chromium' and w==390:
    # Native touch hold/move/cancel, rather than DOM pointer-event injection.
    faster.scroll_into_view_if_needed();bb=faster.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2;cdp=context.new_cdp_session(page)
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y,'id':1}]});page.wait_for_timeout(250);assert page.evaluate('__cdj.rig.deckA.playhead.bend')==.25
    cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+8,'y':y-16,'id':1}]});cdp.send('Input.dispatchTouchEvent',{'type':'touchCancel','touchPoints':[]});page.wait_for_timeout(80);assert page.evaluate('__cdj.rig.deckA.playhead.bend')==0
   # A live jump advances by source beats without stopping either deck.
   jump_size=page.get_by_label('Deck 1 beat jump size',exact=True);jump_size.select_option('8')
   live_before=page.evaluate('__cdj.rig.decks.map(d=>d.position)');press(page.get_by_label('Deck 1 beat jump forward',exact=True),True)
   live_after=page.evaluate('__cdj.rig.decks.map(d=>d.position)')
   # Subtract the other running deck's elapsed time: native scrolling can take
   # longer on small screens, but must not change the four-second jump itself.
   jump_delta=(live_after[0]-live_before[0])-(live_after[1]-live_before[1])
   assert abs(jump_delta-4)<.03 and live_after[1]>live_before[1] and page.evaluate('__cdj.rig.decks.every(d=>d.playing)'),(live_before,live_after,jump_delta)
   press(page.get_by_label('Deck 1 beat jump backward',exact=True));assert unchanged()==before
   # Manual nudges release sync using the existing outer-jog behavior.
   setup_positions();press(page.get_by_label('Deck 2 sync',exact=True),True);assert page.evaluate('__cdj.rig.deckB.sync')
   b_nudge=page.get_by_label('Deck 2 nudge faster',exact=True);b_nudge.scroll_into_view_if_needed();b_nudge.focus();page.keyboard.down('Space');page.wait_for_timeout(120)
   assert page.evaluate('!__cdj.rig.deckB.sync && __cdj.rig.deckB.playhead.bend===.25');page.keyboard.up('Space')
   press(page.get_by_label('Deck 2 tempo master',exact=True),True);page.wait_for_timeout(80);assert phase(2).get_attribute('data-state')=='reference' and 'DECK 2' in phase(1).get_attribute('aria-valuetext')
   # Beat jump sizes preserve source beats, playback state and cue/fader identity.
   page.evaluate('__cdj.rig.deckA.pause();__cdj.rig.deckA.seek(40)');page.wait_for_timeout(80);before=unchanged()
   size=page.get_by_label('Deck 1 beat jump size',exact=True);forward=page.get_by_label('Deck 1 beat jump forward',exact=True);back=page.get_by_label('Deck 1 beat jump backward',exact=True)
   for beats in [4,8,16,32]:
    size.select_option(str(beats));press(forward,True);assert abs(page.evaluate('__cdj.rig.deckA.position')-(40+beats*.5))<.001
    press(back);assert abs(page.evaluate('__cdj.rig.deckA.position')-40)<.001 and not page.evaluate('__cdj.rig.deckA.playing')
   forward.focus();forward.press('Space');assert abs(page.evaluate('__cdj.rig.deckA.position')-56)<.001
   back.focus();back.press('Enter');assert abs(page.evaluate('__cdj.rig.deckA.position')-40)<.001 and not page.evaluate('__cdj.rig.deckA.playing')
   assert unchanged()==before
   # A recalled loop and its named pad stay in sync when the model moves the loop.
   press(page.get_by_label('Quick Deck 1 play or pause',exact=True),True);loop_pad=page.get_by_label('Deck 1 hot cue B',exact=True);press(loop_pad,True);page.wait_for_timeout(80)
   assert loop_pad.evaluate('(n)=>n.classList.contains("is-loop-active")') and 'LOOP ON' in loop_pad.inner_text()
   assert page.locator('.perf-deck[data-deck=A] .perf-loops [data-beats][aria-pressed=true]').count()==0
   loop_pad.focus();loop_pad.press('Enter');assert loop_pad.evaluate('(n)=>getComputedStyle(n).outlineColor')=='rgb(255, 255, 255)',loop_pad.evaluate('(n)=>({focused:n===document.activeElement,visible:n.matches(":focus-visible"),outline:getComputedStyle(n).outlineColor})')
   press(page.get_by_label('Quick Deck 1 play or pause',exact=True),True);page.evaluate('__cdj.rig.deckA.seek(18)');size.select_option('8');press(forward,True)
   assert page.evaluate('Math.abs(__cdj.rig.deckA.position-22)<.001 && __cdj.rig.deckA.loops.in===20 && __cdj.rig.deckA.loops.out===28')
   assert not loop_pad.evaluate('(n)=>n.classList.contains("is-loop-active")');press(back);assert page.evaluate('__cdj.rig.deckA.loops.in===16 && __cdj.rig.deckA.loops.out===24')
   assert loop_pad.evaluate('(n)=>n.classList.contains("is-loop-active")')
   press(page.locator('.perf-deck[data-deck=A]').get_by_role('button',name='EXIT LOOP',exact=True));size.select_option('32');page.evaluate('__cdj.rig.deckA.seek(1)');press(back,True);assert page.evaluate('__cdj.rig.deckA.position')==0
   page.evaluate('__cdj.rig.deckA.seek(119)');press(forward);assert page.evaluate('__cdj.rig.deckA.position')==120
   page.evaluate('__cdj.rig.deckA.seek(20)');press(page.get_by_label('Deck 1 hot cue A',exact=True),True);assert page.evaluate('__cdj.rig.deckA.position')<.1
   # The existing sampler-master takeover must never display a deck as reference.
   page.evaluate('__cdj.samplerRack.djs.setBpm(120);__cdj.samplerRack.djs.play();__cdj.samplerRack.master.set(true)');page.wait_for_timeout(100)
   assert all('SAMPLER' in phase(i).get_attribute('aria-valuetext') and phase(i).get_attribute('data-state')!='reference' for i in [1,2])
   page.evaluate('__cdj.samplerRack.master.set(false,"A");__cdj.samplerRack.djs.stop()')
   # Library browsing preserves persistent transport; view/power changes release bend.
   press(page.get_by_label('Quick Deck 1 play or pause',exact=True),True);library(True);controls();page.locator('.perf-track-list').evaluate('(n)=>n.scrollTop=n.scrollHeight');controls();library(False)
   faster.scroll_into_view_if_needed();faster.focus();page.keyboard.down('Space');page.wait_for_timeout(120);press(page.locator('[data-view=all]'),True);page.keyboard.up('Space')
   assert page.evaluate('__cdj.rig.deckA.playhead.bend===0 && __cdj.rig.decks.every(d=>d.playing)');press(page.locator('#performance-toggle'),True);library(False)
   faster.scroll_into_view_if_needed();faster.focus();page.keyboard.down('Space');page.wait_for_timeout(120);press(page.locator('[data-control=power-off-rig]'),True);page.keyboard.up('Space')
   page.wait_for_function('__cdj.engine.ctx.state==="suspended"');assert page.evaluate('__cdj.rig.decks.every(d=>d.playhead.bend===0)')
   press(page.locator('[data-control=power-on-rig]'));page.wait_for_function('__cdj.engine.ctx.state==="running"');assert page.evaluate('__cdj.rig.decks.every(d=>d.playhead.bend===0)')
   press(page.get_by_label('Quick Deck 1 play or pause',exact=True),True);press(page.get_by_label('Quick Deck 2 play or pause',exact=True),True);setup_positions()
   page.locator('.perf-deck[data-deck=A] .perf-match').scroll_into_view_if_needed();page.wait_for_timeout(100);controls()
   page.screenshot(path=str(ART/f'{browser_name}-{w}x{h}.png'));assert page.evaluate('document.querySelector(".performance-view").scrollWidth<=innerWidth')
   assert not errors,(browser_name,w,h,errors);assert not writes,(browser_name,w,h,writes)
   result={'browser':browser_name,'viewport':[w,h],'passed':True,'nudge_spectrum':spectrum};results.append(result);print(json.dumps(result),flush=True)
   page.evaluate('async()=>{__cdj.rig.stopAll();if(__cdj.engine.ctx?.state==="running")await __cdj.engine.ctx.suspend();}')
   context.close()
  browser.close()
(ART/'results.json').write_text(json.dumps(results,indent=2)+'\n')
