"""Native studio guide, controller fixture, checkpoint/reconnect, focus and tracklist.
MIDI uses a local input fixture, not physical-controller verification.
"""
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
from pathlib import Path
import base64,os,json
import fixture_tracks
ART=Path(TEST_WORKSPACE)/'studio';ART.mkdir(exist_ok=True)
tracks=[]
for name,data in fixture_tracks._files():
 f=ART/name;f.write_bytes(base64.b64decode(data));os.utime(f,(1700000000,1700000000));tracks.append(f)
MIDI="""(()=>{window.testMidiPorts=[];Object.defineProperty(navigator,'requestMIDIAccess',{configurable:true,value:async()=>{const input={name:'Studio test controller',id:'test-in',state:'connected',onmidimessage:null};const access=new EventTarget();access.inputs=new Map([['test',input]]);access.outputs=new Map();window.testMidiPorts.push(input);window.testMidiInput=input;window.testMidi=data=>input.onmidimessage?.({data:new Uint8Array(data),timeStamp:performance.now()});return access;}});})();"""
SIZES=json.loads(os.environ.get('STUDIO_SIZES','[[390,844],[430,932],[844,390],[820,1180],[1180,820],[1440,900]]'))
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=w<1000,accept_downloads=True);c.add_init_script(MIDI);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.studio');g.wait_for_timeout(500)
   def press(loc):
    if isinstance(loc,str):loc=g.locator(loc)
    open_navigation(g, loc)
    loc.scroll_into_view_if_needed();r=loc.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2
    assert 0<x<w and 0<y<h,(name,w,h,r)
    assert loc.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,loc.inner_text())
    if w<600:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up()
    g.wait_for_timeout(100)
   def button(text):return g.get_by_role('button',name=text,exact=True)
   press('[data-control=studio]');dialog=g.get_by_role('dialog',name='Studio setup and recovery');assert dialog.locator('.studio-card').count()==8
   r=dialog.bounding_box();assert r['x']>=0 and r['y']>=0 and r['x']+r['width']<=w+1 and r['y']+r['height']<=h+1
   press(button('CONTROLLERS'));press(button('CONNECT MIDI'));press(button('CONNECT MIDI'));assert g.evaluate('testMidiPorts.length>=2&&testMidiPorts.slice(0,-1).every(p=>p.onmidimessage===null)');press(button('START GUIDED MAPPING'))
   for i in range(4):g.evaluate('i=>{testMidi([0x90,i,127]);testMidi([0x80,i,0]);}',i);g.wait_for_timeout(60)
   for n in [20,21,22]:g.evaluate('n=>{testMidi([0xb0,n,20]);testMidi([0xb0,n,40]);testMidi([0xb0,n,60]);}',n);g.wait_for_timeout(60)
   assert 'All seven' in dialog.inner_text();assert g.evaluate('Object.keys(__cdj.midiMapMode.learn.devices["Studio test controller"]).length')==7
   press(button('CLOSE'))
   for i,path in enumerate(tracks):
    g.evaluate("async ([id,name,data])=>{const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));await __cdj.loadFile(id,new File([bytes],name,{type:'audio/wav',lastModified:1700000000000}));}",['A' if i==0 else 'B',path.name,base64.b64encode(path.read_bytes()).decode()])
   g.wait_for_function('__cdj.rig.decks.every(d=>d.loaded)');g.evaluate("__cdj.rig.deckA.seek(12.5);__cdj.rig.deckA.cues.set(0,12.5);__cdj.rig.deckB.seek(7);__cdj.rig.mixer.setCrossfader(0)")
   g.evaluate("()=>{testMidi([0x90,0,127]);testMidi([0x80,0,0]);}");g.wait_for_timeout(200);assert g.evaluate('__cdj.rig.deckA.playing');g.evaluate('__cdj.rig.deckA.pause();__cdj.rig.deckA.seek(12.5)')
   g.evaluate("""()=>{const v=__cdj.performanceView,s=v.captureSet();s.settings.query='air';s.settings.sort='Title';s.settings.fxPads[0]={name:'Recovered Verb',type:'REVERB',beat:50,amount:.23,target:'B',mode:'latch'};s.settings.momentBrand={dj:'Recovered DJ',title:'My session',color:'Amber'};s.queue=s.catalog.map(r=>r.rowId).reverse();v.restoreSet(s);}""")
   g.evaluate("()=>{const d=__cdj.rig.deckA;d.tempo.setSlider(.23);d.tempo.setKeyShift(2);Object.assign(d.track,{key:'8A',keyName:'A minor',keySemitone:9,keyDetected:true});d.cuePoint=3.25;}")
   expected=g.evaluate('__cdj.performanceView.session.snapshot()')
   press('[data-control=studio]');press(button('RECOVERY'));press(button('SAVE CHECKPOINT'));g.wait_for_function('document.querySelector(".studio-message").textContent.includes("Checkpoint saved")')
   with g.expect_download() as dl:press(button('EXPORT SESSION'))
   payload=json.loads(Path(dl.value.path()).read_text());assert len(payload['decks'])==2 and payload['decks'][0]['performance']['slots'][0]['at']==12.5;assert 'planes' not in json.dumps(payload);assert not any('playing' in d for d in payload['decks'])
   g.reload();g.wait_for_function('window.__cdj?.studio');press('[data-control=studio]');press(button('RECOVERY'));press(button('RESTORE SESSION'));assert 'Reconnect' in g.locator('.studio-message').inner_text();assert g.evaluate('__cdj.rig.decks.every(d=>!d.playing&&!d.loaded)')
   g.get_by_label('Reconnect original music',exact=True).set_input_files([str(x) for x in tracks]);press(button('RESTORE SESSION'));g.wait_for_function('document.querySelector(".studio-message").textContent.includes("Session restored")',timeout=60000)
   assert g.evaluate('__cdj.rig.decks.every(d=>d.loaded&&!d.playing)&&Math.abs(__cdj.rig.deckA.position-12.5)<.01&&__cdj.rig.deckA.cues.at(0)===12.5')
   assert g.evaluate('Object.keys(__cdj.midiMapMode.learn.devices["Studio test controller"]).length')==7
   assert g.evaluate('__cdj.rig.deckA.tempo.slider===.23&&__cdj.rig.deckA.tempo.keyShift===2&&__cdj.rig.deckA.track.key==="8A"&&__cdj.rig.deckA.cuePoint===3.25')
   restored=g.evaluate('__cdj.performanceView.session.snapshot()');assert restored['queue']==expected['queue'];assert restored['settings']['query']=='air'
   assert g.get_by_label('FX pad 1 name',exact=True).input_value()=='Recovered Verb';assert g.get_by_label('FX pad 1 effect',exact=True).input_value()=='REVERB';assert g.get_by_label('DJ name',exact=True).input_value()=='Recovered DJ'
   # Recalling again uses already connected files and cannot create duplicate identities.
   before=g.evaluate('__cdj.performanceView.session.catalog.length');g.evaluate('async()=>{const checkpoint=__cdj.studio.capture();await __cdj.studio.restore(checkpoint);}');assert g.evaluate('__cdj.performanceView.session.catalog.length')==before
   press(button('CLOSE'));g.evaluate('__cdj.performanceView.show()');g.wait_for_timeout(200);press('[data-control=booth-focus]');assert g.locator('.performance-view.booth-focus').is_visible()
   if w in [390,1440]:
    g.evaluate('__cdj.performanceView.hide();__cdj.rig.decks.forEach(d=>d.play())');press('[data-control=record-full-mix]');press(button('START MIX RECORDING'));g.wait_for_timeout(2400);press(button('STOP MIX RECORDING'));g.wait_for_function('__cdj.samplerRack.recorder.take?.status==="complete"');assert g.evaluate('__cdj.samplerRack.recorder.take.tracklist.length')==2
    with g.expect_download() as dl:press(button('DOWNLOAD TRACKLIST'))
    content=Path(dl.value.path()).read_text();assert all(d['name'] in content for d in payload['decks']),content
    press(button('CLOSE'))
   press('[data-control=studio]');g.screenshot(path=str(ART/f'studio-{name}-{w}.png'));press(button('CLOSE'));assert not errors,errors
   assert not g.evaluate('__cdj.diagnostics.entries.some(e=>e.event==="ui.frame")')
   g.evaluate('__cdj.engine.ctx.close()');c.close();print(name,w,h,'studio / MIDI fixture / native session file reconnect / no autoplay / focus / tracklist PASS',flush=True)
  b.close()
